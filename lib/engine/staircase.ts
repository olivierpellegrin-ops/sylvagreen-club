import type { EngineFlow } from "./types";

// Courbe de valeur du portefeuille (brique S7, spec §4.1 « courbe de
// valeur du portefeuille ») : courbe en escalier, une marche par pas
// de simulation, de la valeur du joueur au fil des jalons T0 → T4.
//
// Sémantique actée avec Olivier (brique S7c) : la valeur au jalon n
// est la TRÉSORERIE + LE CAPITAL ENGAGÉ des positions détenues, soit
// l'enveloppe de départ + les gains encaissés à la fin de la fenêtre
// du jalon (mois < (n + 1) × pas). La mise d'une position active est
// comptée à son coût et ses acomptes débités de la trésorerie
// l'annulent exactement : la courbe ne baisse donc pas à la
// souscription, elle CROÎT à chaque loyer versé — les gains
// retombent dans la trésorerie et se réinvestissent au jalon
// suivant (spec §3.3). Une affaire perdue cesse simplement de faire
// croître la courbe.
//
// L'ancienne définition (trésorerie + gains potentiels, les flux
// futurs pré-comptés à chaque jalon) rendait la courbe quasi plate :
// un loyer encaissé sortait des « potentiels » au même moment où il
// entrait en trésorerie.
//
// Les jalons non encore validés sont des PROJECTIONS (points grisés
// à l'écran, maquette FO-4) : mêmes formules, mêmes échéanciers
// transformés par les événements révélés, mais le futur peut encore
// être modifié par des événements non révélés.

export interface StairPosition {
  // Jalon de prise de position : les flux du joueur ne courent qu'à
  // partir de ce jalon (garde du moteur flowStep >= takenAtStep).
  takenAtStep: number;
  // Flux du joueur sur l'affaire, calculés par positionFlows sur
  // l'échéancier transformé par les événements révélés.
  flows: EngineFlow[];
}

export interface StairInput {
  initialCashCents: number;
  stepDurationMonths: number;
  // Nombre de jalons de la session (T0 → T4 = 5).
  stepCount: number;
  // Dernier jalon validé par l'animateur (statut CLOSED) ; null si
  // aucun jalon n'est encore validé.
  lastValidatedStep: number | null;
  positions: StairPosition[];
}

export interface StairPoint {
  // Jalon (0 = T0, 4 = T4).
  step: number;
  // Mois simulé de fin de fenêtre du jalon : (step + 1) × pas.
  month: number;
  // Valeur du joueur à la fin du jalon : enveloppe + gains
  // encaissés à ce jour (trésorerie + capital engagé).
  valueCents: number;
  // Jalon non encore validé : valeur projetée.
  projected: boolean;
  // Positions souscrites pendant ce jalon (marqueur de souscription,
  // pointillé orange de la maquette FO-4).
  newPositions: number;
}

export function staircaseValues(input: StairInput): StairPoint[] {
  const {
    initialCashCents,
    stepDurationMonths,
    stepCount,
    lastValidatedStep,
    positions,
  } = input;

  if (stepDurationMonths <= 0) {
    return [];
  }

  const points: StairPoint[] = [];
  for (let step = 0; step < stepCount; step += 1) {
    const through = (step + 1) * stepDurationMonths;
    // Gains encaissés à la fin de la fenêtre du jalon : seuls les
    // encaissements (direction > 0) versés avant la frontière
    // comptent. Les acomptes sont couverts par la mise engagée, la
    // courbe ne redescend jamais : elle marque le pas si aucun loyer
    // n'est versé et croît à chaque encaissement.
    let encaisse = 0;
    let newPositions = 0;

    for (const position of positions) {
      if (position.takenAtStep === step) {
        newPositions += 1;
      }
      // Position pas encore souscrite à ce jalon : rien n'est ni
      // sorti ni rentré pour elle.
      if (position.takenAtStep > step) {
        continue;
      }
      for (const flow of position.flows) {
        if (flow.month < through && flow.direction > 0) {
          encaisse += flow.amountCents;
        }
      }
    }

    points.push({
      step,
      month: through,
      valueCents: initialCashCents + encaisse,
      projected: lastValidatedStep === null || step > lastValidatedStep,
      newPositions,
    });
  }
  return points;
}
