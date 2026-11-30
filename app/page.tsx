import { redirect } from "next/navigation";

import LogoutButton from "@/components/LogoutButton";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

const ROLE_LABELS: Record<string, string> = {
  PLAYER: "Joueur",
  ANIMATOR: "Animateur",
  ADMIN: "Administrateur",
};

const DEAL_TYPE_LABELS: Record<string, string> = {
  CREDIT_BAIL: "Crédit-bail location/cession",
  CAPITAL: "Prise de capital",
  PRET_PARTICIPATIF: "Prêt participatif",
};

const DEAL_STATUS_LABELS: Record<string, string> = {
  OPEN: "Ouverte",
  PROGRAMMED: "Programmée",
  CLOSED: "Close",
  SCENARIO_RUNNING: "Scénario en cours",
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

  const deals = await prisma.deal.findMany({
    where: { sessionId: session.user.sessionId },
    orderBy: [{ credibilityNote: "desc" }, { name: "asc" }],
    include: { _count: { select: { positions: true } } },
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
          <li>Passation d&apos;ordre : brique S4</li>
        </ul>
        <p className="disclaimer">
          Simulation pédagogique : aucune donnée bancaire en mode simulation.
        </p>
      </section>
      <section className="status">
        <h2>Catalogue (aperçu brique S3)</h2>
        {deals.length === 0 ? (
          <p className="muted">Aucune affaire dans le catalogue.</p>
        ) : (
          <ul className="deal-list">
            {deals.map((deal) => (
              <li key={deal.id}>
                <strong>{deal.name}</strong>
                {deal.isCoupDeCoeur ? (
                  <span className="badge badge-gold">Coup de cœur</span>
                ) : null}
                <br />
                {DEAL_TYPE_LABELS[deal.type] ?? deal.type} · note{" "}
                {deal.credibilityNote}/20 · risque {deal.riskProfile} ·{" "}
                {DEAL_STATUS_LABELS[deal.status] ?? deal.status} ·{" "}
                {deal._count.positions}/10 souscriptions
              </li>
            ))}
          </ul>
        )}
      </section>
      <p>
        <LogoutButton />
      </p>
    </main>
  );
}
