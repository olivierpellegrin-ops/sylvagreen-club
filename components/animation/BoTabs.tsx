import Link from "next/link";

// Navigation interne du backoffice animateur : une vue par maquette
// BO-8 (Session), BO-11 (Joueurs), BO-9 (Affaires), BO-10 (éditeur
// d'affaires) ; le classement projetable et le calendrier 10 ans
// s'ajouteront au fil des briques S9. L'écran projetable
// (/animation/projection) est hors navigation : page plein écran.

const BO_TABS: ReadonlyArray<{
  key: "session" | "joueurs" | "affaires" | "editeur";
  label: string;
  href: string;
}> = [
  { key: "session", label: "Session", href: "/animation" },
  { key: "joueurs", label: "Joueurs", href: "/animation/joueurs" },
  { key: "affaires", label: "Affaires", href: "/animation/affaires" },
  { key: "editeur", label: "Éditeur", href: "/animation/affaires/editeur" },
];

export default function BoTabs({
  active,
}: {
  active: "session" | "joueurs" | "affaires" | "editeur";
}) {
  return (
    <nav className="anim-tabs">
      {BO_TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={tab.key === active ? "cur" : ""}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
