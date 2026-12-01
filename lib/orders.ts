import type { Deal, GameEvent, ScheduleEntry } from "@prisma/client";

import { prisma } from "@/lib/db";
import { positionFlows } from "@/lib/engine/flows";
import {
  summarizeFlows,
  type ProjectionSummary,
} from "@/lib/engine/projection";
import type { EngineFlow } from "@/lib/engine/types";
import {
  toEngineDeal,
  toEngineEntry,
  toEngineEvent,
} from "@/lib/simulation";

// Passation d'ordre (brique S6, spec §3.3 et §4.1) : prise et retrait
// de position, panier de l'étape, barrière niveau 1 (statut de saisie
// du joueur). Toute valeur affichée au joueur est calculée par le
// même moteur que le journal de trésorerie (positionFlows, événements
// révélés) : cohérence des chiffres par construction (spec §6.4).

// Projection d'une prise de position sur une affaire à un jalon :
// flux du joueur et récapitulatif, sur l'échéancier transformé par
// les événements RÉVÉLÉS (les aléas non révélés ne changent pas la
// projection affichée : maîtrise du suspense).
export function dealProjection(
  deal: Pick<
    Deal,
    "id" | "targetAmountCents" | "partPerSubscriberCents" | "appearAtStep"
  >,
  entries: readonly ScheduleEntry[],
  events: readonly GameEvent[],
  stepDurationMonths: number,
  takenAtStep: number,
  // Règle S10a : quote-part du joueur (souscription correspondant au
  // pourcentage choisi). Omise = part fixe historique de l'affaire.
  shareCents?: number
): { flows: EngineFlow[]; summary: ProjectionSummary } {
  const engineEntries = entries.map(toEngineEntry);
  const engineEvents = events
    .filter((event) => event.isRevealed)
    .map(toEngineEvent);
  const flows = positionFlows(
    toEngineDeal(deal),
    engineEntries,
    engineEvents,
    stepDurationMonths,
    takenAtStep,
    shareCents
  );
  return { flows, summary: summarizeFlows(flows) };
}

// Jalon ouvert d'une session : premier jalon OPEN trié (un jalon en
// calcul COMPUTING est figé : plus aucune saisie n'est possible).
export function openStepOf(
  sessionSteps: ReadonlyArray<{ step: number; status: string }>
): number | null {
  const open = sessionSteps
    .filter((step) => step.status === "OPEN")
    .sort((a, b) => a.step - b.step);
  return open.length > 0 ? open[0].step : null;
}

// Statut du jalon courant de la session (null = partie terminée).
export function stepStatusOf(
  sessionSteps: ReadonlyArray<{ step: number; status: string }>,
  currentStep: number | null
): string | null {
  if (currentStep === null) return null;
  return (
    sessionSteps.find((step) => step.step === currentStep)?.status ?? null
  );
}

// Trésorerie provisoire du joueur pendant l'étape : la trésorerie en
// base reflète le dernier calcul de l'animateur ; les positions prises
// à l'étape courante ne sont débitées qu'à la validation. On les
// soustrait pour connaître l'enveloppe encore disponible.
export async function provisionalAvailableCents(
  membershipId: string,
  cashCents: number,
  currentStep: number
): Promise<number> {
  const taken = await prisma.position.findMany({
    where: { membershipId, takenAtStep: currentStep },
    select: { investedCents: true },
  });
  return (
    cashCents -
    taken.reduce((total, position) => total + position.investedCents, 0)
  );
}

// Sémantique du jeton de saisie (règle de jeu fixée avec Olivier,
// 30/11) : « Valider mes positions » remet le jeton à l'animateur
// (« je suis prêt, tu peux attendre les autres ») — la saisie du
// joueur est VERROUILLÉE. Tant que le statut est CONFIRMED (ou PASSED
// après un « Je passe »), aucune prise ni aucun retrait de position
// n'est possible : le joueur doit d'abord reprendre son jeton via
// « Éditer mes positions » (ou « Reprendre mes positions »), ce qui le
// remet en saisie (PENDING) ; il devra re-valider pour rendre à
// nouveau le jeton. La barrière du club n'attend donc que des joueurs
// qui se sont déclarés prêts sur leur dernier panier.

