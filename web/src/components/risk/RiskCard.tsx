import { forwardRef } from "react";
import { Link } from "react-router";
import { fmtSom } from "../../lib/format";
import { regionShort } from "../../lib/regions";
import { tr } from "../../lib/i18n";
import { cx } from "../ui";
import { CHIP_META, chipsOf, MATCH_META, RED, shortTitle, type ChipKey } from "./meta";
import type { MatchField, RiskLot } from "./riskApi";
import { RIcon } from "./RiskIcons";
import { PointsPill } from "../PointsPill";

export function GroupChip({ k }: { k: ChipKey }) {
  const m = CHIP_META[k];
  const np = k === "new_pair";
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--surface-border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[12px] font-semibold text-ink-2"
    >
      <span style={{ color: np ? "var(--accent)" : "var(--risk-high-ink)" }}><RIcon k={m.icon} size={13} /></span>
      {tr(m.label)}
    </span>
  );
}

export function MatchChip({ field }: { field: MatchField }) {
  const m = MATCH_META[field];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--surface-border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[12px] font-semibold text-ink-2">
      <span style={{ color: "var(--risk-high-ink)" }}><RIcon k={m.icon} size={13} /></span>
      {tr(m.label)}
    </span>
  );
}

export const WeekendBadge = () => (
  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--surface-border)] bg-[var(--surface-soft)] px-2 py-0.5 text-[11.5px] font-semibold text-muted" title={tr("kontekst: ballga alohida ta’sir qilmaydi")}>
    <RIcon k="calendar" size={12} /> {tr("dam olish kuni")}
  </span>
);

export const OriginBadge = ({ origin }: { origin: RiskLot["origin"] }) =>
  origin === "agent" ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white" title={tr("Risk AI agent: NeoTech")}>
      <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
      Agent
    </span>
  ) : null;

type CardProps = {
  lot: RiskLot;
  active: boolean;
  /** picked from the list: its dot is highlighted on the map and the card shows its two actions */
  selected?: boolean;
  onHover: (id: string | null) => void;
  /** list click: highlight the dot (falls back to onOpen when absent) */
  onPick?: (id: string) => void;
  onOpen: (id: string) => void;
  customer: string;
};

export const RiskCard = forwardRef<HTMLLIElement, CardProps>(function RiskCard({ lot, active, selected, onHover, onPick, onOpen, customer }, ref) {
  const both = lot.methods.length === 2;
  return (
    <li ref={ref} data-testid={`card-${lot.lot_id}`} data-active={active ? "1" : undefined}>
      <button
        type="button"
        onMouseEnter={() => onHover(lot.lot_id)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(lot.lot_id)}
        onBlur={() => onHover(null)}
        onClick={() => (onPick ? onPick(lot.lot_id) : onOpen(lot.lot_id))}
        aria-pressed={onPick ? !!selected : undefined}
        className={cx(
          "relative block w-full rounded-[18px] border px-4 py-3 text-left transition-all duration-200",
          active ? "border-transparent bg-[var(--surface-hover)]" : "border-[var(--surface-border)] bg-[var(--surface-soft)] hover:bg-[var(--surface-hover)] hover:shadow-[0_10px_26px_-18px_var(--shadow)]",
        )}
        style={active ? { boxShadow: `0 0 0 2px ${RED}, 0 12px 30px -16px rgba(246,23,24,0.6)` } : undefined}
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-[14px]"
            style={{ background: lot.has_link ? "var(--risk-high-soft)" : "var(--primary-soft)", boxShadow: both ? "inset 0 0 0 1.5px var(--risk-high)" : "inset 0 0 0 1px var(--surface-border)" }}
            title={tr("dalil soni: {n}", { n: lot.evidence })}
          >
            <span style={{ color: lot.has_link ? "var(--risk-high-ink)" : "var(--accent)" }}>
              <RIcon k={lot.has_link ? "building" : "new"} size={20} />
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="line-clamp-2 text-[14.5px] font-semibold leading-snug text-ink" lang="uz">
                {shortTitle(lot.title, 90)}
              </p>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {lot.amount_som ? <span className="whitespace-nowrap text-[14px] font-bold text-ink tabular">{fmtSom(lot.amount_som)}</span> : null}
                <OriginBadge origin={lot.origin} />
              </div>
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted">
              <RIcon k="building" size={13} className="shrink-0 text-faint" />
              <span className="truncate">{customer}</span>
              <span aria-hidden>·</span>
              <span className="shrink-0">
                {lot.region ? regionShort(lot.region) : tr("viloyat aniqlanmagan")}
                {lot.region_source === "firm_address" && (
                  <span className="text-faint" title={tr("lotda viloyat yo‘q: g‘olib firmaning yuridik manzili bo‘yicha")}>
                    *
                  </span>
                )}
              </span>
              {lot.in_window && <span className="shrink-0 font-semibold text-risk-low-ink">● {tr("faol")}</span>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <PointsPill total={lot.points_total} size="sm" />
              {chipsOf(lot).map((k) => (
                <GroupChip key={k} k={k} />
              ))}
              {lot.weekend && <WeekendBadge />}
            </div>
          </div>
        </div>
      </button>
      {selected && (
        <div className="fade-up mt-1.5 flex flex-wrap items-center gap-2 px-1">
          <span className="mr-auto inline-flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <span className="inline-block size-2 rounded-full" style={{ background: RED }} aria-hidden /> {tr("xaritada belgilandi")}
          </span>
          <button
            type="button"
            onClick={() => onOpen(lot.lot_id)}
            className="glass-pill inline-flex h-9 items-center px-3 text-[13px] font-semibold text-accent hover:text-ink"
          >
            {tr("Qisqa kartochka")}
          </button>
          <Link
            to={`/lot/${encodeURIComponent(lot.lot_id)}`}
            className="inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-semibold text-white shadow-sm hover:brightness-110"
          >
            {tr("Lot sahifasi")} →
          </Link>
        </div>
      )}
    </li>
  );
});
