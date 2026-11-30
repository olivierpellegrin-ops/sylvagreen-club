import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  buildClubSignals,
  type SignalMembership,
} from "@/lib/animation";
import { positionFlows } from "@/lib/engine/flows";
import { euros } from "@/lib/format";
import {
  HORIZON_MONTHS,
  INITIAL_CASH_CENTS,
  toEngineDeal,
  toEngineEntry,
  toEngineEvent,
} from "@/lib/simulation";

import BoTabs from "@/components/animation/BoTabs";

// Vue « Joueurs » du backoffice animateur (maquette BO-11, spec
// §4.3) : un joueur par ligne — trésorerie, gains encaissés vs
// potentiels (mêmes métriques NETTES du capital engagé que le
// portefeuille joueur, règle S7f), positions, statut de saisie et
// alertes calculées (enveloppe presque épuisée ou très peu engagée,
// absence de position, panier non confirmé, absent, zéro coup de
// cœur). Le nom du joueur ouvre la consultation de son portefeuille
// (fiche joueur). Les relances individuelles par email arriveront
// avec la brique T1.

const SEUIL_ENVELOPPE_BASSE = 0.15;
const SEUIL_ENVELOPPE_DORMANTE = 0.6;

interface Alerte {
  label: string;
  cls: string;
}

