import Link from "next/link";

import { prisma } from "@/lib/db";
import { euros, percent } from "@/lib/format";
import { positionFlows } from "@/lib/engine/flows";
import { applyEvents } from "@/lib/engine/transform";
import { timelineSegments } from "@/lib/engine/projection";
import { staircaseValues } from "@/lib/engine/staircase";
import type { EngineFlow } from "@/lib/engine/types";
import { stepStatusOf } from "@/lib/orders";
import { currentStepOf, playerStepOf, requirePlayer } from "@/lib/player";
import {
  HORIZON_MONTHS,
  INITIAL_CASH_CENTS,
  toEngineDeal,
  toEngineEntry,
  toEngineEvent,
} from "@/lib/simulation";

import PlayerShell from "@/components/player/PlayerShell";
import StepBand from "@/components/player/StepBand";

// Écran FO-4 (maquette) : portefeuille et gains du joueur. Brique S7
// (spec §4.1) : positions en blocs compacts (grille x3, défilement
// vertical au-delà de la 2ᵉ ligne, chaque bloc ouvre la fiche
// affaire), courbe de valeur en escalier (une marche par pas de
// simulation, marqueurs de souscription, points grisés pour les
// jalons projetés) et journal de trésorerie. Les gains retombent
// directement en trésorerie (spec §3.3). Brique S7c (règle actée
// avec Olivier) : la valeur affichée est la trésorerie + le capital
// engagé, soit l'enveloppe + les gains encaissés à ce jour — la
// courbe croît à chaque loyer versé et montre le réinvestissement ;
// les gains potentiels restent affichés à part (valorisation du
// classement, spec §4.3). Le journal agrégé par étape, affaire et
// phase se déroule dans son bloc (écritures mensuelles regroupées).

const TYPE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  CREDIT_BAIL: { label: "Crédit-bail", badgeClass: "b-cb" },
  CAPITAL: { label: "Capital", badgeClass: "b-cap" },
  PRET_PARTICIPATIF: { label: "Prêt participatif", badgeClass: "b-cap" },
};

// Bloc compact d'une position (maquette FO-4) : nom, badge produit,
// mini-chrono de l'affaire, statut au présent simulé, mise et gain.
interface PositionBlock {
  dealId: string;
  dealName: string;
  typeLabel: string;
  badgeClass: string;
  isCoupDeCoeur: boolean;
  investedCents: number;
  // Avancement de l'affaire au présent simulé, en pourcentage de sa
  // durée totale (échéancier transformé par les événements révélés).
  progressPercent: number;
  statusLabel: string;
  statusClass: string;
  detail: string;
  gainClass: string;
  gainLabel: string;
}

// Groupe du journal agrégé (brique S7c) : flux d'une même étape,
// affaire et phase regroupés en une seule écriture — « Loyers
// (4 mois) » plutôt que quatre lignes mensuelles, assez compact
// pour faire défiler l'ensemble du journal, assez fin pour repérer
// une étape sans loyer versé sur une affaire.
interface JournalGroup {
  step: number;
  // Mois simulé du dernier flux du groupe (date affichée).
  monthMax: number;
  dealName: string;
  phase: string;
  count: number;
  // Somme signée des flux du groupe (acomptes négatifs).
  amountCents: number;
}

// Ordre chronologique des phases au sein d'une fenêtre d'étape.
const PHASE_ORDER: Record<string, number> = {
  ACOMPTE: 0,
  AVANCEMENT: 1,
  LOYER: 2,
  VR: 3,
  SORTIE: 4,
  DIVIDENDE: 5,
};

// Libellé d'un groupe selon sa phase et son nombre de flux.
function journalLabel(phase: string, count: number): string {
  switch (phase) {
    case "ACOMPTE":
      return count > 1 ? `Souscription (${count} acomptes)` : "Souscription";
    case "AVANCEMENT":
      return count > 1
        ? `Loyers d'avancement (${count})`
        : "Loyer d'avancement";
    case "LOYER":
      return count > 1 ? `Loyers (${count} mois)` : "Loyer";
    case "VR":
      return "Option de cession";
    case "SORTIE":
      return "Sortie de participation";
    default:
      return count > 1 ? `Dividendes (${count})` : "Dividende";
  }
}