// Reprend le jeton de saisie du joueur sur un jalon : repasse le
// statut en PENDING (l'horodatage de la dernière confirmation est
// conservé comme historique — la reconfirmation le remplacera).
async function unlockPlayerStep(
  membershipId: string,
  step: number
): Promise<void> {
  await prisma.playerStep.upsert({
    where: { membershipId_step: { membershipId, step } },
    create: { membershipId, step, status: "PENDING" },
    update: { status: "PENDING" },
  });
}

// Statut de saisie du joueur sur le jalon courant : PENDING/null =
// saisie ouverte ; CONFIRMED/PASSED = jeton remis à l'animateur,
// saisie verrouillée.
export type SaisieStatus = "PENDING" | "CONFIRMED" | "PASSED" | null;

export function saisieOuverte(status: SaisieStatus): boolean {
  return status === null || status === "PENDING";
}

// Confirme les positions du joueur sur le jalon courant (bouton
// « Valider mes positions » de la barrière niveau 1) : remet le jeton
// à l'animateur. Les positions du panier reçoivent l'horodatage de
// reconfirmation quand le joueur confirme après avoir repris son
// jeton (il avait déjà validé une fois sur ce jalon).
export async function confirmPlayerStep(
  membershipId: string
): Promise<boolean> {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
    include: { session: { include: { sessionSteps: true } } },
  });
  if (!membership) return false;

  const currentStep = openStepOf(membership.session.sessionSteps);
  if (currentStep === null) return false;

  const existing = await prisma.playerStep.findUnique({
    where: { membershipId_step: { membershipId, step: currentStep } },
  });
  const now = new Date();
  await prisma.playerStep.upsert({
    where: { membershipId_step: { membershipId, step: currentStep } },
    create: { membershipId, step: currentStep, status: "CONFIRMED", confirmedAt: now },
    update: { status: "CONFIRMED", confirmedAt: now },
  });
  if (existing !== null && existing.confirmedAt !== null) {
    await prisma.position.updateMany({
      where: { membershipId, takenAtStep: currentStep },
      data: { reconfirmedAt: now },
    });
  }
  return true;
}

// Déclare « Je passe cette étape » (action secondaire du bouton
// unique, spec §3.3) : le joueur n'investit pas au jalon courant, la
// barrière du club l'attend comme une confirmation (jeton remis).
export async function passPlayerStep(membershipId: string): Promise<boolean> {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
    include: { session: { include: { sessionSteps: true } } },
  });
  if (!membership) return false;

  const currentStep = openStepOf(membership.session.sessionSteps);
  if (currentStep === null) return false;

  await prisma.playerStep.upsert({
    where: { membershipId_step: { membershipId, step: currentStep } },
    create: { membershipId, step: currentStep, status: "PASSED" },
    update: { status: "PASSED" },
  });
  return true;
}

// Reprend le jeton de saisie sur le jalon courant : bouton
// « Éditer mes positions » (une fois confirmé) ou « Reprendre mes
// positions » (après un « Je passe »). Le joueur redevient « en
// saisie » : la barrière l'attend de nouveau jusqu'à sa prochaine
// validation.
export async function unlockCurrentStep(membershipId: string): Promise<boolean> {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
    include: { session: { include: { sessionSteps: true } } },
  });
  if (!membership) return false;

  const currentStep = openStepOf(membership.session.sessionSteps);
  if (currentStep === null) return false;

  await unlockPlayerStep(membershipId, currentStep);
  return true;
}

export type TakePositionResult =
  | { ok: true }
  | { ok: false; reason: string };

