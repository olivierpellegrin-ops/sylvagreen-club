"use client";

import { useMemo, useState } from "react";

import {
  buildStandardSchedule,
  standardPartCents,
  type StandardDealType,
} from "@/lib/engine/schedule";
import { timelineSegments } from "@/lib/engine/projection";
import { euros } from "@/lib/format";

// Formulaire de l'éditeur d'affaires (maquette BO-10) : carte
// d'identité, calibrage, script d'événements et échéancier rendu en
// mini-Gantt. Le calibrage et le Gantt se recalculent en direct à
// la saisie ; la soumission crée l'affaire complète (carte
// d'identité, calibrage, échéancier standard, script d'événements)
// dans la session de l'animateur.

const SEGMENT_LABELS: Record<string, string> = {
  ACOMPTE: "Acomptes",
  AVANCEMENT: "Avancement",
  LOYER: "Loyers pleins",
  VR: "Option de cession",
  SORTIE: "Sortie",
  DIVIDENDE: "Dividendes",
};

const TYPE_OPTIONS: ReadonlyArray<{
  value: StandardDealType;
  label: string;
}> = [
  { value: "CREDIT_BAIL", label: "Crédit-bail location/cession" },
  { value: "CAPITAL", label: "Prise de capital" },
  { value: "PRET_PARTICIPATIF", label: "Prêt participatif" },
];

const EVENT_TYPES = ["RETARD", "DEFAUT", "SINISTRE", "SUCCES", "SORTIE"] as const;
const TRANSFORMS = ["DELAY", "SUSPEND", "REDUCE", "INCREASE", "CLOSE"] as const;

const TRANSFORM_LABELS: Record<string, string> = {
  DELAY: "décaler (mois)",
  SUSPEND: "suspendre (mois)",
  REDUCE: "réduire (%)",
  INCREASE: "augmenter (%)",
  CLOSE: "clôturer",
};

interface EventDraft {
  anchor: string;
  type: string;
  label: string;
  transform: string;
  param: string;
}

function emptyEvent(anchor: string): EventDraft {
  return { anchor, type: "", label: "", transform: "DELAY", param: "" };
}

