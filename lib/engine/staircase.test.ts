import { describe, expect, it } from "vitest";

import { portfolioBars } from "./staircase";
import type { EngineFlow } from "./types";

// Tests des barres de valeur du portefeuille (briques S7/S7c/S7d,
// spec §4.1) : le module est pur, les fixtures reprennent la
// convention du moteur (mois absolus, ACOMPTE = décaissement, flux
// signés par direction). Trois séries par jalon : trésorerie
// (enveloppe + flux passés), positions (acomptes versés dans les
// affaires vivantes), gains potentiels (encaissements à venir).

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

describe("portfolioBars", () => {
  it("sans position ni jalon validé : trésorerie plate à l'enveloppe, tout projeté", () => {
    const bars = portfolioBars({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: null,
      positions: [],
    });
    expect(bars).toHaveLength(5);
    for (const bar of bars) {
      expect(bar.cashCents).toBe(INITIAL);
      expect(bar.engagedCents).toBe(0);
      expect(bar.potentialCents).toBe(0);
      expect(bar.projected).toBe(true);
      expect(bar.newPositions).toBe(0);
      expect(bar.month).toBe((bar.step + 1) * D);
    }
  });

  it("sépare trésorerie, capital engagé et gains potentiels à chaque jalon", () => {
    // Position prise à T0 : acompte 72 000 € dans la fenêtre T0, puis
    // 6 000 € de loyers versés dans les fenêtres suivantes.
    const flows = [
      flow(0, 7_200_000, -1),
      flow(3, 600_000, 1),
      flow(D + 2, 600_000, 1),
      flow(2 * D + 5, 600_000, 1),
      flow(4 * D + 1, 600_000, 1),
    ];
    const bars = portfolioBars({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 1,
      positions: [{ takenAtStep: 0, flows }],
    });

    // Fin T0 : acompte débité de la trésorerie, un loyer encaissé,
    // le capital engagé et trois loyers restent potentiels.
    expect(bars[0].cashCents).toBe(INITIAL - 7_200_000 + 600_000);
    expect(bars[0].engagedCents).toBe(7_200_000);
    expect(bars[0].potentialCents).toBe(3 * 600_000);
    // Fin T1 : un loyer de plus versé — la trésorerie croît à chaque
    // encaissement, les gains futurs ne sont pas pré-comptés.
    expect(bars[1].cashCents).toBe(INITIAL - 7_200_000 + 2 * 600_000);
    expect(bars[1].engagedCents).toBe(7_200_000);
    expect(bars[1].potentialCents).toBe(2 * 600_000);
    // Fin T4 : tout l'échéancier est échu — plus de capital engagé
    // (il est revenu en trésorerie) ni de potentiel.
    expect(bars[4].cashCents).toBe(INITIAL - 7_200_000 + 4 * 600_000);
    expect(bars[4].engagedCents).toBe(0);
    expect(bars[4].potentialCents).toBe(0);
    // Marqueur de souscription posé sur T0 uniquement.
    expect(bars[0].newPositions).toBe(1);
    expect(bars[1].newPositions).toBe(0);
    // T0 et T1 validés : réels ; au-delà : projetés.
    expect(bars[0].projected).toBe(false);
    expect(bars[1].projected).toBe(false);
    expect(bars[2].projected).toBe(true);
  });

  it("une position prise plus tard ne pèse pas sur les jalons antérieurs", () => {
    const flows = [flow(2 * D, 5_000_000, -1), flow(3 * D, 8_000_000, 1)];
    const bars = portfolioBars({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 4,
      positions: [{ takenAtStep: 2, flows }],
    });
    // Fin T1 : la position n'existe pas encore.
    expect(bars[1].cashCents).toBe(INITIAL);
    expect(bars[1].engagedCents).toBe(0);
    expect(bars[1].newPositions).toBe(0);
    // Fin T2 : la souscription débite la trésorerie et gonfle le
    // capital engagé, la sortie reste potentielle.
    expect(bars[2].cashCents).toBe(INITIAL - 5_000_000);
    expect(bars[2].engagedCents).toBe(5_000_000);
    expect(bars[2].potentialCents).toBe(8_000_000);
    expect(bars[2].newPositions).toBe(1);
    // Fin T3 : la sortie est encaissée, l'affaire est morte — plus
    // de capital engagé ni de potentiel.
    expect(bars[3].cashCents).toBe(INITIAL - 5_000_000 + 8_000_000);
    expect(bars[3].engagedCents).toBe(0);
    expect(bars[3].potentialCents).toBe(0);
  });

  it("une affaire tronquée par un CLOSE révélé libère le capital engagé", () => {
    // Acomptes versés à T0, puis l'échéancier est tronqué : plus
    // aucun flux au-delà de la fenêtre T1.
    const flows = [
      flow(0, 5_000_000, -1),
      flow(5, 1_000_000, -1),
      flow(D + 1, 600_000, 1),
    ];
    const bars = portfolioBars({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 4,
      positions: [{ takenAtStep: 0, flows }],
    });
    // Fin T0 : affaire vivante (un loyer reste), capital engagé.
    expect(bars[0].cashCents).toBe(INITIAL - 6_000_000);
    expect(bars[0].engagedCents).toBe(6_000_000);
    expect(bars[0].potentialCents).toBe(600_000);
    // Fin T1 : dernier loyer encaissé, affaire morte — le capital
    // n'est plus engagé (perdu ou revenu), le potentiel est nul.
    expect(bars[1].cashCents).toBe(INITIAL - 6_000_000 + 600_000);
    expect(bars[1].engagedCents).toBe(0);
    expect(bars[1].potentialCents).toBe(0);
  });

  it("dernier jalon validé : aucune barre projetée (fin de partie)", () => {
    const bars = portfolioBars({
      initialCashCents: INITIAL,
      stepDurationMonths: D,
      stepCount: 5,
      lastValidatedStep: 4,
      positions: [],
    });
    expect(bars.every((bar) => !bar.projected)).toBe(true);
  });
});
