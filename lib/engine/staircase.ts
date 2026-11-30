import type { EngineFlow } from "./types";

// Courbe de valeur du portefeuille (brique S7, spec §4.1 « courbe de
// valeur du portefeuille ») : courbe en escalier, une marche par pas
// de simulation, de la valeur totale du joueur (trésorerie +
// valorisation des positions actives) au fil des jalons T0 → T4.
//
// Convention moteur (cohérence des chiffres, spec §6.4) : la valeur
// affichée au jalon n est la trésorerie cumulée à la fin de la fenêtre
// du jalon (mois < (n + 1) × pas) augmentée des gains potentiels —
// encaissements positifs restant à percevoir au-delà de cette fenêtre
// sur les échéanciers transformés par les événements révélés. Le
// journal de trésorerie étant réécrit depuis l'origine à chaque
// validation (lib/simulation.ts), recalculer les flux depuis les
// positions avec les événements révélés actuels redonne exactement le
// journal pour les mois passés : une seule source de vérité.
//
// Les jalons non encore validés sont des PROJECTIONS (points grisés à
// l'écran, maquette FO-4) : mêmes formules, mêmes échéanciers, mais
// le futur peut encore être modifié par des événements non révélés.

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
  // Valeur totale du joueur à la fin du jalon (trésorerie + gains
  // potentiels des positions détenues).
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
    let cash = initialCashCents;
    let potential = 0;
    let newPositions = 0;

    for (const position of positions) {
      if (position.takenAtStep === step) {
        newPositions += 1;
      }
      // Position pas encore souscrite à ce jalon : elle ne compte ni
      // en trésorerie ni en valorisation.
      if (position.takenAtStep > step) {
        continue;
      }
      for (const flow of position.flows) {
        if (flow.month < through) {
          cash += flow.direction * flow.amountCents;
        } else if (flow.direction > 0) {
          potential += flow.amountCents;
        }
      }
    }

    points.push({
      step,
      month: through,
      valueCents: cash + potential,
      projected: lastValidatedStep === null || step > lastValidatedStep,
      newPositions,
    });
  }
  return points;
}
