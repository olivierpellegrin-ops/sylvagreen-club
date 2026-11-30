import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

import {
  resetSimulationAction,
  revealEventAction,
  startChronoAction,
  stopChronoAction,
  validateCurrentStepAction,
} from "./actions";

// Mini-cockpit animateur (brique S5) : déclencheur de la barrière
// niveau 2 (validation de l'étape -> calcul global), révélation des
// événements scénarisés et pilotage du chrono de pause. Le backoffice
// complet (matrice de confirmations, barre de signaux, classement,
// éditeur d'affaires, calendrier 10 ans) arrive avec les briques S9+.

export default async function AnimationPage() {
  const session = await auth();
  if (!session?.user?.sessionId) {
    redirect("/login");
  }
  const role = session.user.role;
  if (role !== "ANIMATOR" && role !== "ADMIN") {
    redirect("/");
  }

  const clubSession = await prisma.clubSession.findUnique({
    where: { id: session.user.sessionId },
    include: {
      sessionSteps: true,
      memberships: { include: { playerSteps: true } },
      deals: { include: { events: true, positions: true } },
    },
  });
  if (!clubSession) {
    redirect("/login");
  }

  const openSteps = clubSession.sessionSteps
    .filter((step) => step.status === "OPEN")
    .sort((a, b) => a.step - b.step);
  const currentStep = openSteps[0] ?? null;

  // Barrière niveau 1 : confirmations et passages déclarés.
  const confirmedCount = currentStep
    ? clubSession.memberships.filter((membership) =>
        membership.playerSteps.some(
          (playerStep) =>
            playerStep.step === currentStep.step &&
            (playerStep.status === "CONFIRMED" || playerStep.status === "PASSED")
        )
      ).length
    : 0;

  const positionCount = clubSession.deals.reduce(
    (total, deal) => total + deal.positions.length,
    0
  );

  const pendingEvents = clubSession.deals.flatMap((deal) =>
    deal.events
      .filter((event) => !event.isRevealed)
      .map((event) => ({ dealName: deal.name, event }))
  );

  const deadline = clubSession.stepEndsAt;
  const chronoActive = deadline !== null && deadline.getTime() > Date.now();

  return (
    <main className="anim-page">
      <header className="anim-head">
        <h1>Animation — {clubSession.name}</h1>
        <p className="muted">
          Mini-cockpit de la brique S5. Le backoffice complet arrive avec les
          briques S9+.
        </p>
      </header>

      <section className="card">
        <h2 className="card-t">Barrière d&apos;étape</h2>
        <p>
          Jalon courant :{" "}
          <b>
            {currentStep
              ? `T${currentStep.step} (étape ${currentStep.step + 1}/5)`
              : "aucun — partie terminée"}
          </b>
          {" · "}confirmations :{" "}
          <b>
            {confirmedCount}/{clubSession.memberships.length}
          </b>{" "}
          (barrière niveau 1){" · "}positions prises :{" "}
          <b>{positionCount}</b>
        </p>
        {currentStep ? (
          <form action={validateCurrentStepAction}>
            <button className="btn btn-primary" type="submit">
              Valider les choix du club → calcul de T{currentStep.step}
            </button>
          </form>
        ) : (
          <p className="muted">
            Toutes les étapes sont validées : la résolution est terminée
            (historiques définitifs, positions soldées).
          </p>
        )}
        <p className="muted small">
          Le calcul rejoue le journal depuis l&apos;origine avec les positions
          et événements révélés actuels (recalcul déterministe). La validation
          du dernier jalon porte la résolution automatique jusqu&apos;à 10 ans.
        </p>
      </section>

      <section className="card">
        <h2 className="card-t">Chrono de pause</h2>
        {chronoActive && deadline ? (
          <>
            <p>
              Chrono actif, fin à <b>{deadline.toLocaleTimeString("fr-FR")}</b>{" "}
              (compte à rebours visible par les joueurs).
            </p>
            <form action={stopChronoAction}>
              <button className="btn btn-secondary" type="submit">
                Arrêter le chrono
              </button>
            </form>
          </>
        ) : (
          <form action={startChronoAction}>
            <button className="btn btn-primary" type="submit">
              Lancer une pause de 10 minutes
            </button>
          </form>
        )}
      </section>

      <section className="card">
        <h2 className="card-t">
          Événements scénarisés ({pendingEvents.length} non révélé
          {pendingEvents.length > 1 ? "s" : ""})
        </h2>
        {pendingEvents.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Tous les événements de la session sont révélés.
          </p>
        ) : (
          <ul className="anim-events">
            {pendingEvents.map(({ dealName, event }) => (
              <li key={event.id}>
                <div>
                  <b>{dealName}</b> — {event.label}
                  <br />
                  <span className="muted small">
                    ancre mois {event.anchorMonth} · {event.transformation}
                    {event.transformationParam
                      ? ` ${event.transformationParam}`
                      : ""}{" "}
                    · type {event.type}
                  </span>
                </div>
                <form action={revealEventAction.bind(null, event.id)}>
                  <button className="btn btn-secondary" type="submit">
                    Révéler
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">
          Révéler appliquera la transformation à l&apos;échéancier à la
          prochaine validation d&apos;étape (recalcul du journal) : le moteur
          propose, l&apos;animateur dispose.
        </p>
      </section>

      <section className="card">
        <h2 className="card-t">Réinitialisation de la simulation</h2>
        <p>
          Remet la partie à zéro pour rejouer une session de démonstration :
          jalons <b>T0 → T4 réouverts</b>, trésoreries des joueurs{" "}
          <b>remises à l&apos;enveloppe de départ</b>, <b>positions et paniers
          effacés</b>, journal de trésorerie vidé, affaires closes par
          remplissage <b>rouvertes</b> et événements scénarisés{" "}
          <b>re-masqués</b> (le chrono est arrêté). Les échéanciers et les
          affaires du seed ne sont pas modifiés.
        </p>
        <form action={resetSimulationAction}>
          <button className="btn btn-danger" type="submit">
            Réinitialiser la simulation (retour à T0)
          </button>
        </form>
        <p className="muted small">
          Utile après une résolution complète (partie terminée) pour tester
          de nouveau les prises de position et les calculs d&apos;étapes.
          Action immédiate, sans confirmation.
        </p>
      </section>
    </main>
  );
}
