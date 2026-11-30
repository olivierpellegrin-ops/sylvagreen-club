import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { maxSubscribers } from "@/lib/engine/projection";

import BoTabs from "@/components/animation/BoTabs";

import { revealEventAction } from "../actions";

// Vue « Affaires » du backoffice animateur (maquette BO-9, spec §4.3)
// : toutes les affaires côte à côte — note, coup de cœur, jauge de
// souscription, statut (programmée/ouverte/close), timeline de
// scénario avec le bouton « révéler l'événement suivant ». Le moteur
// propose, l'animateur dispose : les sections du bas donnent le
// calendrier d'apparition, le risque du club (répartition et
// concentration) et l'état du coup de cœur.

const TYPE_LABELS: Record<string, string> = {
  CREDIT_BAIL: "Crédit-bail",
  CAPITAL: "Capital",
  PRET_PARTICIPATIF: "Participatif",
};

interface LigneAffaire {
  id: string;
  nom: string;
  isCoupDeCoeur: boolean;
  type: string;
  note: number;
  apparition: string;
  jauge: string;
  jaugePct: number | null;
  statut: string;
  statutCls: string;
  nextEvent: { id: string; label: string; etape: number } | null;
}

export default async function AffairesPage() {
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
      deals: {
        include: {
          events: true,
          positions: { select: { membershipId: true } },
        },
      },
    },
  });
  if (!clubSession) {
    redirect("/login");
  }

  const duration = clubSession.stepDurationMonths;

  const lignes: LigneAffaire[] = clubSession.deals.map((deal) => {
    const nextEvents = deal.events
      .filter((event) => !event.isRevealed)
      .sort((a, b) => a.anchorMonth - b.anchorMonth);
    const nbSouscriptions = deal.positions.length;
    const capacite = maxSubscribers(
      deal.targetAmountCents,
      deal.partPerSubscriberCents
    );

    // Apparition au catalogue : départ, entrante au jalon courant,
    // ou programmée à un jalon futur.
    const apparition =
      deal.appearAtStep === 0
        ? "départ"
        : deal.status === "PROGRAMMED"
          ? `programmée É${deal.appearAtStep + 1}`
          : `É${deal.appearAtStep + 1} (entrante)`;

    // Statut lisible : une affaire avec des événements non révélés
    // vit un scénario (le suspense appartient à l'animateur) ; une
    // affaire close qui garde des événements non révélés passe « en
    // suivi ».
    let statut: string;
    let statutCls: string;
    if (deal.status === "PROGRAMMED") {
      statut = "programmée";
      statutCls = "ds-prog";
    } else if (deal.status === "CLOSED") {
      statut = nextEvents.length > 0 ? "close · suivi" : "close";
      statutCls = "ds-close";
    } else if (nextEvents.length > 0) {
      statut = "scénario en cours";
      statutCls = "ds-scen";
    } else {
      statut = "ouverte";
      statutCls = "ds-open";
    }

    return {
      id: deal.id,
      nom: deal.name,
      isCoupDeCoeur: deal.isCoupDeCoeur,
      type: deal.type,
      note: deal.credibilityNote,
      apparition,
      jauge:
        deal.status === "PROGRAMMED"
          ? "—"
          : `${nbSouscriptions}/${capacite}`,
      jaugePct:
        deal.status === "PROGRAMMED" || capacite === 0
          ? null
          : Math.round((nbSouscriptions / capacite) * 100),
      statut,
      statutCls,
      nextEvent: nextEvents[0]
        ? {
            id: nextEvents[0].id,
            label: nextEvents[0].label,
            etape: Math.floor(nextEvents[0].anchorMonth / duration) + 1,
          }
        : null,
    };
  });

  // Affaires vivantes d'abord, closes puis programmées en fin de
  // tableau ; au sein d'un groupe, par note décroissante.
  const rangStatut = (cls: string) =>
    cls === "ds-prog" ? 2 : cls === "ds-close" ? 1 : 0;
  lignes.sort((a, b) => {
    const so = rangStatut(a.statutCls) - rangStatut(b.statutCls);
    if (so !== 0) return so;
    if (b.note !== a.note) return b.note - a.note;
    return a.nom.localeCompare(b.nom);
  });

  // Calendrier d'apparition : une ligne par jalon d'arrivée.
  const parApparition = new Map<number, string[]>();
  for (const deal of clubSession.deals) {
    const list = parApparition.get(deal.appearAtStep) ?? [];
    list.push(deal.name);
    parApparition.set(deal.appearAtStep, list);
  }
  const lignesCalendrier: string[] = [];
  const auDepart = parApparition.get(0) ?? [];
  if (auDepart.length > 0) {
    const coupDeCoeurDepart = clubSession.deals.some(
      (deal) => deal.appearAtStep === 0 && deal.isCoupDeCoeur
    );
    lignesCalendrier.push(
      `Départ : ${auDepart.length} affaire${auDepart.length > 1 ? "s" : ""}` +
        (coupDeCoeurDepart ? " (dont coup de cœur)" : "")
    );
  }
  for (const step of [...parApparition.keys()]
    .filter((step) => step > 0)
    .sort((a, b) => a - b)) {
    const noms = parApparition.get(step) ?? [];
    lignesCalendrier.push(
      `É${step + 1} : ${noms.length} entrante${noms.length > 1 ? "s" : ""} (${noms.join(", ")})`
    );
  }

  // Risque du club : répartition des souscriptions par type de
  // produit, et concentration des joueurs sur une même affaire.
  const souscritParType = new Map<string, number>();
  let totalSouscrit = 0;
  const joueursParAffaire = new Map<string, { nom: string; joueurs: number }>();
  for (const deal of clubSession.deals) {
    for (const position of deal.positions) {
      souscritParType.set(deal.type, (souscritParType.get(deal.type) ?? 0) + 1);
      totalSouscrit += 1;
    }
    if (deal.positions.length > 0) {
      const nb = new Set(deal.positions.map((p) => p.membershipId)).size;
      joueursParAffaire.set(deal.id, { nom: deal.name, joueurs: nb });
    }
  }
  const repartition =
    totalSouscrit === 0
      ? null
      : [...souscritParType.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([type, count]) => {
            const pct = Math.round((count / totalSouscrit) * 100);
            return `${pct} % ${(TYPE_LABELS[type] ?? type).toLowerCase()}`;
          })
          .join(" · ");
  const concentration = [...joueursParAffaire.values()].sort(
    (a, b) => b.joueurs - a.joueurs
  )[0];

  // Coup de cœur : état de la vedette de la session.
  const coupDeCoeur = clubSession.deals.find((deal) => deal.isCoupDeCoeur);
  const coupDeCoeurJauge = coupDeCoeur
    ? `${coupDeCoeur.positions.length}/${maxSubscribers(
        coupDeCoeur.targetAmountCents,
        coupDeCoeur.partPerSubscriberCents
      )}`
    : null;

  return (
    <main className="anim-page">
      <header className="anim-head">
        <h1>Affaires — {clubSession.name}</h1>
        <p className="muted">
          Vue « Affaires » : stock tampon en direct, jauges et
          scénarios. Le moteur propose, l&apos;animateur dispose.
        </p>
      </header>
      <BoTabs active="affaires" />

      <section className="card">
        <h2 className="card-t">
          Affaires de la session ({lignes.length})
        </h2>
        {lignes.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Aucune affaire au catalogue : l&apos;éditeur d&apos;affaires
            permet d&apos;en spécifier une avant la session.
          </p>
        ) : (
          <table className="fin-table">
            <thead>
              <tr>
                <th>Affaire</th>
                <th>Type</th>
                <th className="r">Note</th>
                <th>Apparition</th>
                <th className="r">Jauge</th>
                <th>Statut</th>
                <th>Scénario</th>
              </tr>
            </thead>
            <tbody>
              {lignes.map((ligne) => (
                <tr key={ligne.id}>
                  <td>
                    <Link href={`/affaires/${ligne.id}`}>
                      {ligne.nom}
                      {ligne.isCoupDeCoeur ? " ★" : ""}
                    </Link>
                  </td>
                  <td>{TYPE_LABELS[ligne.type] ?? ligne.type}</td>
                  <td className="r">
                    <b>{ligne.note}</b>
                    <span className="muted"> /20</span>
                  </td>
                  <td>{ligne.apparition}</td>
                  <td className="r">
                    {ligne.jaugePct !== null && (
                      <span className="jauge-cell">
                        <span className="jauge-bar">
                          <span
                            className="jauge-fill"
                            style={{
                              width: `${Math.min(ligne.jaugePct, 100)}%`,
                            }}
                          />
                        </span>
                        {ligne.jauge}
                      </span>
                    )}
                    {ligne.jaugePct === null && ligne.jauge}
                  </td>
                  <td>
                    <span className={`ds-chip ${ligne.statutCls}`}>
                      {ligne.statut}
                    </span>
                  </td>
                  <td>
                    {ligne.nextEvent ? (
                      <div className="ev-cell">
                        <span>
                          É{ligne.nextEvent.etape} : {ligne.nextEvent.label}
                        </span>
                        <form
                          action={revealEventAction.bind(
                            null,
                            ligne.nextEvent.id
                          )}
                        >
                          <button
                            type="submit"
                            className="btn btn-secondary btn-sm"
                          >
                            Révéler l&apos;événement suivant
                          </button>
                        </form>
                      </div>
                    ) : (
                      <span className="muted">nominal</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="bo3">
        <section className="card">
          <h2 className="card-t">Calendrier d&apos;apparition</h2>
          {lignesCalendrier.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Aucune affaire au catalogue.
            </p>
          ) : (
            <ul className="bo-list">
              {lignesCalendrier.map((texte) => (
                <li key={texte}>{texte}</li>
              ))}
            </ul>
          )}
          <p className="muted small" style={{ margin: "10px 0 0" }}>
            Paramétrable dans l&apos;éditeur d&apos;affaires (étape
            d&apos;apparition de chaque affaire).
          </p>
        </section>

        <section className="card">
          <h2 className="card-t">Risque du club</h2>
          {repartition ? (
            <>
              <p style={{ margin: "0 0 8px" }}>
                Répartition des souscriptions : {repartition}
              </p>
              {concentration && concentration.joueurs >= 4 ? (
                <p className="concentration-alerte">
                  Alerte : {concentration.joueurs} joueurs concentrés sur{" "}
                  {concentration.nom}
                </p>
              ) : concentration ? (
                <p className="muted" style={{ margin: 0 }}>
                  Concentration max : {concentration.joueurs} joueur
                  {concentration.joueurs > 1 ? "s" : ""} sur{" "}
                  {concentration.nom}
                </p>
              ) : null}
            </>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              Aucune souscription pour l&apos;instant.
            </p>
          )}
        </section>

        <section className="card">
          <h2 className="card-t">Coup de cœur</h2>
          {coupDeCoeur && coupDeCoeurJauge ? (
            <p style={{ margin: 0 }}>
              {coupDeCoeur.name} à {coupDeCoeurJauge}
              {coupDeCoeur.status === "CLOSED"
                ? " : affaire close, l'annonce est prête pour la projection."
                : " : si l'affaire close pendant la pause, l'annonce est prête pour la projection."}
            </p>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              Aucun coup de cœur désigné pour cette session.
            </p>
          )}
        </section>
      </div>
    </main>
  );
}
