import Link from "next/link";
import type { ReactNode } from "react";

// Cadre applicatif joueur (maquette FO-1) : bandeau SylvaGreen Club,
// identite du joueur, navigation a cinq onglets, corps de page.
// Les comptes animateur/administrateur voient un onglet supplementaire
// vers le mini-cockpit d'animation (brique S5).

export type PlayerTab =
  | "catalogue"
  | "portefeuille"
  | "documents"
  | "guide"
  | "parametres"
  | "animation";

const TABS: ReadonlyArray<{ key: PlayerTab; label: string; href: string }> = [
  { key: "catalogue", label: "Catalogue", href: "/" },
  { key: "portefeuille", label: "Mon portefeuille", href: "/portefeuille" },
  { key: "documents", label: "Mes documents", href: "/documents" },
  { key: "guide", label: "Guide du jeu", href: "/guide" },
  { key: "parametres", label: "Paramètres", href: "/parametres" },
];

const ANIMATION_TAB = { key: "animation" as PlayerTab, label: "Animation", href: "/animation" };

export default function PlayerShell({
  active,
  userName,
  subtitle,
  canAnimate = false,
  children,
}: {
  active: PlayerTab;
  userName: string;
  subtitle: string;
  canAnimate?: boolean;
  children: ReactNode;
}) {
  const tabs = canAnimate ? [...TABS, ANIMATION_TAB] : TABS;

  return (
    <div className="app-frame">
      <header className="app-head">
        <div className="logo">
          SylvaGreen <span>Club</span>
        </div>
        <div className="who">
          <b>{userName}</b>
          <br />
          {subtitle}
        </div>
      </header>
      <nav className="app-nav">
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            className={tab.key === active ? "cur" : ""}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="app-body">{children}</div>
    </div>
  );
}
