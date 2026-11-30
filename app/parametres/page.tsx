import { currentStepOf, requirePlayer } from "@/lib/player";

import LogoutButton from "@/components/LogoutButton";
import PlayerShell from "@/components/player/PlayerShell";

// Onglet "Paramètres" (maquette FO-7) : compte joueur, session,
// deconnexion. Brique S4 : informations reelles du compte.

const ROLE_LABELS: Record<string, string> = {
  PLAYER: "Joueur",
  ANIMATOR: "Animateur",
  ADMIN: "Administrateur",
};

export default async function ParametresPage() {
  const { user, membership } = await requirePlayer();
  const currentStep = currentStepOf(membership);
  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;

  return (
    <PlayerShell active="parametres" userName={user.name ?? ""} subtitle={subtitle}>
      <div className="card">
        <h2 className="card-t">Mon compte</h2>
        <dl className="kv">
          <dt>Nom</dt>
          <dd>{user.name}</dd>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Rôle</dt>
          <dd>{ROLE_LABELS[user.role] ?? user.role}</dd>
          <dt>Session</dt>
          <dd>{membership.session.name}</dd>
        </dl>
      </div>
      <div className="card">
        <h2 className="card-t">Session</h2>
        <p className="muted" style={{ margin: "0 0 12px" }}>
          Simulation pédagogique : aucune donnée bancaire n&apos;est collectée
          en mode simulation. Les préférences de compte arriveront avec la
          brique S8.
        </p>
        <LogoutButton />
      </div>
    </PlayerShell>
  );
}
