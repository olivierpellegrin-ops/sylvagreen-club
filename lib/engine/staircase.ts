import type { EngineFlow } from "./types";

// Barres de valeur du portefeuille (brique S7d, spec §4.1 « courbe de
// valeur du portefeuille ») : pour chaque jalon T0 → T4, trois barres
// — trésorerie, positions (capital engagé) et gains potentiels.
// Décision actée avec Olivier (30/11, S7d) : la courbe en escalier de
// S7c restait illisible tant les encaissements sont petits devant
// l'enveloppe ; un bar-graphe vertical en kilo-euros, ancré à zéro et
// calé sur le plafond du conteneur, montre d'un coup d'œil où est
// l'argent du joueur à chaque étape. Le module reste générique sur le
// nombre de jalons (T0 → T4 aujourd'hui, jusqu'à T10 si le jeu
// s'allonge).
//
// Trois séries, en fin de fenêtre du jalon (mois < (n + 1) × pas) :
// - TRÉSORERIE : enveloppe de départ + flux passés signés (acomptes
//   débités, loyers encaissés) — l'argent liquide, réinvestissable ;
// - POSITIONS (capital engagé) : acomptes versés dans les affaires
//   vivantes à ce jalon (une affaire dont tout l'échéancier est
//   échue ou tronquée par un CLOSE ne pèse plus : son capital est
//   revenu en trésorerie ou perdu) ;
// - GAINS POTENTIELS : encaissements restant à percevoir au-delà de
//   la fenêtre, sur les échéanciers transformés par les événements
//   révélés.
//
// Convention moteur (spec §6.4) : le journal de trésorerie étant
// réécrit depuis l'origine à chaque validation (lib/simulation.ts),
// recalculer les flux depuis les positions redonne exactement le
// journal pour les mois passés : une seule source de vérité.
//
// Les jalons non encore validés sont des PROJECTIONS (barres
// estompées à l'écran, maquette FO-4) : mêmes formules, mêmes
// échéanciers, mais le futur peut encore être modifié par des
// événements non révélés.
//
// NB : le fichier garde son nom historique staircase.ts (brique S7)
// pour éviter une suppression + recréation via le connecteur GitHub.

export interface PortfolioPosition {
  // Jalon de prise de position : les flux du joueur ne courent qu'à
  // partir de ce jalon (garde du moteur flowStep >= takenAtStep).
  takenAtStep: number;
  // Flux du joueur sur l'affaire, calculés par positionFlows sur
  // l'échéancier transformé par les événements révélés.
  flows: EngineFlow[];
}

export interface PortfolioInput {
  initialCashCents: number;
  stepDurationMonths: number;
  // Nombre de jalons de la session (T0 → T4 = 5).
  stepCount: number;
  // Dernier jalon validé par l'animateur (statut CLOSED) ; null si
  // aucun jalon n'est encore validé.
  lastValidatedStep: number | null;
  positions: PortfolioPosition[];
}

export interface PortfolioBar {
  // Jalon (0 = T0, 4 = T4).
  step: number;
  // Mois simulé de fin de fenêtre du jalon : (step + 1) × pas.
  month: number;
  // Trésorerie en fin de fenêtre : enveloppe + flux passés signés.
  cashCents: number;
  // Capital engagé : acomptes versés dans les affaires vivantes.
  engagedCents: number;
  // Gains potentiels : encaissements restant à percevoir.
  potentialCents: number;
  // Jalon non encore validé : barres projetées.
  projected: boolean;
  // Positions souscrites pendant ce jalon (marqueur de
  // souscription, pointillé orange de la maquette FO-4).
  newPositions: number;
}

export function portfolioBars(input: PortfolioInput): PortfolioBar[] {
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

  const bars: PortfolioBar[] = [];
  for (let step = 0; step < stepCount; step += 1) {
    const through = (step + 1) * stepDurationMonths;
    let cash = initialCashCents;
    let engaged = 0;
    let potential = 0;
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
      // Affaire vivante à ce jalon : il reste des flux au-delà de la
      // fenêtre. Une affaire dont tout l'échéancier est échu ou
      // tronqué par un CLOSE révélé est morte : son capital est
      // revenu en trésorerie (VR, sortie) ou est perdu (défaut).
      const alive = position.flows.some((flow) => flow.month >= through);
      for (const flow of position.flows) {
        if (flow.month < through) {
          // Acomptes débités et loyers encaissés : trésorerie.
          cash += flow.direction * flow.amountCents;
          if (flow.direction < 0 && alive) {
            // Acompte versé dans une affaire encore vivante à ce
            // jalon : capital engagé.
            engaged += flow.amountCents;
          }
        } else if (flow.direction > 0) {
          // Encaissement à venir : gain potentiel.
          potential += flow.amountCents;
        }
        // Acompte pas encore débité : encore en trésorerie, il ne
        // pèse ni en engagé ni en potentiel.
      }
    }

    bars.push({
      step,
      month: through,
      cashCents: cash,
      engagedCents: engaged,
      potentialCents: potential,
      projected: lastValidatedStep === null || step > lastValidatedStep,
      newPositions,
    });
  }
  return bars;
}