// Prise de position (écran FO-3) : une seule part par joueur et par
// affaire, ticket déterminé par l'affaire (spec §3.3). L'engagement
// enregistré est la somme des flux de souscription calculés par le
// moteur pour ce jalon — la fenêtre de souscription d'une affaire se
// ferme quand ses acomptes sont échus (une échéance échue avant
// l'entrée du joueur ne lui est pas due : garde du moteur).
export async function takePosition(
  membershipId: string,
  dealId: string,
  // Règle S10a (01/12, Olivier) : part de l'affaire choisie par le
  // joueur, en pourcentage par tranches de 10 (10 → 100 %).
  percentage: number
): Promise<TakePositionResult> {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
    include: { session: { include: { sessionSteps: true } } },
  });
  if (!membership) {
    return { ok: false, reason: "Adhésion introuvable." };
  }

  const currentStep = openStepOf(membership.session.sessionSteps);
  if (currentStep === null) {
    return {
      ok: false,
      reason: "Aucune étape ouverte : la saisie est fermée.",
    };
  }

  // Jeton de saisie : positions validées ou étape passée = saisie
  // verrouillée, le joueur doit reprendre son jeton via
  // « Éditer mes positions » avant de saisir un nouvel ordre.
  const playerStep = await prisma.playerStep.findUnique({
    where: { membershipId_step: { membershipId, step: currentStep } },
  });
  if (playerStep !== null && !saisieOuverte(playerStep.status)) {
    return {
      ok: false,
      reason:
        "Vos positions sont validées pour cette étape : utilisez « Éditer mes positions » avant de saisir un nouvel ordre.",
    };
  }

  const deal = await prisma.deal.findUnique({
    where: { id: dealId },
    include: { scheduleEntries: true, events: true, positions: true },
  });
  if (!deal || deal.sessionId !== membership.sessionId) {
    return { ok: false, reason: "Affaire inconnue dans cette session." };
  }
  if (deal.status === "PROGRAMMED") {
    return {
      ok: false,
      reason:
        "Cette affaire apparaît au catalogue à une étape ultérieure.",
    };
  }
  if (deal.status !== "OPEN") {
    return { ok: false, reason: "Cette affaire n'est plus souscriptible." };
  }
  if (deal.appearAtStep > currentStep) {
    return {
      ok: false,
      reason: "Cette affaire n'est pas encore apparue au catalogue.",
    };
  }
  // Passe S10g (Olivier 01/12) : tant que le joueur n'a pas validé ses
  // positions, il peut MODIFIER le pourcentage d'une position déjà
  // prise à l'étape courante (ex. 40 % → 50 % ou 30 %), sans toucher
  // aux positions des autres joueurs. Une position prise à une étape
  // précédente est engagée : non modifiable.
  const ownPosition =
    deal.positions.find((position) => position.membershipId === membershipId) ??
    null;
  if (ownPosition !== null && ownPosition.takenAtStep !== currentStep) {
    return {
      ok: false,
      reason:
        "Cette position est engagée à une étape précédente : elle n'est plus modifiable.",
    };
  }
  // Cumul des souscriptions (S10a) : l'affaire se ferme quand le
  // montant cible est atteint à 100 %. En édition, la part du joueur
  // elle-même est retirée du cumul : il peut monter ou descendre
  // tant que la place des AUTRES joueurs n'est pas empiétée.
  const validPercentage =
    Number.isInteger(percentage) &&
    percentage >= 10 &&
    percentage <= 100 &&
    percentage % 10 === 0;
  if (!validPercentage) {
    return {
      ok: false,
      reason:
        "Part invalide : choisissez un pourcentage de l'affaire par tranches de 10 %.",
    };
  }
  const souscritCents = deal.positions.reduce(
    (sum, position) => sum + position.investedCents,
    0
  );
  const othersCents = souscritCents - (ownPosition?.investedCents ?? 0);
  const shareCents = Math.round(
    (deal.targetAmountCents * percentage) / 100
  );
  const remainingCents = deal.targetAmountCents - othersCents;
  if (shareCents > remainingCents) {
    const remainingPct = Math.max(
      0,
      Math.floor((remainingCents * 10) / deal.targetAmountCents) * 10
    );
    return {
      ok: false,
      reason: `Affaire déjà souscrite : il ne reste que ${remainingPct} % à prendre.`,
    };
  }

  const { summary } = dealProjection(
    deal,
    deal.scheduleEntries,
    deal.events,
    membership.session.stepDurationMonths,
    currentStep,
    shareCents
  );
  if (summary.subscriptionCents <= 0) {
    return {
      ok: false,
      reason:
        "Les acomptes de cette affaire sont déjà engagés : elle n'est plus souscriptible.",
    };
  }

  // Trésorerie provisoire : en édition, la souscription actuelle de
  // cette même position est rendue avant de vérifier l'enveloppe (le
  // joueur remplace son engagement, il ne l'ajoute pas).
  const available =
    (await provisionalAvailableCents(
      membershipId,
      membership.cashCents,
      currentStep
    )) + (ownPosition?.investedCents ?? 0);
  if (available < summary.subscriptionCents) {
    return {
      ok: false,
      reason: "Trésorerie insuffisante pour cette position.",
    };
  }

  if (ownPosition !== null) {
    await prisma.position.update({
      where: { id: ownPosition.id },
      data: { investedCents: summary.subscriptionCents },
    });
  } else {
    try {
      await prisma.position.create({
        data: {
          dealId: deal.id,
          membershipId,
          investedCents: summary.subscriptionCents,
          takenAtStep: currentStep,
          confirmedAt: new Date(),
        },
      });
    } catch {
      // Violation de l'unicité (deux ordres simultanés sur la même
      // affaire) : la position existe déjà.
      return {
        ok: false,
        reason: "Vous avez déjà pris position sur cette affaire.",
      };
    }
  }

  // Cumul des souscriptions (S10a) : l'affaire se ferme quand le
  // montant cible est atteint à 100 % — acompte complet, affaire
  // close, grisée au catalogue. En édition, un pourcentage baissé
  // peut rouvrir une affaire que le joueur avait lui-même complétée.
  const newTotalCents = othersCents + summary.subscriptionCents;
  if (newTotalCents >= deal.targetAmountCents) {
    await prisma.deal.update({
      where: { id: deal.id },
      data: { status: "CLOSED" },
    });
  } else {
    // Sous le montant cible : l'affaire est (re)ouverte — idempotent
    // quand elle était déjà OPEN, nécessaire si le joueur venait de
    // baisser un pourcentage qui avait complété l'affaire.
    await prisma.deal.update({
      where: { id: deal.id },
      data: { status: "OPEN" },
    });
  }

  return { ok: true };
}

