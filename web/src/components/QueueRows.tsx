import { useState } from "react";
import { Link } from "react-router";
import type { QueueItem } from "../types";
import { clean, fmtHours, fmtInt, fmtSom, isCyrillic } from "../lib/format";
import { regionShort } from "../lib/regions";
import { ButtonLink, cx, RiskRing } from "./ui";
import { IconChevronDown, IconDoc, IconFlag } from "./Icons";
import { tr } from "../lib/i18n";
import { AgentChip, isAgentItem } from "./AgentChip";
import { PointsStack } from "./PointsPill";

/** One plain sentence: why a (possibly small) lot ranks high. The score belongs to the whole package. */
export function whyQueued(item: QueueItem): string | null {
  const codes = item.signals.map((s) => s.code);
  const n = item.batch_size && item.batch_size > 1 ? item.batch_size : 0;
  if (codes.includes("registry_link")) return tr("G‘olib va 2-o‘rindagi firma reestrda bog‘liq");
  if (codes.includes("within_package_cover"))
    return n ? tr("{n} lotli paketda 2-o‘rinda hamisha bir firma, narxni tushirmaydi", { n: fmtInt(n) }) : tr("Paketda 2-o‘rinda hamisha bir firma, narxni tushirmaydi");
  if (codes.includes("vat_anomaly")) return tr("Taklifda QQS g‘ayrioddiy kichik (1% dan kam)");
  if (codes.includes("near_simultaneous")) return n ? tr("{n} lotli paketda takliflar bir necha daqiqa farq bilan", { n: fmtInt(n) }) : tr("Takliflar bir necha daqiqa farq bilan topshirilgan");
  if (item.signals[0]) return item.signals[0].label;
  return null;
}

/** Compact row for the home tr("Bugungi navbat — top 5") panel. */
export function TopQueueRow({ item, rank }: { item: QueueItem; rank: number; last?: boolean }) {
  const score = item.score ?? item.points_total ?? null;
  const points = score ?? 0;
  const high = points >= 40;
  const medium = points >= 25 && !high;
  const label = high ? tr("Shoshilinch") : medium ? tr("Navbatda") : tr("Kuzatuvda");
  const tone = high ? "bg-risk-high-soft text-risk-high-ink" : medium ? "bg-risk-med text-risk-med-fill-ink" : "bg-risk-low-soft text-risk-low-ink";
  const customer = clean(item.customer) || tr("Buyurtmachi ko‘rsatilmagan");
  const meta = [clean(item.title), regionShort(item.region, item.region_name)].filter(Boolean).join(" · ");
  return <li><Link to={`/lot/${encodeURIComponent(item.lot_id)}`} className="grid min-h-[56px] grid-cols-[18px_minmax(0,1fr)_82px] items-center gap-2 px-1 py-2 hover:bg-surface-soft" aria-label={`${customer}, ${fmtSom(item.amount_som)}, ${score ?? ""} ${tr("ball")}`}>
    <span className="text-[12px] font-semibold tabular text-muted">{rank}</span>
    <span className="min-w-0"><span className="block truncate text-[12.5px] font-semibold text-ink" title={customer}>{customer}</span><span className="block truncate text-[11px] text-muted" title={meta}>{meta}</span></span>
    <span className="flex min-w-0 flex-col items-end gap-1"><span className="truncate text-[11px] font-semibold tabular text-ink" title={fmtSom(item.amount_som)}>{fmtSom(item.amount_som)}</span>{score != null && <span className={`max-w-full truncate rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular ${tone}`} title={`${label} · ${score} ${tr("ball")}`}>{score} · {label}</span>}</span>
  </Link></li>;
}

function CommissionBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-[3px] text-[11.5px] font-semibold leading-none text-white shadow-[0_4px_10px_-4px_rgba(31,91,240,0.6)]">
      <IconFlag size={11} /> {tr("Komissiyadan")}
    </span>
  );
}

function BatchChip({ n }: { n: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#d9e2f3] bg-white/90 px-2 py-[3px] text-[11.5px] font-semibold leading-none text-ink-2"
      title="Bir xil shartlar bilan bir vaqtda e’lon qilingan lotlar paketi"
    >
      Paket · {fmtInt(n)} lot
    </span>
  );
}

/** "investigate" | "info_request" | "dismiss" from either `decision.action` or a status string. */
export function decisionOf(q: QueueItem): "investigate" | "info_request" | "dismiss" | null {
  const a = (q.decision?.action ?? q.status ?? "").toLowerCase();
  if (a.startsWith("info_request") || a.includes("so‘ral") || a.includes("so'ral")) return "info_request";
  if (a.startsWith("investigat") || a.includes("tekshiruv")) return "investigate";
  if (a.startsWith("dismiss") || a.includes("yopil")) return "dismiss";
  return null;
}

