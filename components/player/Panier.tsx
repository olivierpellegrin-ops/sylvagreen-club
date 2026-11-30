import { removePositionAction } from "@/app/player-actions";

import { euros } from "@/lib/format";

// Panier de l'étape (brique S6, spec §4.1 « panier multi-positions ») :
// positions prises au jalon courant, retouchables librement jusqu'à
// la validation de l'étape par l'animateur. Chaque édition
// déverrouille le statut de saisie du joueur (barrière niveau 1).

export interface PanierRow {
  dealId: string;
  dealName: string;
  typeLabel: string;
  investedCents: number;
}

export default function Panier({
  positions,
  editable,
}: {
  positions: PanierRow[];
  editable: boolean;
}) {
  return (
    <section className="card">
      <h2 className="card-t">Mon panier — étape en cours</h2>
      {positions.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Aucune position saisie pour cette étape. Vous pouvez investir,
          ou déclarer « Je passe cette étape ».
        </p>
      ) : (
        positions.map((position) => (
          <div className="panier-row" key={position.dealId}>
            <span className="pr-name">{position.dealName}</span>
            <span className="badge b-cap">{position.typeLabel}</span>
            <span className="pr-invested">
              {euros(position.investedCents)} engagés
            </span>
            {editable ? (
              <form action={removePositionAction}>
                <input type="hidden" name="dealId" value={position.dealId} />
                <button type="submit" className="pbtn ghost tiny">
                  Retirer
                </button>
              </form>
            ) : null}
          </div>
        ))
      )}
    </section>
  );
}
