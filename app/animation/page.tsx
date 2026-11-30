import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildClubSignals } from "@/lib/animation";

import Chrono from "@/components/player/Chrono";
import BoTabs from "@/components/animation/BoTabs";
import SignalsGrid from "@/components/animation/SignalsGrid";

import {
  forceEndOfStepAction,
  resetSimulationAction,
  revealEventAction,
  startChronoAction,
  stopChronoAction,
  validateCurrentStepAction,
} from "./actions";

// Vue « Session » du backoffice animateur (maquette BO-8, spec §4.3).
// La barrière d'étape reste à deux niveaux : (1) attente des
// confirmations du club, (2) validation par l'animateur seul, qui
// fige les éditions et lance le calcul global. Pendant la pause, la
// matrice des confirmations et la barre de signaux montrent en
// direct où en est chaque joueur (horodatages de confirmation et de
// reconfirmation) ; le forçage de fin d'étape considère les absents
// comme « je passe ». L'écran projetable (/animation/projection)
// porte la barre de signaux au grand écran du groupe. La vue Joueurs
// (BO-11) est en ligne ; les vues Affaires, classement projetable,
// éditeur d'affaires et calendrier 10 ans arrivent avec les briques
// S9 suivantes.

const STEP_LABELS = ["T0", "T1", "T2", "T3", "T4"];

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
      memberships: {
        include: {
          user: true,
          playerSteps: true,
          positions: { include: { deal: true } },
        },
      },
      deals: { include: { events: true, positions: true } },
    },
  });
  if (!clubSession) {
    redirect("/login");
  }

  const duration = clubSession.stepDurationMonths;
  const openSteps = clubSession.sessionSteps
    .filter((step) => step.status === "OPEN")
    .sort((a, b) => a.step - b.step);
  const currentStep = openSteps[0] ?? null;
  const lastStep = Math.max(...clubSession.sessionSteps.map((s) => s.step));

  // Signaux du club au jalon courant (matrice + barre projetable).
  const { signals, confirmedCount, pendingCount } = buildClubSignals(
    clubSession.memberships,
    currentStep?.step ?? null
  );

  // Dates simulées de la fenêtre du jalon courant : l'horloge de la
  // session part de sa création (même règle que le front-office).
  const sessionStart = clubSession.createdAt;
  const simDate = (month: number): string =>
    new Intl.DateTimeFormat("fr-FR", {
      month: "short",
      year: "numeric",
    }).format(
      new Date(sessionStart.getFullYear(), sessionStart.getMonth() + month, 1)
    );

  const deadline = clubSession.stepEndsAt;
  const chronoActive = deadline !== null && deadline.getTime() > Date.now();

  const pendingEvents = clubSession.deals.flatMap((deal) =>
    deal.events
      .filter((event) => !event.isRevealed)
      .map((event) => ({ dealName: deal.name, event }))
  );

  return (
    <main className="anim-page">
      <header className="anim-head">
        <h1>Animation — {clubSession.name}</h1>
        <p className="muted">
          Vue « Session » : pilotage de la barrière d&apos;étape du club.
        </p>
      </header>
      <BoTabs active="session" />

      <div className="anim-state">
        <div className="stat">
          <div className="l">Jalon courant</div>
          <div className="v">
            {currentStep
              ? `${STEP_LABELS[currentStep.step] ?? `T${currentStep.step}`} · étape ${currentStep.step + 1}/5`
              : "partie terminée"}
          </div>
        </div>
        <div className="stat">
          <div className="l">Date simulée</div>
          <div className="v">
            {currentStep
              ? currentStep.step >= lastStep
                ? `${simDate(currentStep.step * duration)} → 10 ans`
                : `${simDate(currentStep.step * duration)} → ${simDate((currentStep.step + 1) * duration)}`
              : "—"}
          </div>
        </div>
        <div className="stat">
          <div className="l">Pas de temps</div>
          <div className="v">{duration} mois</div>
        </div>
        <div className="stat">
          <div className="l">Confirmations</div>
          <div className="v">
            {confirmedCount}/{signals.length}
          </div>
          {pendingCount > 0 && currentStep ? (
            <div className="d">{pendingCount} en attente</div>
          ) : null}
        </div>
        {chronoActive && deadline ? (
          <div className="stat stat-chrono">
            <Chrono deadline={deadline.toISOString()} />
          </div>
        ) : null}
      </div>

      {currentStep ? (
        <section className="card">
          <h2 className="card-t">Barrière d&apos;étape</h2>
          <div className="encadre" style={{ margin: "0 0 12px" }}>
            <b>Tous confirmés n&apos;est pas l&apos;étape lancée.</b> Une fois
            la barrière {signals.length}/{signals.length} atteinte, le bouton
            de validation s&apos;active : discutez d&apos;abord avec le club
            (« tout le monde a-t-il compris le montage ? »). Les joueurs
            éditent leurs positions et reconfirment si besoin ; la barre de
            signaux repasse à l&apos;orange à chaque édition. <b>La
            validation de l&apos;animateur fige les éditions et lance le
            calcul global.</b>
          </div>
          <div className="anim-actions">
            <form action={validateCurrentStepAction}>
              <button className="btn btn-primary" type="submit">
                Valider les choix du club → calcul de{" "}
                {STEP_LABELS[currentStep.step] ?? `T${currentStep.step}`}
              </button>
            </form>
            {pendingCount > 0 ? (
              <form action={forceEndOfStepAction}>
                <button className="btn btn-secondary" type="submit">
                  Forcer la fin d&apos;étape : absents → « je passe »
                </button>
              </form>
            ) : null}
          </div>
          <p className="muted small" style={{ margin: "10px 0 0" }}>
            Le calcul rejoue le journal depuis l&apos;origine avec les
            positions et événements révélés actuels (recalcul
            déterministe). La validation du dernier jalon porte la
            résolution automatique jusqu&apos;à 10 ans. Le forçage ne
            touche ni les paniers déjà confirmés ni les positions
            déjà prises : seuls les joueurs sans statut ou en saisie
            passent à « je passe ».
          </p>
        </section>
      ) : (
        <section className="card">
          <h2 className="card-t">Barrière d&apos;étape</h2>
          <p className="muted" style={{ margin: 0 }}>
            Toutes les étapes sont validées : la résolution est terminée
            (historiques définitifs, positions soldées). Réinitialisez la
            simulation pour rejouer une séance.
          </p>
        </section>
      )}

      <section className="card">
        <h2 className="card-t">
          Confirmations de l&apos;étape en cours ({signals.length} joueurs)
        </h2>
        {signals.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Aucun joueur inscrit pour l&apos;instant : les inscriptions
            arrivent avec le code d&apos;invitation de la session.
          </p>
        ) : (
          <div className="journal-wrap">
            <table className="fin-table">
              <thead>
                <tr>
                  <th>Joueur</th>
                  <th>Statut</th>
                  <th>Ordres</th>
                  <th>Confirmé à</th>
                </tr>
              </thead>
              <tbody>
                {signals.map((signal) => (
                  <tr key={signal.membershipId}>
                    <td>{signal.fullName}</td>
                    <td>
                      <span className={`sig-chip ${signal.signalClass}`}>
                        {signal.statusLabel}
                      </span>
                      {signal.detail && signal.signalClass === "sig-edit" ? (
                        <span className="muted small"> {signal.detail}</span>
                      ) : null}
                    </td>
                    <td>{signal.ordersLabel}</td>
                    <td className="j-date" style={{ width: "auto" }}>
                      {signal.confirmedAt
                        ? new Intl.DateTimeFormat("fr-FR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          }).format(signal.confirmedAt)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small" style={{ margin: "10px 0 0" }}>
          Les relances individuelles par email partiront avec la brique T1
          (envois email). Le tableau se met à jour à chaque chargement de
          la page.
        </p>
      </section>

      <section className="card">
        <h2 className="card-t">Barre de signaux du club</h2>
        <SignalsGrid signals={signals} />
        <p className="muted small" style={{ margin: "10px 0 0" }}>
          <span className="sig-chip sig-ok">confirmé</span>{" "}
          <span className="sig-chip sig-edit">réédite / en saisie</span>{" "}
          <span className="sig-chip sig-off">je passe</span>{" "}
          <span className="sig-chip sig-absent">absent</span>
        </p>
        <p style={{ margin: "10px 0 0" }}>
          <a href="/animation/projection" target="_blank" rel="noreferrer">
            Ouvrir l&apos;écran projetable (grand écran du groupe) ↗
          </a>
        </p>
      </section>

      <section className="card">
        <h2 className="card-t">Chrono de pause</h2>
        {chronoActive && deadline ? (
          <>
            <p>
              Chrono actif, fin à{" "}
              <b>{deadline.toLocaleTimeString("fr-FR")}</b> (compte à rebours
              visible par les joueurs).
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
          prochaine validation d&apos;étape (recalcul du journal) : le
          moteur propose, l&apos;animateur dispose.
        </p>
      </section>

      <section className="card">
        <h2 className="card-t">Réinitialisation de la simulation</h2>
        <p>
          Remet la partie à zéro pour rejouer une session de démonstration :
          jalons <b>T0 → T4 réouverts</b>, trésoreries des joueurs{" "}
          <b>remises à l&apos;enveloppe de départ</b>, <b>positions et
          paniers effacés</b>, journal de trésorerie vidé, affaires closes
          par remplissage <b>rouvertes</b> et événements scénarisés{" "}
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
