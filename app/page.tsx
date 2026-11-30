import { prisma } from "@/lib/db";
import { currentStepOf, requirePlayer } from "@/lib/player";
import { euros } from "@/lib/format";
import {
  gainsEncaissesCents,
  gainsPotentielsCents,
} from "@/lib/simulation";

import Chrono from "@/components/player/Chrono";
import DealCard from "@/components/player/DealCard";
import PlayerShell from "@/components/player/PlayerShell";
import StepBand from "@/components/player/StepBand";

// Écran FO-1 (maquette) : catalogue des affaires de l'étape courante.
// Brique S5 : les KPIs sont calculés par le moteur de simulation —
// trésorerie depuis le journal de trésorerie, gains encaissés (flux
// versés) et gains potentiels (positions actives valorisées sur les
// échéanciers transformés par les événements révélés).

export default async function CataloguePage() {
  const { user, membership } = await requirePlayer();

  const currentStep = currentStepOf(membership);

  const playerStep =
    currentStep === null
      ? null
      : await prisma.playerStep.findUnique({
          where: {
            membershipId_step: { membershipId: membership.id, step: currentStep },
          },
        });

  const positionsCount = await prisma.position.count({
    where: { membershipId: membership.id },
  });

  const gainsEncaisses = await gainsEncaissesCents(membership.id);
  const gainsPotentiels = await gainsPotentielsCents(
    membership.id,
    currentStep,
    membership.session.stepDurationMonths
  );

  // Catalogue : affaires apparues à l'étape courante, triées par note.
  const deals = await prisma.deal.findMany({
    where: {
      sessionId: membership.sessionId,
      appearAtStep: { lte: currentStep ?? 0 },
    },
    orderBy: [{ credibilityNote: "desc" }, { name: "asc" }],
    include: { _count: { select: { positions: true } } },
  });

  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;

  const deadline = membership.session.stepEndsAt?.toISOString() ?? null;
  const canAnimate = user.role === "ANIMATOR" || user.role === "ADMIN";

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
        positionsCount={positionsCount}
      />
      <div className="encadre">
        <b>Une fois validé</b>, le bouton devient « Éditer mes positions » :
        vous restez libre de modifier votre panier et de reconfirmer. Dès que
        l&apos;animateur valide l&apos;étape du club, vos positions sont
        gelées pour le calcul global (brique S6).
      </div>
      <div className="fond-top">
        <div className="kpis">
          <div className="kpi">
            <div className="l">Ma trésorerie</div>
            <div className="v">{euros(membership.cashCents)}</div>
            <div className="d neutral">réinvestissable</div>
          </div>
          <div className="kpi">
            <div className="l">Gains potentiels</div>
            <div className="v">{euros(gainsPotentiels)}</div>
            <div className="d neutral">positions en cours valorisées</div>
          </div>
          <div className="kpi">
            <div className="l">Gains encaissés</div>
            <div className="v">{euros(gainsEncaisses)}</div>
            <div className={gainsEncaisses > 0 ? "d up" : "d neutral"}>
              versés en trésorerie
            </div>
          </div>
        </div>
        {deadline ? <Chrono deadline={deadline} /> : null}
      </div>
      {deals.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Aucune affaire au catalogue pour cette étape.
          </p>
        </div>
      ) : (
        deals.map((deal) => <DealCard key={deal.id} deal={deal} />)
      )}
    </PlayerShell>
  );
}
