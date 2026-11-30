import type { Prisma } from "@prisma/client";

import { euros, percent } from "@/lib/format";

// Carte affaire du catalogue (maquette FO-1) : note de credibilite,
// titre et badges, descriptif, jauge de souscription, TRI et risque,
// bouton de prise de position (inerte en S4, actif en S6).

type DealWithCount = Prisma.DealGetPayload<{
  include: { _count: { select: { positions: true } } };
}>;

const TYPE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  CREDIT_BAIL: { label: "Crédit-bail", badgeClass: "b-cb" },
  CAPITAL: { label: "Capital", badgeClass: "b-cap" },
  PRET_PARTICIPATIF: { label: "Prêt participatif", badgeClass: "b-cap" },
};

export default function DealCard({ deal }: { deal: DealWithCount }) {
  const type = TYPE_LABELS[deal.type] ?? {
    label: deal.type,
    badgeClass: "b-cap",
  };

  // Nombre de parts offertes : montant souscrit / part par souscripteur.
  const maxSubscribers = Math.max(
    1,
    Math.round(deal.targetAmountCents / deal.partPerSubscriberCents)
  );
  const subscribers = deal._count.positions;
  const ratio = Math.min(100, Math.round((subscribers / maxSubscribers) * 100));
  const full = subscribers >= maxSubscribers;

  const closed = deal.status === "CLOSED" || deal.status === "SCENARIO_RUNNING";

  return (
    <article className={closed ? "deal closed" : "deal"}>
      <div className="note">{deal.credibilityNote}</div>
      <div>
        <div className="t">
          {deal.name}
          <span className={`badge ${type.badgeClass}`}>{type.label}</span>
          {deal.isCoupDeCoeur ? (
            <span className="badge b-coup">★ Coup de cœur</span>
          ) : null}
        </div>
        <div className="s">
          {deal.beneficiary}. {deal.activityDescription}{" "}
          {deal.assetDescription}
        </div>
        <div className="meta">
          Part par souscripteur : {euros(deal.partPerSubscriberCents)} ·
          durée {deal.durationMonths} mois
        </div>
      </div>
      <div className="deal-jauge">
        <div className="jw">
          Souscription : <b>{subscribers}/{maxSubscribers}</b>
          {ratio > 0 ? ` (${ratio} %)` : ""}
        </div>
        <div className={full ? "jauge full" : "jauge"}>
          <i style={{ width: `${ratio}%` }} />
        </div>
        <div className="meta" style={{ marginTop: "5px" }}>
          TRI visé {percent(deal.expectedTriPercent)} · risque{" "}
          {deal.riskProfile}
        </div>
      </div>
      <div className="deal-actions" style={{ textAlign: "right" }}>
        {deal.status === "OPEN" ? (
          <button
            type="button"
            className="pbtn"
            disabled
            title="Passation d'ordre : brique S6"
          >
            Prendre position
          </button>
        ) : deal.status === "CLOSED" ? (
          <span className="deal-closed-label">Affaire close</span>
        ) : deal.status === "SCENARIO_RUNNING" ? (
          <span className="deal-closed-label">Scénario en cours</span>
        ) : (
          <span className="deal-closed-label">
            Programmée · étape T{deal.appearAtStep}
          </span>
        )}
      </div>
    </article>
  );
}
