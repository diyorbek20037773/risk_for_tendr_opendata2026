import { Link } from "react-router";
import type { QueueItem } from "../types";
import { clean, fmtHours, fmtInt, fmtSom, isCyrillic } from "../lib/format";
import { regionShort } from "../lib/regions";
import { ButtonLink, cx, FamilyIcon, RiskRing, SignalChip } from "./ui";
import { IconDoc, IconFlag } from "./Icons";
import { tr } from "../lib/i18n";
import { AgentChip, isAgentItem } from "./AgentChip";

/** One plain sentence: why a (possibly small) lot ranks high. The score belongs to the whole package. */
export function whyQueued(item: QueueItem): string | null {
  const codes = item.signals.map((s) => s.code);
  const n = item.batch_size && item.batch_size > 1 ? item.batch_size : 0;
  if (codes.includes("registry_link")) return tr("G‘olib va zahira reestrda bog‘liq");
  if (codes.includes("within_package_cover"))
    return n ? tr("{n} lotli paketda zahira hamisha bir firma, narxni tushirmaydi", { n: fmtInt(n) }) : tr("Paketda zahira hamisha bir firma, narxni tushirmaydi");
  if (codes.includes("vat_anomaly")) return tr("Taklifda QQS g‘ayrioddiy kichik (1% dan kam)");
  if (codes.includes("near_simultaneous")) return n ? tr("{n} lotli paketda takliflar bir necha daqiqa farq bilan", { n: fmtInt(n) }) : tr("Takliflar bir necha daqiqa farq bilan topshirilgan");
  if (item.signals[0]) return item.signals[0].label;
  return null;
}

/** Compact row for the home tr("Bugungi navbat — top 5") panel. */
export function TopQueueRow({ item, last }: { item: QueueItem; last?: boolean }) {
  const top = item.signals[0];
  const why = whyQueued(item);
  return (
    <li>
      <Link
        to={`/lot/${encodeURIComponent(item.lot_id)}`}
        className={cx(
          "group -mx-2 flex items-center gap-3.5 rounded-2xl px-2 py-2.5 transition-colors hover:bg-white/70",
          !last && "border-b border-[#e6ebf5]",
        )}
        aria-label={`${clean(item.title)}, ${regionShort(item.region, item.region_name)}, ${fmtSom(item.amount_som)}${item.score !== null ? `, ball ${item.score}` : ""}`}
      >
        <RiskRing score={item.score} size={56} stroke={6} />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[14.5px] font-semibold leading-snug text-ink group-hover:text-primary" title={clean(item.title)}>
            <span lang="uz">{clean(item.title)}</span>
          </div>
          <div className="mt-0.5 truncate text-[12.5px] text-muted">
            {regionShort(item.region, item.region_name)} · {fmtSom(item.amount_som)}
          </div>
          {why && (
            <div className="mt-0.5 line-clamp-2 text-[12.5px] font-medium leading-snug text-[#1d47b8]" lang="uz">
              <span className="text-muted">{tr("Nega navbatda:")}</span> {why}
            </div>
          )}
        </div>
        {top && <FamilyIcon family={top.family} size={44} />}
      </Link>
    </li>
  );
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

/**
 * One airy row of the /navbat list (reference: screen2-navbat-v7, right half).
 * lg+: ring | title+buyer | region/amount | stacked chips | countdown | button
 * below lg: stacked card.
 */
/** "investigate" | "dismiss" from either `decision.action` or a status string. */
export function decisionOf(q: QueueItem): "investigate" | "dismiss" | null {
  const a = (q.decision?.action ?? q.status ?? "").toLowerCase();
  if (a.startsWith("investigat") || a.includes("tekshiruv")) return "investigate";
  if (a.startsWith("dismiss") || a.includes("yopil")) return "dismiss";
  return null;
}

export function QueueRow({ item }: { item: QueueItem; rank?: number }) {
  const decided = decisionOf(item);
  const commission = item.score === null;
  const urgent = item.hours_to_contract !== null && item.hours_to_contract < 24;
  const batch = item.batch_size && item.batch_size > 1 ? item.batch_size : 0;
  const title = clean(item.title);
  const region = regionShort(item.region, item.region_name);
  const href = `/lot/${encodeURIComponent(item.lot_id)}`;

  return (
    <li
      className={cx("grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5 lg:grid-cols-[56px_minmax(0,1.4fr)_minmax(0,0.68fr)_minmax(206px,1.1fr)_minmax(92px,0.5fr)_auto] lg:gap-x-5 lg:py-3.5", decided && "opacity-80")}
    >
      {/* ring (or neutral doc icon for commission) */}
      <div className="self-start lg:self-center">
        {item.score !== null ? (
          <RiskRing score={item.score} size={54} stroke={5} />
        ) : (
          <span className="grid size-[54px] place-items-center rounded-full bg-white/85 text-primary shadow-[inset_0_0_0_1px_#fff,0_4px_12px_-6px_rgba(25,45,110,0.35)]" aria-hidden>
            <IconDoc size={22} />
          </span>
        )}
      </div>

      {/* title + buyer + badges */}
      <div className="min-w-0">
        <div className="mb-0.5 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted">
          {tr("Shartnoma predmeti")}
          {isCyrillic(title) && <span className="rounded bg-[#eef1f7] px-1 py-px text-[10.5px] normal-case tracking-normal" title={tr("Portal tilidagi asl nom")}>{tr("asl nom")}</span>}
        </div>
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
        {(item.from_commission || decided || isAgentItem(item)) && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {item.from_commission && <CommissionBadge />}
            <AgentChip item={item} />
            {decided && (
              <span className={cx("inline-flex rounded-full px-2 py-[3px] text-[11.5px] font-semibold leading-none", decided === "investigate" ? "bg-[#e7eeff] text-primary" : "bg-[#eef1f7] text-ink-2")}>
                {decided === "investigate" ? "Tekshiruvga o‘tkazildi" : tr("Yopildi")}
              </span>
            )}
          </div>
        )}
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

      {/* chips */}
      <div className="col-span-2 flex flex-wrap gap-1.5 lg:col-span-1 lg:flex-col lg:items-start">
        {commission ? (
          <span className="text-[13px] text-muted">{item.n_participants ? `${item.n_participants} ta ishtirokchi` : tr("Faktlar lot sahifasida")}</span>
        ) : item.signals.length > 0 ? (
          item.signals.slice(0, 3).map((s, i) => <SignalChip key={`${s.code}-${i}`} chip={s} />)
        ) : (
          <span className="text-[13px] text-muted">{tr("Signal yo‘q")}</span>
        )}
      </div>

      {/* countdown + button */}
      <div className="col-span-2 flex items-center justify-between gap-3 border-t border-white/80 pt-3 lg:contents">
        <div className="leading-tight">
          {item.hours_to_contract !== null ? (
            <>
              <div className="text-[13px] text-muted">{tr("Shartnomagacha")}</div>
              <div className={cx("font-display text-[16px] font-bold tabular", urgent ? "text-[#c2531d]" : "text-ink")}>
                {fmtHours(item.hours_to_contract)}
              </div>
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

/** Glass container with dividers (rows are list items). */
export function QueueList({ items }: { items: QueueItem[] }) {
  // open cases first (stable), decided ones below
  const sorted = [...items].sort((a, b) => Number(!!decisionOf(a)) - Number(!!decisionOf(b)));
  return (
    <ul className="glass divide-y divide-[#e4eaf5] overflow-hidden p-1 sm:p-1.5">
      {sorted.map((q, i) => (
        <QueueRow key={`${q.lot_id}-${i}`} item={q} rank={i} />
      ))}
    </ul>
  );
}
