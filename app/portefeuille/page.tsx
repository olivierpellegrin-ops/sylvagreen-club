import { currentStepOf, requirePlayer } from "@/lib/player";

import PlayerShell from "@/components/player/PlayerShell";

// Ecran FO-4 (maquette) : portefeuille et gains du joueur.
// Brique S4 : coquille au charte definitive, contenu en S7.

export default async function PortefeuillePage() {
  const { user, membership } = await requirePlayer();
  const currentStep = currentStepOf(membership);
  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;

  return (
    <PlayerShell active="portefeuille" userName={user.name ?? ""} subtitle={subtitle}>
      <div className="card">
        <h2 className="card-t">Mon portefeuille</h2>
        <p className="muted" style={{ margin: 0 }}>
          Vos positions, la courbe de valeur de vos affaires et vos gains
          suivront ici avec la brique S7 (portefeuille &amp; gains), dès que le
          moteur de simulation (S5) et la passation d&apos;ordre (S6) seront en
          place.
        </p>
      </div>
    </PlayerShell>
  );
}