/* ---------------- case status: Yangi → Ko‘rilmoqda → Ma’lumot so‘raldi / Tekshiruvga yuborildi / Yopildi ---------------- */
export type CaseStatus = "new" | "viewing" | "info_request" | "investigate" | "dismiss";
export const STATUS_ORDER: CaseStatus[] = ["new", "viewing", "info_request", "investigate", "dismiss"];
export const STATUS_META: Record<CaseStatus, { cls: string; label: string }> = {
  new: { cls: "bg-[#e3f6ee] text-[#11734c]", label: "Yangi" },
  viewing: { cls: "bg-[#eef3ff] text-[#1d47b8]", label: "Ko‘rilmoqda" },
  info_request: { cls: "bg-[#fff4e0] text-[#b54708]", label: "Ma’lumot so‘raldi" },
  investigate: { cls: "bg-[#e7eeff] text-primary", label: "Tekshiruvga yuborildi" },
  dismiss: { cls: "bg-[#eef1f7] text-ink-2", label: "Yopildi" },
};

/** "Ko‘rilmoqda": lots the inspector opened (this browser). Set by the lot page; a decision overrides it. */
const VIEWED_KEY = "risk:viewed-lots";
export function viewedLots(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(VIEWED_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.map(String) : []);
  } catch {
    return new Set();
  }
}
export function markViewed(ids: string[]) {
  try {
    const s = viewedLots();
    ids.forEach((id) => s.add(id));
    localStorage.setItem(VIEWED_KEY, JSON.stringify([...s].slice(-500)));
  } catch {
    /* storage off: status stays "Yangi" */
  }
}
export function statusOf(q: QueueItem, viewed: Set<string>): CaseStatus {
  const d = decisionOf(q);
  if (d) return d;
  const ids = q.batch_lot_ids?.length ? q.batch_lot_ids : [q.lot_id];
  return ids.some((id) => viewed.has(id)) ? "viewing" : "new";
}

/** ONE main reason for a row: what gives the points (api/points.py), else the strongest extra signal. */
export function mainReason(item: QueueItem): string | null {
  const r = (item as QueueItem & { points_reason?: string | null }).points_reason;
  if (r && (item.points_total ?? 0) > 0) return r;
  return whyQueued(item);
}

export function QueueRow({ item, status }: { item: QueueItem; rank?: number; status?: CaseStatus | null }) {
  const decided = decisionOf(item);
  const commission = item.score === null;
  const urgent = item.hours_to_contract !== null && item.hours_to_contract < 24;
  const batch = item.batch_size && item.batch_size > 1 ? item.batch_size : 0;
  const title = clean(item.title);
  const region = regionShort(item.region, item.region_name);
  const href = `/lot/${encodeURIComponent(item.lot_id)}`;
  const reason = commission ? null : mainReason(item);
  const st = status && decided ? decided : null;

  return (
    <li
      className={cx(
        "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5 lg:grid-cols-[76px_minmax(0,1.9fr)_minmax(0,0.7fr)_minmax(92px,0.5fr)_auto] lg:gap-x-5 lg:py-3.5",
        decided && decided !== "info_request" && "opacity-80",
      )}
    >
      {/* open points (inspector), old ring only for payloads without points, neutral doc icon for commission */}
      <div className="self-start lg:self-center">
        {item.points_total !== undefined ? (
          <PointsStack total={item.points_total} />
        ) : item.score !== null ? (
          <RiskRing score={item.score} size={54} stroke={5} />
        ) : (
          <span className="grid size-[54px] place-items-center rounded-full bg-white/85 text-primary shadow-[inset_0_0_0_1px_#fff,0_4px_12px_-6px_rgba(25,45,110,0.35)]" aria-hidden>
            <IconDoc size={22} />
          </span>
        )}
      </div>

      {/* one main reason (next to the points) + title + buyer + badges */}
      <div className="min-w-0">
        {reason ? (
          <div className="mb-1 line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#1d47b8]" lang="uz" title={reason}>
            {reason}
          </div>
        ) : (
          <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted">
            {tr("Shartnoma predmeti")}
            {isCyrillic(title) && (
              <span className="rounded bg-[#eef1f7] px-1 py-px text-[10.5px] normal-case tracking-normal" title={tr("Portal tilidagi asl nom")}>
                {tr("asl nom")}
              </span>
            )}
          </div>
        )}
        <div className="flex min-w-0 items-start gap-2">
          <Link to={href} className="line-clamp-2 text-[15px] font-bold leading-snug text-ink hover:text-primary" title={title} lang={isCyrillic(title) ? "uz-Cyrl" : "uz"}>
            {title}
          </Link>
          {batch > 0 && (
            <span className="mt-[1px]">
              <BatchChip n={batch} />
            </span>
          )}
        </div>
        <div className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted lg:line-clamp-1" title={clean(item.customer)}>
          <span lang="uz">{clean(item.customer)}</span>
        </div>
        {(item.from_commission || st || isAgentItem(item)) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {st && (
              <span className={cx("inline-flex rounded-full px-2 py-[3px] text-[11.5px] font-semibold leading-none", STATUS_META[st].cls)} title={tr("Holat")}>
                {tr(STATUS_META[st].label)}
              </span>
            )}
            {item.from_commission && <CommissionBadge />}
            {/* source only: where the row came from; it never changes the order */}
            <AgentChip item={item} />
          </div>
        )}
        {commission && <div className="mt-1 text-[13px] text-muted">{item.n_participants ? `${item.n_participants} ta ishtirokchi` : tr("Faktlar lot sahifasida")}</div>}
        {/* region · amount inline on small screens */}
        <div className="mt-1 text-[13px] text-ink-2 lg:hidden">
          {region} · <span className="tabular font-semibold">{fmtSom(item.amount_som)}</span>
        </div>
      </div>

      {/* region / amount (lg) */}
      <div className="hidden min-w-0 text-[13px] leading-relaxed text-ink-2 lg:block">
        <div className="truncate">{region}</div>
        <div className="tabular font-semibold text-ink">{fmtSom(item.amount_som)}</div>
      </div>

      {/* countdown + button */}
      <div className="col-span-2 flex items-center justify-between gap-3 border-t border-white/80 pt-3 lg:contents">
        <div className="leading-tight">
          {item.hours_to_contract !== null ? (
            <>
              <div className="text-[13px] text-muted">{tr("Shartnomagacha")}</div>
              <div className={cx("font-display text-[16px] font-bold tabular", urgent ? "text-[#c2531d]" : "text-ink")}>{fmtHours(item.hours_to_contract)}</div>
            </>
          ) : (
            <div className="text-[12.5px] text-muted">{item.has_protocol ? "Bayonnoma chiqqan" : tr("Ovoz berish kutilmoqda")}</div>
          )}
        </div>
        <ButtonLink to={href} className="h-10 px-5 text-[14px]" aria-label={`Ko‘rib chiqish: ${title}`}>
          {tr("Ko‘rib chiqish")}
        </ButtonLink>
      </div>
    </li>
  );
}

