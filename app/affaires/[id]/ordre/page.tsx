import Link from "next/link";
import { redirect } from "next/navigation";

import { takePositionAction } from "@/app/player-actions";

import { prisma } from "@/lib/db";
import { euros, percent } from "@/lib/format";
import { maxSubscribers } from "@/lib/engine/projection";
import {
  dealProjection,
  provisionalAvailableCents,
  stepStatusOf,
} from "@/lib/orders";
import {
  currentStepOf,
  playerStepOf,
  requirePlayer,
} from "@/lib/player";

import PlayerShell from "@/components/player/PlayerShell";
import StepBand from "@/components/player/StepBand";

// Écran FO-3 (maquette) : passation d'ordre en trois clics — choisir
// l'affaire, la part, confirmer. Le ticket est déterminé par
// l'affaire, pas par le joueur (part fixe, spec §3.3) : une part
// unique par joueur et par affaire. Le récapitulatif du montage est
// calculé par le moteur de simulation sur l'échéancier courant
// (événements révélés uniquement) — les valeurs affichées et le
// journal de trésorerie viennent du même calcul (spec §6.4).

const TYPE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  CREDIT_BAIL: { label: "Crédit-bail", badgeClass: "b-cb" },
  CAPITAL: { label: "Capital", badgeClass: "b-cap" },
  PRET_PARTICIPATIF: { label: "Prêt participatif", badgeClass: "b-cap" },
};

