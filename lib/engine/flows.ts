import type {
  EngineDeal,
  EngineEntry,
  EngineEvent,
  EngineFlow,
} from "./types";

import { applyEvents } from "./transform";

// Part d'un souscripteur dans une échéance : la quote-part de l'affaire
// portée par le joueur (10 % de l'acompte en crédit-bail, part de la
// levée en capital), en centimes arrondis.
export function subscriberShareCents(
  amountCents: number,
  deal: Pick<EngineDeal, "targetAmountCents" | "partPerSubscriberCents">
): number {
  if (deal.targetAmountCents <= 0 || deal.partPerSubscriberCents <= 0) {
    return 0;
  }
  return Math.round(
    (amountCents * deal.partPerSubscriberCents) / deal.targetAmountCents
  );
}

// Flux de trésorerie d'un souscripteur sur une affaire (couche 1 + 2) :
// l'échéancier est d'abord transformé par les événements révélés, puis
// chaque échéance est convertie en part de souscripteur, signée par
// phase (ACOMPTE = décaissement, le reste = encaissement) et positionnée
// sur l'axe de temps de la session : origine de l'affaire = apparition
// au catalogue × pas de simulation.
//
// Règle S10a (01/12, Olivier) : le joueur choisit sa part de l'affaire
// par tranches de 10 % (10 % → 100 %). `shareCents` = souscription du
// joueur pour ce pourcentage ; par défaut (omis), il vaut la part
// historique de l'affaire (une tranche de 10 %), ce qui préserve les
// calculs d'une part fixe (moteur, tests, seed).
//
// Garde de prise de position : une échéance échue avant que le joueur
// n'entre sur l'affaire (jalon de la fenêtre < takenAtStep) n'est pas
// due par ce joueur.
export function positionFlows(
  deal: EngineDeal,
  entries: readonly EngineEntry[],
  events: readonly EngineEvent[],
  stepDurationMonths: number,
  takenAtStep: number,
  shareCents?: number
): EngineFlow[] {
  if (stepDurationMonths <= 0) {
    return [];
  }

  // Quote-part du joueur : souscription choisie (S10a) ou part fixe
  // de l'affaire par défaut.
  const share =
    shareCents !== undefined && shareCents > 0
      ? shareCents
      : deal.partPerSubscriberCents;

  const origin = deal.appearAtStep * stepDurationMonths;
  const transformed = applyEvents(entries, events);
  const flows: EngineFlow[] = [];

  for (const entry of transformed) {
    const month = origin + entry.monthIndex;
    if (month < 0) continue;

    const flowStep = Math.floor(month / stepDurationMonths);

    // Passe S10l (Olivier 01/12) : un joueur peut revenir à une étape
    // ultérieure FINIR une affaire non close — sa souscription reste
    // DUE. Les acomptes échus avant son entrée sont donc rebookés au
    // mois de son entrée (il paie sa part quand il entre) ; seuls les
    // ENCAISSEMENTS échus avant l'entrée restent perdus (avancement,
    // premiers loyers : ils ne lui appartiennent pas).
    if (flowStep < takenAtStep) {
      if (entry.phase !== "ACOMPTE") continue;
      const entryMonth = takenAtStep * stepDurationMonths;
      flows.push({
        month: entryMonth,
        phase: entry.phase,
        amountCents:
          deal.targetAmountCents <= 0
            ? 0
            : Math.round((entry.amountCents * share) / deal.targetAmountCents),
        direction: -1,
        label: entry.label ?? entry.phase,
      });
      continue;
    }

    flows.push({
      month,
      phase: entry.phase,
      amountCents:
        deal.targetAmountCents <= 0
          ? 0
          : Math.round((entry.amountCents * share) / deal.targetAmountCents),
      direction: entry.phase === "ACOMPTE" ? -1 : 1,
      label: entry.label ?? entry.phase,
    });
  }

  return flows;
}

// Flux tombant dans une fenêtre de simulation [fromMonth, toMonth[ :
// la fenêtre du jalon n, avec un pas D, est [n × D, (n + 1) × D[.
export function flowsInWindow(
  flows: readonly EngineFlow[],
  fromMonth: number,
  toMonth: number
): EngineFlow[] {
  return flows.filter(
    (flow) => flow.month >= fromMonth && flow.month < toMonth
  );
}