export default function EditorForm({
  action,
}: {
  action: (formData: FormData) => Promise<void>;
}) {
  // Brouillon de démonstration prérempli (maquette BO-10) :
  // l'animateur repart d'une carte crédible et ajuste tout.
  const [type, setType] = useState<StandardDealType>("CREDIT_BAIL");
  const [amountEuros, setAmountEuros] = useState(465000);
  const [durationMonths, setDurationMonths] = useState(60);
  const [triPercent, setTriPercent] = useState(11.8);
  const [events, setEvents] = useState<EventDraft[]>([
    {
      anchor: "14",
      type: "RETARD",
      label: "Retard de pièces détachées (aléa bénin)",
      transform: "DELAY",
      param: "2",
    },
    {
      anchor: "38",
      type: "SINISTRE",
      label: "Incident de séchage (perte ponctuelle)",
      transform: "REDUCE",
      param: "20",
    },
    emptyEvent("52"),
  ]);

  // Calibrage moteur (convention S5) : en crédit-bail, le montant
  // souscrit est l'acompte du montage (10 % de l'équipement) ; en
  // capital ou participatif, la levée ou le prêt saisi.
  const targetCents = Math.round(
    type === "CREDIT_BAIL" ? amountEuros * 10 : amountEuros * 100
  );
  const partCents = standardPartCents(targetCents);
  const miseCents = type === "CREDIT_BAIL" ? partCents * 2 : partCents;

  const schedule = useMemo(
    () =>
      buildStandardSchedule({
        type,
        targetAmountCents: targetCents,
        expectedTriPercent: triPercent,
        durationMonths,
      }),
    [type, targetCents, triPercent, durationMonths]
  );
  const segments = useMemo(
    () => timelineSegments(schedule, []),
    [schedule]
  );
  const loyerCents =
    schedule.find((entry) => entry.phase === "LOYER")?.amountCents ?? 0;
  const loyerPartCents =
    loyerCents > 0 && targetCents > 0
      ? Math.round((loyerCents * partCents) / targetCents)
      : 0;
  const vrCents = schedule.find((entry) => entry.phase === "VR")?.amountCents ?? 0;
  const sortieCents =
    schedule.find((entry) => entry.phase === "SORTIE")?.amountCents ?? 0;

  const amountLabel =
    type === "CREDIT_BAIL"
      ? "Montant de l'équipement (€ HT)"
      : type === "CAPITAL"
        ? "Montant de la levée (€)"
        : "Montant du prêt (€)";

  function updateEvent(index: number, patch: Partial<EventDraft>) {
    setEvents((current) =>
      current.map((event, i) => (i === index ? { ...event, ...patch } : event))
    );
  }

  return (
    <form action={action} className="ed-form">
      <div className="ed-grid">
        <section className="card">
          <h2 className="card-t">Carte d&apos;identité</h2>
          <label className="field">
            Nom de l&apos;affaire
            <input
              name="name"
              required
              minLength={3}
              defaultValue="Séchoir haute température — Scierie VOGEL"
            />
          </label>
          <label className="field">
            Bénéficiaire
            <input
              name="beneficiary"
              required
              minLength={3}
              defaultValue="Scierie VOGEL (scierie, Vosges)"
            />
          </label>
          <label className="field">
            Type de produit
            <select
              name="type"
              value={type}
              onChange={(event) => setType(event.target.value as StandardDealType)}
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Descriptif de l&apos;activité
            <textarea
              name="activityDescription"
              rows={3}
              defaultValue="Scierie vosgienne, 12 salariés, CA 3,2 M€."
            />
          </label>
          <label className="field">
            Descriptif de l&apos;équipement
            <textarea
              name="assetDescription"
              rows={3}
              defaultValue="Séchoir 60 t/an, livraison 8 mois."
            />
          </label>
          <div className="ed-row">
            <label className="field">
              Note de crédibilité /20
              <input
                name="credibilityNote"
                type="number"
                min={0}
                max={20}
                step={1}
                required
                defaultValue={16}
              />
            </label>
            <label className="field">
              Risque
              <select name="riskProfile" defaultValue="A">
                <option value="A">A</option>
                <option value="B">B</option>
                <option value="C">C</option>
              </select>
            </label>
            <label className="field field-checkbox">
              Coup de cœur
              <input type="checkbox" name="isCoupDeCoeur" />
            </label>
          </div>
        </section>

        <section className="card">
          <h2 className="card-t">Calibrage</h2>
          <label className="field">
            {amountLabel}
            <input
              name="amountEuros"
              type="number"
              min={1}
              step={100}
              required
              value={amountEuros}
              onChange={(event) => setAmountEuros(Number(event.target.value) || 0)}
            />
          </label>
          <div className="ed-row">
            <label className="field">
              Durée (mois)
              <input
                name="durationMonths"
                type="number"
                min={12}
                max={360}
                step={1}
                required
                value={durationMonths}
                onChange={(event) =>
                  setDurationMonths(Number(event.target.value) || 0)
                }
              />
            </label>
            <label className="field">
              TRI visé (%)
              <input
                name="expectedTriPercent"
                type="number"
                min={0}
                max={60}
                step={0.1}
                required
                value={triPercent}
                onChange={(event) => setTriPercent(Number(event.target.value) || 0)}
              />
            </label>
          </div>
          <label className="field">
            Apparition au catalogue
            <select name="appearAtStep" defaultValue="1">
              <option value="0">É1 — départ de session</option>
              <option value="1">É2 (entrante)</option>
              <option value="2">É3 (programmée)</option>
              <option value="3">É4 (programmée)</option>
              <option value="4">É5 (programmée)</option>
            </select>
          </label>
          <dl className="ed-kv">
            <dt>Montant souscrit (acompte du montage / levée)</dt>
            <dd>{euros(targetCents)}</dd>
            <dt>Part par souscripteur</dt>
            <dd>
              {euros(partCents)}
              {type === "CREDIT_BAIL" ? " (10 % de l'acompte)" : ""}
            </dd>
            <dt>Mise engagée par joueur</dt>
            <dd>
              {euros(miseCents)}
              {type === "CREDIT_BAIL" ? " (le double de la part)" : ""}
            </dd>
            <dt>Clôture</dt>
            <dd>10 souscripteurs = close</dd>
            {type === "CREDIT_BAIL" && loyerCents > 0 && (
              <>
                <dt>Loyer plein estimé</dt>
                <dd>
                  {euros(loyerCents)} /mois (base part 10 % :{" "}
                  {euros(loyerPartCents)})
                </dd>
                <dt>Option de cession (VR)</dt>
                <dd>{euros(vrCents)}</dd>
              </>
            )}
            {type !== "CREDIT_BAIL" && sortieCents > 0 && (
              <>
                <dt>Sortie estimée à l&apos;échéance</dt>
                <dd>{euros(sortieCents)}</dd>
              </>
            )}
          </dl>
        </section>
      </div>

      <section className="card">
        <h2 className="card-t">Script d&apos;événements</h2>
        <p className="muted small" style={{ margin: "0 0 10px" }}>
          Chaque événement est une transformation de l&apos;échéancier
          (décaler / suspendre / réduire / augmenter / clôturer), jamais
          un chiffre brut. Une ligne sans type ni libellé est ignorée.
        </p>
        {events.map((event, index) => (
          <div className="ed-ev" key={index}>
            <span className="ed-ev-n">E{index + 1}</span>
            <label className="field">
              Mois (M+)
              <input
                name={`ev${index + 1}Anchor`}
                type="number"
                min={0}
                max={360}
                value={event.anchor}
                onChange={(e) => updateEvent(index, { anchor: e.target.value })}
              />
            </label>
            <label className="field">
              Type
              <select
                name={`ev${index + 1}Type`}
                value={event.type}
                onChange={(e) => updateEvent(index, { type: e.target.value })}
              >
                <option value="">(aucun)</option>
                {EVENT_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Transformation
              <select
                name={`ev${index + 1}Transform`}
                value={event.transform}
                onChange={(e) => updateEvent(index, { transform: e.target.value })}
              >
                {TRANSFORMS.map((value) => (
                  <option key={value} value={value}>
                    {TRANSFORM_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Paramètre
              <input
                name={`ev${index + 1}Param`}
                type="number"
                min={0}
                max={120}
                step={1}
                value={event.param}
                onChange={(e) => updateEvent(index, { param: e.target.value })}
              />
            </label>
            <label className="field ed-ev-label">
              Libellé révélé aux joueurs
              <input
                name={`ev${index + 1}Label`}
                value={event.label}
                onChange={(e) => updateEvent(index, { label: e.target.value })}
                placeholder="Ex. Le fournisseur annonce un retard de livraison."
              />
            </label>
          </div>
        ))}
        <p className="muted small" style={{ margin: "10px 0 0" }}>
          Le dosage global de la session reste à la main de
          l&apos;animateur : plutôt favorable avec pertes ponctuelles.
        </p>
      </section>

      <section className="card">
        <h2 className="card-t">
          Échéancier (mini-Gantt) — {durationMonths} mois
        </h2>
        {segments.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Calibrage incomplet : saisissez un montant et une durée
            pour générer l&apos;échéancier standard.
          </p>
        ) : (
          <div className="ed-gantt">
            <div className="tl-bar">
              {segments.map((segment) => (
                <div
                  key={segment.phase}
                  className={`seg ph-${segment.phase}`}
                  style={{ width: `${segment.sharePercent}%` }}
                  title={`${SEGMENT_LABELS[segment.phase]} · mois ${segment.startMonth} à ${segment.endMonth - 1}`}
                >
                  {SEGMENT_LABELS[segment.phase]}
                  {segment.phase === "LOYER" ? ` (${segment.entryCount})` : ""}
                </div>
              ))}
            </div>
            <div className="ed-gantt-scale">
              <span>M0</span>
              <span>M{Math.round(durationMonths / 2)}</span>
              <span>M{durationMonths}</span>
            </div>
            <p className="muted small" style={{ margin: "8px 0 0" }}>
              {type === "CREDIT_BAIL"
                ? "Acomptes 30/20/20/20/10 · loyers d'avancement sur encours débloqué · loyers pleins · option de cession à l'échéance."
                : "Souscription au mois 0 · sortie à l'échéance."}{" "}
              L&apos;échéancier complet reste ajustable ensuite, affaire
              par affaire.
            </p>
          </div>
        )}
      </section>

      <div className="ed-submit">
        <button type="submit" className="btn btn-primary">
          Créer l&apos;affaire dans la session
        </button>
      </div>
    </form>
  );
}
