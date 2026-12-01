"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import { euros } from "@/lib/format";
import { takePositionAction } from "@/app/player-actions";

// Écran FO-3 (règle S10a, Olivier 01/12) : le joueur choisit sa part
// de l'affaire par tranches de 10 % (10 % → 100 %, plusieurs joueurs
// peuvent se partager une affaire, un joueur peut la prendre entière).
// Dix boutons occupent toute la largeur du cadre ; le récapitulatif et
// la trésorerie après ordre se recalculent en direct côté client à
// partir des projections calculées par le moteur côté serveur (une
// par pourcentage) : les chiffres affichés viennent du même moteur que
// le journal de trésorerie (spec §6.4).

export interface PartOption {
  // Pourcentage choisi : 10, 20, … 100.
  pct: number;
  // Souscription correspondante (flux ACOMPTE du joueur).
  subscriptionCents: number;
  // Encaissements projetés (échéancier courant, événements révélés).
  encaissementsCents: number;
  // Gain net projeté.
  gainCents: number;
  // Mois absolu du dernier flux (sortie projetée), null si aucun.
  lastFlowMonth: number | null;
  // Pourcentage supérieur à ce qui reste à souscrire sur l'affaire.
  disabled: boolean;
}

export default function PartChoice({
  dealId,
  options,
  souscriptionLabel,
  availableCents,
  bottomLinks,
  currentPct = null,
  editing = false,
}: {
  dealId: string;
  options: PartOption[];
  souscriptionLabel: string;
  availableCents: number;
  bottomLinks?: ReactNode;
  // Passe S10g : pourcentage de la position déjà prise (mode édition).
  currentPct?: number | null;
  editing?: boolean;
}) {
  const enabled = options.filter((option) => !option.disabled);
  // En édition, le pourcentage actuel du joueur est présélectionné.
  const [selectedPct, setSelectedPct] = useState<number>(() => {
    if (currentPct !== null) return currentPct;
    return enabled.length > 0 ? enabled[0].pct : 10;
  });
  const selected =
    options.find((option) => option.pct === selectedPct) ?? options[0];

  const remainingAfterOrder = availableCents - selected.subscriptionCents;
  const insufficient = remainingAfterOrder < 0;
  const sortieAnnees =
    selected.lastFlowMonth !== null
      ? Math.round((selected.lastFlowMonth / 12) * 10) / 10
      : null;

  return (
    <>
      <div className="card">
        <h3 className="card-t">
          {editing ? "Modifier ma part" : "Ma part de l&apos;acompte"}
        </h3>
        <div className="part-pct">
          {options.map((option) => (
            <button
              key={option.pct}
              type="button"
              className={`pct-btn${
                option.pct === selectedPct ? " on" : ""
              }`}
              disabled={option.disabled}
              onClick={() => setSelectedPct(option.pct)}
            >
              {option.pct} %
            </button>
          ))}
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          Vous choisissez votre part de l&apos;affaire par tranches de
          10 % : un joueur peut prendre de 10 % à 100 % de l&apos;acompte,
          et plusieurs joueurs se partagent l&apos;affaire jusqu&apos;à
          sa complétion à 100 % (elle devient alors close).
        </p>
      </div>

      <div className="card ordre-recap">
        <h3 className="card-t">Récapitulatif avant confirmation</h3>
        <table className="kv-table">
          <tbody>
            <tr>
              <td>{souscriptionLabel}</td>
              <td className="r">
                <b>{euros(selected.subscriptionCents, 2)}</b>
              </td>
            </tr>
            <tr>
              <td>Part de l&apos;affaire</td>
              <td className="r">
                <b>{selectedPct} %</b>
              </td>
            </tr>
            <tr>
              <td>Encaissements projetés (échéancier courant)</td>
              <td className="r">{euros(selected.encaissementsCents, 2)}</td>
            </tr>
            <tr>
              <td>Gain projeté net</td>
              <td className="r">
                <b className="up">{euros(selected.gainCents, 2)}</b>
              </td>
            </tr>
            <tr>
              <td>Ma trésorerie après ordre (provisoire)</td>
              <td className="r">
                <b>{euros(Math.max(0, remainingAfterOrder), 2)}</b>
              </td>
            </tr>
            <tr>
              <td>Sortie projetée</td>
              <td className="r">
                {selected.lastFlowMonth !== null && sortieAnnees !== null
                  ? `mois ${selected.lastFlowMonth} de la simulation (≈ ${sortieAnnees} ans)`
                  : "—"}
              </td>
            </tr>
          </tbody>
        </table>
        <p className="ordre-note">
          Projection calculée par le moteur de simulation sur l&apos;échéancier
          courant : les aléas non révélés peuvent la modifier.
        </p>
      </div>

      {insufficient ? (
        <div className="warn">
          <b>Trésorerie insuffisante.</b> Cette part exige{" "}
          {euros(selected.subscriptionCents, 2)} de souscription, votre
          enveloppe disponible à cette étape est de {euros(availableCents, 2)}.
          Choisissez un pourcentage plus faible, retirez une position du
          panier, ou choisissez une autre affaire.
        </div>
      ) : null}

      <div className="ordre-final">
        <form action={takePositionAction}>
          <input type="hidden" name="dealId" value={dealId} />
          <input type="hidden" name="percentage" value={selectedPct} />
          <input
            type="hidden"
            name="redirectTo"
            value={editing ? `/affaires/${dealId}` : "/"}
          />
          <button type="submit" className="pbtn big" disabled={insufficient}>
            {editing ? "Modifier ma position" : "Confirmer ma position"} (
            {selectedPct} %)
          </button>
        </form>
        {bottomLinks}
      </div>
    </>
  );
}
