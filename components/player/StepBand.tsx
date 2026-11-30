// Bandeau d'etapes T0 -> T4 + resolution (maquette FO-1, barriere a
// deux niveaux) : statut de chaque jalon de session, et bouton unique
// d'etat du joueur. Brique S4 : rendu complet a partir des jalons en
// base, boutons inertes (la passation d'ordre arrive en S6, le
// figage au calcul en S5).

export interface StepBandProps {
  steps: ReadonlyArray<{ step: number; status: string }>;
  currentStep: number | null;
  playerStatus: "PENDING" | "CONFIRMED" | "PASSED" | null;
  positionsCount: number;
}

export default function StepBand({
  steps,
  currentStep,
  playerStatus,
  positionsCount,
}: StepBandProps) {
  const ordered = steps.slice().sort((a, b) => a.step - b.step);
  const plural = positionsCount > 1 ? "s" : "";

  return (
    <div className="stepband">
      {ordered.map((step, index) => (
        <span key={step.step}>
          {index > 0 ? <span className="sep">›</span> : null}{" "}
          {step.status === "CLOSED" ? (
            <span className="sb done">T{step.step} ✓ validée</span>
          ) : step.step === currentStep ? (
            <span className="sb cur">T{step.step} · en cours</span>
          ) : (
            <span className="sb">T{step.step}</span>
          )}{" "}
        </span>
      ))}
      <span className="sep">›</span>{" "}
      <span className="sb reso">5 → 10 ans · résolution</span>
      <div className="me">
        {currentStep === null ? (
          <small>Partie terminée</small>
        ) : playerStatus === "PASSED" ? (
          <small>Étape passée</small>
        ) : (
          <>
            <small>
              {positionsCount} position{plural} saisie{plural}
            </small>
            <button
              type="button"
              className="pbtn"
              disabled
              title="Passation d'ordre : brique S6"
            >
              {playerStatus === "CONFIRMED" ? "Éditer" : "Valider"} mes
              positions ({positionsCount})
            </button>
            <button
              type="button"
              className="pbtn ghost"
              disabled
              title="Passation d'ordre : brique S6"
            >
              Je passe cette étape
            </button>
          </>
        )}
      </div>
    </div>
  );
}