export default async function PortefeuillePage() {
  const { user, membership } = await requirePlayer();

  const duration = membership.session.stepDurationMonths;
  const steps = [...membership.session.sessionSteps].sort(
    (a, b) => a.step - b.step
  );
  const currentStep = currentStepOf(membership);
  const stepStatus = stepStatusOf(membership.session.sessionSteps, currentStep);

  const playerStep = await playerStepOf(membership.id, currentStep);
  const panierCount =
    currentStep === null
      ? 0
      : await prisma.position.count({
          where: { membershipId: membership.id, takenAtStep: currentStep },
        });

  // Toutes les positions du joueur (ouvertes et closes), du plus
  // ancien jalon au plus récent.
  const positions = await prisma.position.findMany({
    where: { membershipId: membership.id },
    include: { deal: { include: { scheduleEntries: true, events: true } } },
    orderBy: [{ takenAtStep: "asc" }, { confirmedAt: "asc" }],
  });

  // Présent simulé : début de la fenêtre de l'étape courante (après le
  // dernier jalon, tout l'échéancier est résolu).
  const nowMonth =
    currentStep === null ? HORIZON_MONTHS : currentStep * duration;

  // Flux moteur de chaque position (échéanciers transformés par les
  // événements révélés) : ils alimentent la courbe de valeur, les KPIs,
  // les blocs et le journal agrégé. Le journal de trésorerie étant
  // réécrit depuis l'origine à chaque validation (lib/simulation.ts),
  // les flux des mois passés redonnent exactement le journal : une
  // seule source de vérité, une seule requête positions.
  const fluxParPosition = new Map<string, EngineFlow[]>();
  for (const position of positions) {
    fluxParPosition.set(
      position.id,
      positionFlows(
        toEngineDeal(position.deal),
        position.deal.scheduleEntries.map(toEngineEntry),
        position.deal.events
          .filter((event) => event.isRevealed)
          .map(toEngineEvent),
        duration,
        position.takenAtStep
      )
    );
  }

  // KPIs et journal recalculés depuis les flux moteur (brique S7c) :
  // pas de requête supplémentaire, chiffres garantis cohérents avec
  // la courbe. Gains encaissés = flux versés à ce jour ; gains
  // potentiels = encaissements restant à percevoir sur les positions
  // actives (valorisation du classement, spec §4.3).
  let gainsEncaisses = 0;
  let gainsPotentiels = 0;
  // Capital engagé : mises des positions actives, moins les acomptes
  // pas encore débités de la trésorerie (prises du jalon courant).
  let capitalEngage = 0;
  const encaisseParAffaire = new Map<string, number>();
  const journalGroups = new Map<string, JournalGroup>();

  for (const position of positions) {
    const flows = fluxParPosition.get(position.id) ?? [];
    if (position.status === "ACTIVE") {
      const nonDebite = flows.reduce(
        (total, flow) =>
          flow.month >= nowMonth && flow.direction < 0
            ? total + flow.amountCents
            : total,
        0
      );
      capitalEngage += position.investedCents - nonDebite;
    }
    for (const flow of flows) {
      if (flow.month >= nowMonth) {
        if (position.status === "ACTIVE" && flow.direction > 0) {
          gainsPotentiels += flow.amountCents;
        }
        continue;
      }
      if (flow.direction > 0) {
        gainsEncaisses += flow.amountCents;
        encaisseParAffaire.set(
          position.dealId,
          (encaisseParAffaire.get(position.dealId) ?? 0) + flow.amountCents
        );
      }
      const step = Math.floor(flow.month / duration);
      const key = `${step}|${position.dealId}|${flow.phase}`;
      const group = journalGroups.get(key) ?? {
        step,
        monthMax: flow.month,
        dealName: position.deal.name,
        phase: flow.phase,
        count: 0,
        amountCents: 0,
      };
      group.count += 1;
      group.amountCents += flow.direction * flow.amountCents;
      if (flow.month > group.monthMax) {
        group.monthMax = flow.month;
      }
      journalGroups.set(key, group);
    }
  }

  // Journal agrégé : étapes les plus récentes d'abord, puis par
  // affaire et ordre chronologique des phases.
  const journalRows = [...journalGroups.values()]
    .sort(
      (a, b) =>
        b.step - a.step ||
        a.dealName.localeCompare(b.dealName) ||
        (PHASE_ORDER[a.phase] ?? 9) - (PHASE_ORDER[b.phase] ?? 9) ||
        a.monthMax - b.monthMax
    )
    .map((group) => ({
      key: `${group.step}|${group.dealName}|${group.phase}`,
      step: group.step,
      monthMax: group.monthMax,
      label: `${group.dealName} — ${journalLabel(group.phase, group.count)}`,
      amountCents: group.amountCents,
    }));

  // Valeur totale (règle S7c) : trésorerie + capital engagé =
  // enveloppe de départ + gains encaissés à ce jour.
  const valeurTotale = membership.cashCents + capitalEngage;
  const perf =
    ((valeurTotale - INITIAL_CASH_CENTS) / INITIAL_CASH_CENTS) * 100;

  // Blocs compacts : avancement et statut au présent simulé.
  const blocks: PositionBlock[] = positions.map((position) => {
    const deal = position.deal;
    const type = TYPE_LABELS[deal.type] ?? {
      label: deal.type,
      badgeClass: "b-cap",
    };
    const entries = deal.scheduleEntries.map(toEngineEntry);
    const revealed = deal.events
      .filter((event) => event.isRevealed)
      .map(toEngineEvent);
    const transformed = applyEvents(entries, revealed);
    const segments = timelineSegments(entries, revealed);
    const baseSegments = timelineSegments(entries, []);

    const origin = deal.appearAtStep * duration;
    const nowRelatif = nowMonth - origin;
    const dureeTotale =
      segments.length > 0
        ? Math.max(...segments.map((segment) => segment.endMonth))
        : 1;
    const progressPercent =
      nowRelatif <= 0
        ? 0
        : Math.min(100, Math.round((nowRelatif / dureeTotale) * 100));

    const encaisse = encaisseParAffaire.get(deal.id) ?? 0;
    const potentiel =
      (fluxParPosition.get(position.id) ?? []).reduce(
        (total, flow) =>
          flow.month >= nowMonth && flow.direction > 0
            ? total + flow.amountCents
            : total,
        0
      );

    // Statut au présent simulé : phase de l'affaire en cours, retard
    // détecté par comparaison échéancier de base vs transformé.
    let statusLabel = "clôturée";
    let statusClass = "st ok";
    let detail = "";
    if (position.status === "LOST") {
      statusLabel = "perdue";
      statusClass = "st ko";
    } else if (position.status === "ACTIVE") {
      const segment = segments.find(
        (candidate) =>
          nowRelatif >= candidate.startMonth && nowRelatif < candidate.endMonth
      );
      const loyersTotal = transformed.filter(
        (entry) => entry.phase === "LOYER"
      ).length;
      const loyersVerses = transformed.filter(
        (entry) => entry.phase === "LOYER" && entry.monthIndex <= nowRelatif
      ).length;
      const baseLoyers = baseSegments.find((s) => s.phase === "LOYER");
      const loyers = segments.find((s) => s.phase === "LOYER");
      const retarde =
        loyers !== undefined &&
        baseLoyers !== undefined &&
        loyers.startMonth > baseLoyers.startMonth;
      if (segment === undefined || nowRelatif < 0) {
        statusLabel = "commande";
        statusClass = "st todo";
        detail = `engagée à l'étape É${position.takenAtStep + 1}`;
      } else if (segment.phase === "ACOMPTE") {
        statusLabel = "en fabrication";
        statusClass = "st todo";
        detail = `acomptes ${segment.entryCount}/5`;
      } else if (segment.phase === "AVANCEMENT") {
        statusLabel = "en avancement";
        statusClass = "st ok";
        detail = retarde ? "livraison retardée" : "en cours";
      } else if (segment.phase === "LOYER") {
        statusLabel = "en service";
        statusClass = "st ok";
        detail = `loyers ${loyersVerses}/${loyersTotal}`;
        if (retarde) detail += " · retard";
      } else {
        statusLabel = "en sortie";
        statusClass = "st ok";
        detail = segment.phase === "VR" ? "option de cession" : "sortie";
      }
    } else {
      detail = "soldée à l'horizon";
    }

    let gainClass = "neutral";
    let gainLabel = "en cours";
    if (position.status === "LOST") {
      gainClass = "down";
      gainLabel = `−${euros(
        Math.max(0, position.investedCents - encaisse)
      )} (perdue)`;
    } else if (position.status === "CLOSED") {
      const net = encaisse - position.investedCents;
      gainClass = net >= 0 ? "up" : "down";
      gainLabel = net >= 0 ? `+${euros(net)}` : `−${euros(-net)}`;
    } else if (potentiel > 0) {
      gainClass = "up";
      gainLabel = `potentiel +${euros(potentiel)}`;
    }

    return {
      dealId: deal.id,
      dealName: deal.name,
      typeLabel: type.label,
      badgeClass: type.badgeClass,
      isCoupDeCoeur: deal.isCoupDeCoeur,
      investedCents: position.investedCents,
      progressPercent,
      statusLabel,
      statusClass,
      detail,
      gainClass,
      gainLabel,
    };
  });

  // Courbe de valeur en escalier (une marche par jalon).
  const lastValidatedStep = steps
    .filter((step) => step.status === "CLOSED")
    .reduce<number | null>((max, step) => (max === null || step.step > max ? step.step : max), null);
  const points = staircaseValues({
    initialCashCents: INITIAL_CASH_CENTS,
    stepDurationMonths: duration,
    stepCount: steps.length,
    lastValidatedStep,
    positions: positions.map((position) => ({
      takenAtStep: position.takenAtStep,
      flows: fluxParPosition.get(position.id) ?? [],
    })),
  });

  // Dates simulées : l'horloge de la session part de sa création.
  const sessionStart = membership.session.createdAt;
  const simDate = (month: number): string =>
    new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" }).format(
      new Date(sessionStart.getFullYear(), sessionStart.getMonth() + month, 1)
    );

  const subtitle =
    currentStep === null
      ? membership.session.name
      : `Étape ${currentStep + 1}/5 · ${membership.session.name}`;
  const canAnimate = user.role === "ANIMATOR" || user.role === "ADMIN";

  // Géométrie de la courbe SVG (repère 720 × 210).
  const W = 720;
  const H = 210;
  const PAD_L = 52;
  const PAD_R = 10;
  const PAD_T = 14;
  const PAD_B = 36;
  const colW = (W - PAD_L - PAD_R) / Math.max(1, points.length);
  const allValues = [INITIAL_CASH_CENTS, ...points.map((p) => p.valueCents)];
  const minV = Math.min(...allValues);
  const maxV = Math.max(...allValues);
  const range = Math.max(1, maxV - minV);
  const y = (value: number): number =>
    PAD_T + ((maxV - value) / range) * (H - PAD_T - PAD_B);
  const xStart = PAD_L + colW * 0.12;
  const xOf = (step: number): number => PAD_L + colW * (step + 1) - colW * 0.12;

  // Chemins en escalier : une marche par jalon, saut de valeur à la
  // fin de chaque fenêtre d'étape.
  let realD = `M ${xStart} ${y(INITIAL_CASH_CENTS)}`;
  let prevValue = INITIAL_CASH_CENTS;
  let lastRealX = xStart;
  let lastRealY = y(INITIAL_CASH_CENTS);
  let projD = "";
  for (const point of points) {
    const px = xOf(point.step);
    const py = y(point.valueCents);
    const segment = ` L ${px} ${y(prevValue)} L ${px} ${py}`;
    if (point.projected) {
      projD += segment;
    } else {
      realD += segment;
      lastRealX = px;
      lastRealY = py;
    }
    prevValue = point.valueCents;
  }
  if (projD !== "" && lastRealX !== xStart) {
    projD = `M ${lastRealX} ${lastRealY}` + projD;
  } else if (projD !== "") {
    projD = `M ${xStart} ${y(INITIAL_CASH_CENTS)}` + projD;
  }
  const fillD =
    realD === `M ${xStart} ${y(INITIAL_CASH_CENTS)}`
      ? ""
      : `${realD} L ${lastRealX} ${H - PAD_B} L ${xStart} ${H - PAD_B} Z`;

  return (
    <PlayerShell
      active="portefeuille"
      userName={user.name ?? ""}
      subtitle={subtitle}
      canAnimate={canAnimate}
    >
      <StepBand
        steps={membership.session.sessionSteps}
        currentStep={currentStep}
        playerStatus={
          playerStep === null
            ? currentStep === null
              ? null
              : "PENDING"
            : playerStep.status
        }
        positionsCount={panierCount}
        stepFrozen={stepStatus !== null && stepStatus !== "OPEN"}
        confirmedAt={playerStep?.confirmedAt ?? null}
      />

      {currentStep === null ? (
        <div className="encadre">
          <b>Session terminée.</b> La résolution finale a soldé toutes vos
          positions : consultez votre{" "}
          <Link href="/bilan">bilan de fin de partie</Link> (historique,
          gains affaire par affaire et classement du club).
        </div>
      ) : null}

      <div className="fond-top">
        <div className="kpis kpis-4">
          <div className="kpi">
            <div className="l">Trésorerie (réinvestissable)</div>
            <div className="v">{euros(membership.cashCents)}</div>
            <div className="d neutral">dort si non investie</div>
          </div>
          <div className="kpi">
            <div className="l">Gains encaissés</div>
            <div className="v">{euros(gainsEncaisses)}</div>
            <div className={gainsEncaisses > 0 ? "d up" : "d neutral"}>
              versés en trésorerie
            </div>
          </div>
          <div className="kpi">
            <div className="l">Gains potentiels</div>
            <div className="v">{euros(gainsPotentiels)}</div>
            <div className={gainsPotentiels > 0 ? "d up" : "d neutral"}>
              positions en cours valorisées
            </div>
          </div>
          <div className="kpi">
            <div className="l">Valeur totale</div>
            <div className="v">{euros(valeurTotale)}</div>
            <div className={perf > 0 ? "d up" : perf < 0 ? "d down" : "d neutral"}>
              {perf === 0
                ? "vs 200 k€ de départ"
                : `${perf > 0 ? "+" : "−"}${percent(Math.abs(perf))} vs 200 k€`}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h2 className="card-t">
          Mes positions — compactes ({blocks.length})
        </h2>
        {blocks.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Aucune position pour l&apos;instant. Ouvrez une fiche affaire au
            catalogue puis « Prendre position » : vos positions suivront ici,
            bloc par bloc, avec leur avancement et leurs gains.
          </p>
        ) : (
          <div className="pos-wrap">
            <div className="pos-grid">
              {blocks.map((block) => (
                <Link
                  key={block.dealId}
                  className="pos"
                  href={`/affaires/${block.dealId}`}
                >
                  <div className="t">
                    {block.dealName}
                    {block.isCoupDeCoeur ? <span className="star">★</span> : null}
                    <span className={`badge ${block.badgeClass}`}>
                      {block.typeLabel}
                    </span>
                  </div>
                  <div className="mini-j">
                    <i style={{ width: `${block.progressPercent}%` }} />
                  </div>
                  <div className="d">
                    <span className={block.statusClass}>{block.statusLabel}</span>
                    {block.detail ? <> · {block.detail}</> : null}
                  </div>
                  <div className="v">
                    {euros(block.investedCents)} ·{" "}
                    <span className={block.gainClass}>{block.gainLabel}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
        {blocks.length > 0 ? (
          <p className="muted small" style={{ margin: "10px 0 0" }}>
            Au-delà de six positions, la liste défile dans ce bloc. Chaque
            bloc ouvre la fiche affaire complète.
          </p>
        ) : null}
      </div>

      <div className="grid2">
        <div className="card">
          <h3 className="card-t">Ma valeur dans le temps (trésorerie + positions)</h3>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
            {[minV, (minV + maxV) / 2, maxV].map((value, index) => (
              <g key={index}>
                <line
                  x1={PAD_L}
                  y1={y(value)}
                  x2={W - PAD_R}
                  y2={y(value)}
                  stroke="#e2e8f0"
                />
                <text x={6} y={y(value) + 3} fontSize={9} fill="#94a3b8">
                  {Math.round(value / 100_000)} k€
                </text>
              </g>
            ))}
            {fillD !== "" ? (
              <path d={fillD} fill="#1a7a4a" opacity={0.08} />
            ) : null}
            <path d={realD} fill="none" stroke="#1a7a4a" strokeWidth={3} />
            {projD !== "" ? (
              <path
                d={projD}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={2.5}
                strokeDasharray="5,4"
              />
            ) : null}
            <circle cx={xStart} cy={y(INITIAL_CASH_CENTS)} r={4} fill="#1a7a4a" />
            {points.map((point) => (
              <g key={point.step}>
                {point.newPositions > 0 ? (
                  <circle
                    cx={xOf(point.step)}
                    cy={y(point.valueCents)}
                    r={8}
                    fill="none"
                    stroke="#d97706"
                    strokeDasharray="2,2"
                  />
                ) : null}
                <circle
                  cx={xOf(point.step)}
                  cy={y(point.valueCents)}
                  r={4}
                  fill={point.projected ? "#94a3b8" : "#1a7a4a"}
                />
                <text
                  x={xOf(point.step)}
                  y={H - PAD_B + 14}
                  fontSize={9.5}
                  fill={point.projected ? "#cbd5e1" : "#64748b"}
                  textAnchor="middle"
                >
                  É{point.step + 1}
                  {point.projected ? " (prévu)" : ""} · {simDate(point.month)}
                </text>
              </g>
            ))}
            <text
              x={xStart}
              y={H - PAD_B + 14}
              fontSize={9.5}
              fill="#64748b"
              textAnchor="middle"
            >
              Départ
            </text>
          </svg>
          <div className="courbe-note">
            Marches = étapes de simulation. La valeur = trésorerie +
            capital engagé (enveloppe de départ + gains encaissés à ce
            jour) : elle croît à chaque loyer versé, les gains
            retombant en trésorerie réinvestissable. Pointillé orange =
            nouvelle souscription. Points grisés = projections sur les
            échéanciers courants (aléas non révélés possibles).
          </div>
        </div>

        <div className="card">
          <h3 className="card-t">Journal de trésorerie</h3>
          {journalRows.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              Aucun flux pour l&apos;instant : votre journal se remplit à
              chaque validation d&apos;étape par l&apos;animateur.
            </p>
          ) : (
            <div className="journal-wrap">
              <table className="fin-table">
                <tbody>
                  {journalRows.map((row) => (
                    <tr key={row.key}>
                      <td className="j-date">
                        É{row.step + 1} · {simDate(row.monthMax)}
                      </td>
                      <td>{row.label}</td>
                      <td className="r">
                        <span className={row.amountCents >= 0 ? "up" : "down"}>
                          {row.amountCents >= 0 ? "+" : "−"}
                          {euros(Math.abs(row.amountCents))}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small" style={{ margin: "10px 0 0" }}>
            Flux regroupés par étape, affaire et phase : une écriture par
            événement (« Loyers (4 mois) », « Souscription (3
            acomptes) »), une étape sans loyer versé sur une affaire se
            voit directement. Le journal déroule l&apos;ensemble de la
            partie ; le détail mensuel et les confirmations d&apos;ordre
            arriveront dans « Mes documents » avec la brique S8.
          </p>
        </div>
      </div>
    </PlayerShell>
  );
}
