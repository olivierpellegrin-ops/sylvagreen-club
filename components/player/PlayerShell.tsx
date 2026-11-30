import Link from "next/link";
import type { ReactNode } from "react";

// Cadre applicatif joueur (maquette FO-1) : bandeau SylvaGreen Club,
// identite du joueur, navigation a cinq onglets, corps de page.

export type PlayerTab =
  | "catalogue"
  | "portefeuille"
  | "documents"
  | "guide"
  | "parametres";

const TABS: ReadonlyArray<{ key: PlayerTab; label: string; href: string }> = [
  { key: "catalogue", label: "Catalogue", href: "/" },
  { key: "portefeuille", label: "Mon portefeuille", href: "/portefeuille" },
  { key: "documents", label: "Mes documents", href: "/documents" },
  { key: "guide", label: "Guide du jeu", href: "/guide" },
  { key: "parametres", label: "Paramètres", href: "/parametres" },
];

export default function PlayerShell({
  active,
  userName,
  subtitle,
  children,
}: {
  active: PlayerTab;
  userName: string;
  subtitle: string;
  children: ReactNode;
}) {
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
        {TABS.map((tab) => (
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
