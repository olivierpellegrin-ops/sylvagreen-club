import { prisma } from "@/lib/db";
import { currentStepOf, requirePlayer } from "@/lib/player";
import { euros } from "@/lib/format";

import DealCard from "@/components/player/DealCard";
import PlayerShell from "@/components/player/PlayerShell";
import StepBand from "@/components/player/StepBand";

// Ecran FO-1 (maquette) : catalogue des affaires de l'etape courante.
// Brique S4 : mise en page definitive, donnees reelles (jalons,
// tresorerie, affaires apparues a l'etape courante). Les gains et la
// passation d'ordre dependent du moteur (S5) et des ordres (S6).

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

  // Catalogue : affaires apparues a l'etape courante, triees par note.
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

  return (
    <PlayerShell active="catalogue" userName={user.name ?? ""} subtitle={subtitle}>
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
      <div className="kpis">
        <div className="kpi">
          <div className="l">Ma trésorerie</div>
          <div className="v">{euros(membership.cashCents)}</div>
          <div className="d neutral">réinvestissable</div>
        </div>
        <div className="kpi">
          <div className="l">Gains potentiels</div>
          <div className="v">{euros(0)}</div>
          <div className="d neutral">positions en cours · moteur en S5</div>
        </div>
        <div className="kpi">
          <div className="l">Gains encaissés</div>
          <div className="v">{euros(0)}</div>
          <div className="d neutral">versés en trésorerie · moteur en S5</div>
        </div>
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
