import { describe, expect, it } from "vitest";

import { staircaseValues } from "./staircase";
import type { EngineFlow } from "./types";

// Tests de la courbe de valeur en escalier (briques S7/S7c, spec
// §4.1) : le module est pur, les fixtures reprennent la convention du
// moteur (mois absolus, ACOMPTE = décaissement, flux signés par
// direction). Sémantique S7c : valeur = enveloppe + gains encaissés
// à la fin de la fenêtre du jalon (trésorerie + capital engagé) —
// la souscription ne fait pas baisser la courbe, chaque loyer versé
// la fait croître.

const D = 18; // pas de simulation par défaut du schéma (18 mois)
const INITIAL = 20_000_000; // enveloppe de départ : 200 000,00 €

function flow(
  month: number,
  amountCents: number,
  direction: -1 | 1
): EngineFlow {
  return {
    month,
    phase: direction < 0 ? "ACOMPTE" : "LOYER",
    amountCents,
    direction,
    label: direction < 0 ? "Acompte de fabrication" : "Loyer",
  };
}

describe("staircaseValues", () => {
  it("sans position ni jalon validé : valeur plate à l'enveloppe, tout projeté", () => {
    const points = staircaseValues({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: null,
      positions: [],
    });
    expect(points).toHaveLength(5);
    for (const point of points) {
      expect(point.valueCents).toBe(INITIAL);
      expect(point.projected).toBe(true);
      expect(point.newPositions).toBe(0);
      expect(point.month).toBe((point.step + 1) * D);
    }
  });

  it("croît à chaque loyer encaissé : enveloppe + gains versés à ce jour", () => {
    // Position prise à T0 : acompte 72 000 € dans la fenêtre T0, puis
    // 6 000 € de loyers versés dans les fenêtres suivantes.
    const flows = [
      flow(0, 7_200_000, -1),
      flow(3, 600_000, 1),
      flow(D + 2, 600_000, 1),
      flow(2 * D + 5, 600_000, 1),
      flow(4 * D + 1, 600_000, 1),
    ];
    const points = staircaseValues({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 1,
      positions: [{ takenAtStep: 0, flows }],
    });

    // Fin T0 : la mise (72 000 €) est engagée, un loyer versé.
    expect(points[0].valueCents).toBe(INITIAL + 600_000);
    // Fin T1 : un loyer de plus versé — la courbe croît à chaque
    // encaissement, les gains futurs ne sont pas pré-comptés.
    expect(points[1].valueCents).toBe(INITIAL + 2 * 600_000);
    // Fin T4 : quatre loyers encaissés au total.
    expect(points[4].valueCents).toBe(INITIAL + 4 * 600_000);
    // Marqueur de souscription posé sur T0 uniquement.
    expect(points[0].newPositions).toBe(1);
    expect(points[1].newPositions).toBe(0);
    // T0 et T1 validés : réels ; au-delà : projetés.
    expect(points[0].projected).toBe(false);
    expect(points[1].projected).toBe(false);
    expect(points[2].projected).toBe(true);
  });

  it("une position prise plus tard ne pèse pas sur les jalons antérieurs", () => {
    const flows = [flow(2 * D, 5_000_000, -1), flow(3 * D, 8_000_000, 1)];
    const points = staircaseValues({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 4,
      positions: [{ takenAtStep: 2, flows }],
    });
    // Fin T1 : la position n'existe pas encore.
    expect(points[1].valueCents).toBe(INITIAL);
    expect(points[1].newPositions).toBe(0);
    // Fin T2 : la souscription (5 000 € décaissés) ne fait pas
    // baisser la courbe — la mise est engagée, comptée à son coût.
    expect(points[2].valueCents).toBe(INITIAL);
    expect(points[2].newPositions).toBe(1);
    // Fin T3 : le flux de sortie est encaissé.
    expect(points[3].valueCents).toBe(INITIAL + 8_000_000);
  });

  it("dernier jalon validé : aucun point projeté (fin de partie)", () => {
    const points = staircaseValues({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 4,
      positions: [],
    });
    expect(points.every((point) => !point.projected)).toBe(true);
  });
});