/** Plan threshold: rows with ≥20 open points are today's plan; the rest sit in "Keyingi lotlar". */
export const PLAN_MIN = 20;
const closedCase = (q: QueueItem) => {
  const d = decisionOf(q);
  return d === "investigate" || d === "dismiss";
};
/** Points first, then amount. Closed cases sink; the agent source never affects the order. */
export const byPlan = (a: QueueItem, b: QueueItem) =>
  Number(closedCase(a)) - Number(closedCase(b)) || (b.points_total ?? 0) - (a.points_total ?? 0) || (b.amount_som ?? 0) - (a.amount_som ?? 0);

function RowList({ items, viewed }: { items: QueueItem[]; viewed?: Set<string> }) {
  return (
    <ul className="glass divide-y divide-[#e4eaf5] overflow-hidden p-1 sm:p-1.5">
      {items.map((q, i) => (
        <QueueRow key={`${q.lot_id}-${i}`} item={q} rank={i} status={viewed ? statusOf(q, viewed) : null} />
      ))}
    </ul>
  );
}

/** Commission (no points): one plain list, open cases first. */
export function QueueList({ items }: { items: QueueItem[] }) {
  const byDecision = (a: QueueItem, b: QueueItem) => Number(!!decisionOf(a)) - Number(!!decisionOf(b));
  return <RowList items={[...items].sort(byDecision)} />;
}

/** Inspector: today's plan (≥20 points) and the collapsed "Keyingi lotlar" with the rest. */
export function PlanList({ plan, rest, viewed }: { plan: QueueItem[]; rest: QueueItem[]; viewed: Set<string> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {plan.length > 0 ? (
        <RowList items={plan} viewed={viewed} />
      ) : (
        <div className="glass px-5 py-4 text-[14px] text-ink-2">{tr("Bu filtrda 20 va undan ko‘p ball olgan lot yo‘q.")}</div>
      )}
      {rest.length > 0 && (
        <section aria-labelledby="next-lots">
          <h2 id="next-lots">
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls="next-lots-body"
              className="glass flex w-full items-center gap-3 !rounded-[18px] px-4 py-3 text-left sm:px-5"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[17px] font-bold text-ink">
                  {tr("Keyingi lotlar")} · <span className="tabular">{rest.length}</span> {tr("ta lot")}
                </span>
                <span className="block text-[12.5px] text-muted">{tr("20 balldan kam: faqat qo‘shimcha signallar (narx, vaqt, ishtirok)")}</span>
              </span>
              <IconChevronDown size={20} className={cx("shrink-0 text-primary transition-transform", open && "rotate-180")} />
            </button>
          </h2>
          {open && (
            <div id="next-lots-body" className="mt-2">
              <RowList items={rest} viewed={viewed} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
