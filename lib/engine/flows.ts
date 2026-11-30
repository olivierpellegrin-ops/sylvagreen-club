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
// Garde de prise de position : une échéance échue avant que le joueur
// n'entre sur l'affaire (jalon de la fenêtre < takenAtStep) n'est pas
// due par ce joueur.
export function positionFlows(
  deal: EngineDeal,
  entries: readonly EngineEntry[],
  events: readonly EngineEvent[],
  stepDurationMonths: number,
  takenAtStep: number
): EngineFlow[] {
  if (stepDurationMonths <= 0) {
    return [];
  }

  const origin = deal.appearAtStep * stepDurationMonths;
  const transformed = applyEvents(entries, events);
  const flows: EngineFlow[] = [];

  for (const entry of transformed) {
    const month = origin + entry.monthIndex;
    if (month < 0) continue;

    const flowStep = Math.floor(month / stepDurationMonths);
    if (flowStep < takenAtStep) continue;

    flows.push({
      month,
      phase: entry.phase,
      amountCents: subscriberShareCents(entry.amountCents, deal),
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