export default async function JoueursPage() {
  const session = await auth();
  if (!session?.user?.sessionId) {
    redirect("/login");
  }
  const role = session.user.role;
  if (role !== "ANIMATOR" && role !== "ADMIN") {
    redirect("/");
  }

  const clubSession = await prisma.clubSession.findUnique({
    where: { id: session.user.sessionId },
    include: {
      sessionSteps: true,
      memberships: { include: { user: true, playerSteps: true } },
      deals: { include: { scheduleEntries: true, events: true, positions: true } },
    },
  });
  if (!clubSession) {
    redirect("/login");
  }

  const duration = clubSession.stepDurationMonths;
  const currentStepNumber =
    clubSession.sessionSteps
      .filter((step) => step.status === "OPEN")
      .sort((a, b) => a.step - b.step)[0]?.step ?? null;
  const nowMonth =
    currentStepNumber === null ? HORIZON_MONTHS : currentStepNumber * duration;

  // Gains par joueur, recalculés depuis les flux moteur (journal
  // rejoué depuis l'origine à chaque validation : les flux passés =
  // le journal). Une seule passe sur les positions de la session.
  const encaissePar = new Map<string, number>();
  const potentielPar = new Map<string, number>();
  // Positions par joueur pour l'affichage (nom, coup de cœur, jalon).
  const positionsPar = new Map<
    string,
    Array<{ dealId: string; dealName: string; isCoupDeCoeur: boolean; takenAtStep: number }>
  >();

  for (const deal of clubSession.deals) {
    const engineDeal = toEngineDeal(deal);
    const entries = deal.scheduleEntries.map(toEngineEntry);
    const revealed = deal.events
      .filter((event) => event.isRevealed)
      .map(toEngineEvent);

    for (const position of deal.positions) {
      const mid = position.membershipId;
      const list = positionsPar.get(mid) ?? [];
      list.push({
        dealId: deal.id,
        dealName: deal.name,
        isCoupDeCoeur: deal.isCoupDeCoeur,
        takenAtStep: position.takenAtStep,
      });
      positionsPar.set(mid, list);

      const flows = positionFlows(
        engineDeal,
        entries,
        revealed,
        duration,
        position.takenAtStep
      );
      let futureSigned = 0;
      let nonDebite = 0;
      let vivante = false;
      for (const flow of flows) {
        if (flow.month >= nowMonth) {
          vivante = true;
          futureSigned += flow.direction * flow.amountCents;
          if (flow.direction < 0) {
            nonDebite += flow.amountCents;
          }
        } else if (flow.direction > 0) {
          encaissePar.set(mid, (encaissePar.get(mid) ?? 0) + flow.amountCents);
        }
      }
      // Gains potentiels NETS du capital engagé (règle S7f) sur les
      // positions actives vivantes uniquement.
      if (position.status === "ACTIVE" && vivante) {
        const engage = position.investedCents - nonDebite;
        potentielPar.set(mid, (potentielPar.get(mid) ?? 0) + futureSigned - engage);
      }
    }
  }

  // Signaux de saisie au jalon courant (mêmes statuts que la vue
  // Session : confirmé / réédite / en saisie / je passe / absent).
  const signalsInput: SignalMembership[] = clubSession.memberships.map(
    (membership) => ({
      id: membership.id,
      user: {
        firstName: membership.user.firstName,
        lastName: membership.user.lastName,
      },
      playerSteps: membership.playerSteps.map((step) => ({
        step: step.step,
        status: step.status,
        confirmedAt: step.confirmedAt,
      })),
      positions: (positionsPar.get(membership.id) ?? []).map((position) => ({
        takenAtStep: position.takenAtStep,
        deal: { name: position.dealName },
      })),
    })
  );
  const { signals } = buildClubSignals(signalsInput, currentStepNumber);
  const signalParId = new Map(signals.map((signal) => [signal.membershipId, signal]));

  // Coup de cœur encore souscriptible : alerte pour les joueurs qui
  // n'y ont pas pris de position (maquette : « zéro coup de cœur »).
  const coupDeCoeur = clubSession.deals.find(
    (deal) => deal.isCoupDeCoeur && deal.status === "OPEN"
  );

  const rows = clubSession.memberships
    .map((membership) => {
      const signal = signalParId.get(membership.id);
      const positions = positionsPar.get(membership.id) ?? [];
      const encaisse = encaissePar.get(membership.id) ?? 0;
      const potentiel = potentielPar.get(membership.id) ?? 0;

      // Alertes calculées (maquette BO-11) : aucune alerte = « — ».
      const alertes: Alerte[] = [];
      if (signal?.signalClass === "sig-absent") {
        alertes.push({ label: "absent", cls: "al-hot" });
      }
      if (signal?.signalClass === "sig-edit" && signal.statusLabel === "en saisie") {
        alertes.push({ label: "panier non confirmé", cls: "al-mid" });
      }
      if (membership.cashCents < INITIAL_CASH_CENTS * SEUIL_ENVELOPPE_BASSE) {
        alertes.push({ label: "enveloppe presque épuisée", cls: "al-hot" });
      } else if (
        membership.cashCents > INITIAL_CASH_CENTS * SEUIL_ENVELOPPE_DORMANTE
      ) {
        alertes.push({ label: "enveloppe très peu engagée", cls: "al-mid" });
      }
      if (positions.length === 0) {
        alertes.push({ label: "aucune position depuis le début", cls: "al-soft" });
      } else if (
        currentStepNumber !== null &&
        !positions.some((p) => p.takenAtStep === currentStepNumber)
      ) {
        alertes.push({ label: "aucune position à l'étape courante", cls: "al-soft" });
      }
      if (
        coupDeCoeur &&
        !positions.some((p) => p.dealId === coupDeCoeur.id)
      ) {
        alertes.push({ label: "zéro coup de cœur", cls: "al-mid" });
      }

      const positionsLabel =
        positions.length === 0
          ? "aucune"
          : positions.length > 2
            ? `${positions
                .slice(0, 2)
                .map((p) => (p.isCoupDeCoeur ? `${p.dealName} ★` : p.dealName))
                .join(" · ")} +${positions.length - 2}`
            : positions
                .map((p) => (p.isCoupDeCoeur ? `${p.dealName} ★` : p.dealName))
                .join(" · ");

      return {
        membershipId: membership.id,
        fullName: `${membership.user.lastName} ${membership.user.firstName}`,
        cashCents: membership.cashCents,
        encaisse,
        potentiel,
        positionsLabel,
        statutLabel: signal?.statusLabel ?? "—",
        statutClass: signal?.signalClass ?? "sig-off",
        alertes,
      };
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  return (
    <main className="anim-page">
      <header className="anim-head">
        <h1>Joueurs — {clubSession.name}</h1>
        <p className="muted">
          Vue « Joueurs » : trésoreries, gains, positions et alertes du
          club, étape par étape.
        </p>
      </header>
      <BoTabs active="joueurs" />

      <section className="card">
        <h2 className="card-t">
          Joueurs de la session ({rows.length})
        </h2>
        {rows.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Aucun joueur inscrit pour l&apos;instant : les inscriptions
            arrivent avec le code d&apos;invitation de la session.
          </p>
        ) : (
          <table className="fin-table">
            <thead>
              <tr>
                <th>Joueur</th>
                <th className="r">Trésorerie</th>
                <th className="r">Gains encaissés</th>
                <th className="r">Gains potentiels</th>
                <th>Positions</th>
                <th>Saisie</th>
                <th>Alertes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.membershipId}>
                  <td>
                    <Link href={`/animation/joueurs/${row.membershipId}`}>
                      {row.fullName}
                    </Link>
                  </td>
                  <td className="r">{euros(row.cashCents)}</td>
                  <td className="r">
                    <span className={row.encaisse > 0 ? "up" : "neutral"}>
                      {euros(row.encaisse)}
                    </span>
                  </td>
                  <td className="r">
                    <span
                      className={
                        row.potentiel > 0
                          ? "up"
                          : row.potentiel < 0
                            ? "down"
                            : "neutral"
                      }
                    >
                      {euros(row.potentiel)}
                    </span>
                  </td>
                  <td>{row.positionsLabel}</td>
                  <td>
                    <span className={`sig-chip ${row.statutClass}`}>
                      {row.statutLabel}
                    </span>
                  </td>
                  <td>
                    {row.alertes.length === 0 ? (
                      "—"
                    ) : (
                      row.alertes.map((alerte) => (
                        <span key={alerte.label} className={`alert-chip ${alerte.cls}`}>
                          {alerte.label}
                        </span>
                      ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small" style={{ margin: "10px 0 0" }}>
          Gains potentiels nets du capital engagé (positions en cours
          valorisées, même définition que le portefeuille joueur). Le nom
          d&apos;un joueur ouvre la consultation de son portefeuille ;
          les relances individuelles par email arriveront avec la brique
          T1.
        </p>
      </section>
    </main>
  );
}
