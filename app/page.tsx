export default function HomePage() {
  return (
    <main className="page">
      <header className="hero">
        <p className="hero-kicker">Brique S1 - socle technique</p>
        <h1>SylvaGreen Club</h1>
        <p className="hero-sub">
          Jeu de simulation d&apos;investissement pour les clubs investisseurs
          SylvaGreen Capital.
        </p>
      </header>
      <section className="status">
        <h2>État du chantier</h2>
        <ul>
          <li>Socle Next.js 15 + TypeScript strict : en place</li>
          <li>PostgreSQL via Prisma : à initialiser avec la commande db:push</li>
          <li>Authentification joueurs et animateurs : brique S2</li>
          <li>Modèles du jeu et moteur de simulation : briques S3 et suivantes</li>
        </ul>
      </section>
    </main>
  );
}
