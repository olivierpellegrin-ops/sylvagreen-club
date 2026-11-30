import { redirect } from "next/navigation";

import LogoutButton from "@/components/LogoutButton";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

const ROLE_LABELS: Record<string, string> = {
  PLAYER: "Joueur",
  ANIMATOR: "Animateur",
  ADMIN: "Administrateur",
};

export default async function HomePage() {
  const session = await auth();
  if (!session?.user?.sessionId) {
    redirect("/login");
  }

  const membership = await prisma.membership.findUnique({
    where: {
      userId_sessionId: {
        userId: session.user.id,
        sessionId: session.user.sessionId,
      },
    },
    include: { session: true },
  });

  const treasurer = new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
  }).format((membership?.cashCents ?? 0) / 100);

  return (
    <main className="page">
      <header className="hero">
        <p className="hero-kicker">Mode simulation pédagogique</p>
        <h1>Bonjour {session.user.name}</h1>
        <p className="hero-sub">
          Session : {membership?.session.name ?? "session inconnue"}
        </p>
      </header>
      <section className="status">
        <h2>Votre position</h2>
        <ul>
          <li>Rôle : {ROLE_LABELS[session.user.role] ?? session.user.role}</li>
          <li>Trésorerie disponible : {treasurer}</li>
          <li>Catalogue des affaires : brique S4</li>
        </ul>
        <p className="disclaimer">
          Simulation pédagogique : aucune donnée bancaire en mode simulation.
        </p>
      </section>
      <p>
        <LogoutButton />
      </p>
    </main>
  );
}