// Retrait d'une position du panier : uniquement au jalon où elle a
// été prise, tant que l'étape est ouverte. Au-delà, la position est
// engagée dans le calcul du club (gel à la validation animateur).
export async function removePosition(
  membershipId: string,
  dealId: string
): Promise<boolean> {
  const membership = await prisma.membership.findUnique({
    where: { id: membershipId },
    include: { session: { include: { sessionSteps: true } } },
  });
  if (!membership) return false;

  const currentStep = openStepOf(membership.session.sessionSteps);
  if (currentStep === null) return false;

  // Jeton de saisie : le retrait n'est possible qu'en saisie ouverte.
  // Positions validées ou étape passée = jeton rendu à l'animateur,
  // le joueur doit le reprendre via « Éditer mes positions ».
  const playerStep = await prisma.playerStep.findUnique({
    where: { membershipId_step: { membershipId, step: currentStep } },
  });
  if (playerStep !== null && !saisieOuverte(playerStep.status)) {
    return false;
  }

  const position = await prisma.position.findUnique({
    where: { dealId_membershipId: { dealId, membershipId } },
    include: { deal: { include: { positions: true } } },
  });
  if (!position) return false;
  if (position.takenAtStep !== currentStep) return false;

  await prisma.position.delete({ where: { id: position.id } });

  // Si l'affaire avait été fermée par le remplissage complet, la part
  // libérée la rend à nouveau souscriptible (S10a : le cumul en euros
  // repasse sous le montant cible).
  const souscritCents = position.deal.positions.reduce(
    (sum, position) => sum + position.investedCents,
    0
  ) - position.investedCents;
  if (
    position.deal.status === "CLOSED" &&
    souscritCents < position.deal.targetAmountCents
  ) {
    await prisma.deal.update({
      where: { id: position.deal.id },
      data: { status: "OPEN" },
    });
  }

  return true;
}
