import { currentStepOf, requirePlayer } from "@/lib/player";

import PlayerShell from "@/components/player/PlayerShell";

// Onglet "Mes documents" (maquette FO) : fiches affaires, confirmations
// d'ordre et reportings. Brique S4 : coquille, contenu en S8.

export default async function DocumentsPage() {
  const { user, membership } = await requirePlayer();
  const currentStep = currentStepOf(membership);
  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;

  return (
    <PlayerShell active="documents" userName={user.name ?? ""} subtitle={subtitle}>
      <div className="card">
        <h2 className="card-t">Mes documents</h2>
        <p className="muted" style={{ margin: 0 }}>
          Fiches affaires, confirmations d&apos;ordre et reportings de session
          seront disponibles ici avec la brique S8.
        </p>
      </div>
    </PlayerShell>
  );
}