export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, membership } = await requirePlayer();

  const currentStep = currentStepOf(membership);
  const duration = membership.session.stepDurationMonths;
  const stepStatus = stepStatusOf(membership.session.sessionSteps, currentStep);
  const stepOpen = stepStatus === "OPEN";

  const deal = await prisma.deal.findUnique({
    where: { id },
    include: { scheduleEntries: true, events: true, positions: true },
  });

  // Jeton de saisie (S6d) : positions validées ou étape passée =
  // saisie verrouillée, la passation d'ordre est fermée jusqu'à ce
  // que le joueur reprenne son jeton (« Éditer mes positions »).
  const playerStep = await playerStepOf(membership.id, currentStep);
  const locked = playerStep !== null && playerStep.status !== "PENDING";

  // Garde-fous : toute condition bloquante ramène à la fiche affaire,
  // qui affiche l'état réel (close, programmée, déjà positionné,
  // fenêtre de souscription fermée, saisie verrouillée).
  if (
    !deal ||
    deal.sessionId !== membership.sessionId ||
    deal.status !== "OPEN" ||
    currentStep === null ||
    !stepOpen ||
    locked ||
    deal.appearAtStep > currentStep ||
    deal.positions.some((position) => position.membershipId === membership.id)
  ) {
    if (!deal || deal.sessionId !== membership.sessionId) {
      redirect("/");
    }
    redirect(`/affaires/${id}`);
  }

  const projection = dealProjection(
    deal,
    deal.scheduleEntries,
    deal.events,
    duration,
    currentStep
  );
  if (projection.summary.subscriptionCents <= 0) {
    // Acomptes déjà échus : l'affaire n'est plus souscriptible.
    redirect(`/affaires/${id}`);
  }

  const summary = projection.summary;
  const available = await provisionalAvailableCents(
    membership.id,
    membership.cashCents,
    currentStep
  );
  const remainingAfterOrder = available - summary.subscriptionCents;
  const insufficient = remainingAfterOrder < 0;

  const panierCount = await prisma.position.count({
    where: { membershipId: membership.id, takenAtStep: currentStep },
  });

  const maxSubs = maxSubscribers(
    deal.targetAmountCents,
    deal.partPerSubscriberCents
  );
  const subscribers = deal.positions.length;

  const type = TYPE_LABELS[deal.type] ?? {
    label: deal.type,
    badgeClass: "b-cap",
  };
  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;
  const canAnimate = user.role === "ANIMATOR" || user.role === "ADMIN";
  const lastFlowMonth = summary.lastFlowMonth ?? 0;
  const sortieAnnees = Math.round((lastFlowMonth / 12) * 10) / 10;

  return (
    <PlayerShell
      active="catalogue"
      userName={user.name ?? ""}
      subtitle={subtitle}
      canAnimate={canAnimate}
    >
      <StepBand
        steps={membership.session.sessionSteps}
        currentStep={currentStep}
        playerStatus={
          playerStep === null
            ? currentStep === null
              ? null
              : "PENDING"
            : playerStep.status
        }
        positionsCount={panierCount}
        stepFrozen={stepStatus !== null && stepStatus !== "OPEN"}
        confirmedAt={playerStep?.confirmedAt ?? null}
      />

      <div className="ordre-head">
        <div className="t">
          {deal.name}
          <span className={`badge ${type.badgeClass}`}>{type.label}</span>
          {deal.isCoupDeCoeur ? (
            <span className="badge b-coup">★ Coup de cœur</span>
          ) : null}
        </div>
        <div className="s">
          {type.label} · part de {euros(deal.partPerSubscriberCents)} ·{" "}
          {maxSubs - subscribers} place{maxSubs - subscribers > 1 ? "s" : ""}{" "}
          restante{maxSubs - subscribers > 1 ? "s" : ""} sur {maxSubs}
        </div>
      </div>

      <div className="card">
        <h3 className="card-t">Ma part</h3>
        <div className="part-chips">
          <span className="chip on">
            1 part — {percent(100 / maxSubs)} de l&apos;acompte
          </span>
          <span className="chip">2 parts</span>
          <span className="chip">3 parts</span>
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          Le ticket est déterminé par l&apos;affaire, pas par le joueur
          (règle du jeu) : une part unique de {euros(deal.partPerSubscriberCents)}{" "}
          par joueur et par affaire. {maxSubs} souscripteurs closent
          l&apos;affaire.
        </p>
      </div>

      <div className="card ordre-recap">
        <h3 className="card-t">Récapitulatif avant confirmation</h3>
        <table className="kv-table">
          <tbody>
            <tr>
              <td>Part — souscription{deal.type === "CREDIT_BAIL" ? " d'acomptes (30/20/20/20/10)" : " de capital"}</td>
              <td className="r">
                <b>{euros(summary.subscriptionCents, 2)}</b>
              </td>
            </tr>
            <tr>
              <td>Encaissements projetés (échéancier courant)</td>
              <td className="r">{euros(summary.encaissementsCents, 2)}</td>
            </tr>
            <tr>
              <td>Gain projeté net</td>
              <td className="r">
                <b className="up">{euros(summary.gainCents, 2)}</b>
              </td>
            </tr>
            <tr>
              <td>Ma trésorerie après ordre (provisoire)</td>
              <td className="r">
                <b>{euros(Math.max(0, remainingAfterOrder), 2)}</b>
              </td>
            </tr>
            <tr>
              <td>Sortie projetée</td>
              <td className="r">
                mois {lastFlowMonth} de la simulation (≈ {sortieAnnees} ans)
              </td>
            </tr>
          </tbody>
        </table>
        <p className="ordre-note">
          Projection calculée par le moteur de simulation sur l&apos;échéancier
          courant (événements révélés uniquement) : les aléas non révélés
          peuvent la modifier. Simulation pédagogique : valeurs fictives,
          sans valeur contractuelle ni promesse de gain.
        </p>
      </div>

      {insufficient ? (
        <div className="warn">
          <b>Trésorerie insuffisante.</b> Cette part exige{" "}
          {euros(summary.subscriptionCents, 2)} de souscription, votre
          enveloppe disponible à cette étape est de {euros(available, 2)}.
          Retirez une position du panier, ou choisissez une autre affaire.
        </div>
      ) : null}

      <div className="ordre-actions">
        <Link className="pbtn ghost" href="/">
          ← Retour au catalogue
        </Link>
        <Link className="pbtn ghost" href={`/affaires/${deal.id}`}>
          Voir la fiche affaire
        </Link>
        <form action={takePositionAction}>
          <input type="hidden" name="dealId" value={deal.id} />
          <button
            type="submit"
            className="pbtn big"
            disabled={insufficient}
          >
            Confirmer ma position
          </button>
        </form>
      </div>

      <p className="ordre-note">
        ✉️ L&apos;email de confirmation d&apos;ordre arrive avec la brique T1
        (emails transactionnels). Vous restez libre de retirer cette
        position tant que vous ne validez pas vos positions ; une fois
        validées, reprenez votre jeton avec « Éditer mes positions »
        dans le bandeau. À la validation de l&apos;étape par
        l&apos;animateur, vos positions sont gelées pour le calcul
        global.
      </p>
    </PlayerShell>
  );
}
