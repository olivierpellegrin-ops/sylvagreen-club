import { currentStepOf, requirePlayer } from "@/lib/player";

import PlayerShell from "@/components/player/PlayerShell";

// Onglet "Guide du jeu" (maquette FO-6). Brique S4 : coquille avec le
// reglage essentiel ; guide complet en S8.

export default async function GuidePage() {
  const { user, membership } = await requirePlayer();
  const currentStep = currentStepOf(membership);
  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;

  return (
    <PlayerShell active="guide" userName={user.name ?? ""} subtitle={subtitle}>
      <div className="card">
        <h2 className="card-t">Guide du jeu</h2>
        <div className="encadre" style={{ margin: "0 0 12px" }}>
          Vous disposez d&apos;une enveloppe de 200 000,00 € fictifs. À chaque
          étape, vous choisissez des affaires du catalogue : le bouton unique
          en haut de l&apos;écran valide vos positions pour l&apos;étape. Une
          fois validé, vous pouvez encore éditer et reconfirmer jusqu&apos;à
          ce que l&apos;animateur gèle l&apos;étape et lance le calcul.
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Le guide complet (règles, produits, aléas) arrive avec la brique S8.
        </p>
      </div>
    </PlayerShell>
  );
}
