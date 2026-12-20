import { tr } from "../lib/i18n";
import { cx } from "./ui";

/**
 * Open points (api/points.py): winner vs 2nd-place firm, grouped signals, max 100.
 * Traffic light (same as the role cabinets): ≥40 "Ko‘rish kerak" (red) · 25–39 "Navbatda" (amber) ·
 * 20–24 "Kuzatuv" (green) · <20 no band.
 */
export type PointsBand = "review" | "queue" | "watch" | null;

export function pointsBand(total: number | null | undefined): PointsBand {
  const t = total ?? 0;
  return t >= 40 ? "review" : t >= 25 ? "queue" : t >= 20 ? "watch" : null;
}

export const BAND_META: Record<"review" | "queue" | "watch", { label: string; bg: string; ink: string; dot: string; ring: string }> = {
  review: { label: "Ko‘rish kerak", bg: "var(--risk-high-soft)", ink: "var(--risk-high-ink)", dot: "#F61718", ring: "color-mix(in srgb, #F61718 45%, transparent)" },
  queue: { label: "Navbatda", bg: "var(--risk-med-soft)", ink: "var(--risk-med-ink)", dot: "#F7F700", ring: "color-mix(in srgb, #E6D800 60%, transparent)" },
  watch: { label: "Kuzatuv", bg: "var(--risk-low-soft)", ink: "var(--risk-low-ink)", dot: "#22C55E", ring: "color-mix(in srgb, #22C55E 45%, transparent)" },
};

/** "Ko‘rish kerak · 90 ball" (band first) — compact pill for lists (risk cards, queue rows). */
export function PointsPill({ total, className, size = "md" }: { total: number | null | undefined; className?: string; size?: "sm" | "md" }) {
  if (total === null || total === undefined) return null;
  const b = pointsBand(total);
  const m = b ? BAND_META[b] : null;
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold leading-none tabular",
        size === "sm" ? "px-2 py-[4px] text-[11.5px]" : "px-2.5 py-[5px] text-[12.5px]",
        className,
      )}
      style={m ? { background: m.bg, color: m.ink, boxShadow: `inset 0 0 0 1px ${m.ring}` } : { background: "var(--surface-soft)", color: "var(--muted)" }}
      title={tr("Ochiq ball: g‘olib va 2-o‘rindagi firma juftligi bo‘yicha (maks. 100)")}
    >
      {m && <span className="size-1.5 rounded-full" style={{ background: m.dot }} aria-hidden />}
      {m && (
        <>
          {tr(m.label)}
          <span aria-hidden className="opacity-50">·</span>
        </>
      )}
      <span>
        <b className="font-bold">{total}</b> {tr("ball")}
      </span>
    </span>
  );
}

/** Same facts as the pill, stacked for a narrow list column, band first: "Ko‘rish kerak / 90 / ball". */
export function PointsStack({ total }: { total: number | null | undefined }) {
  if (total === null || total === undefined) return null;
  const b = pointsBand(total);
  const m = b ? BAND_META[b] : null;
  return (
    <span
      className="flex w-[74px] flex-col items-center rounded-2xl px-1 py-1.5 text-center leading-none"
      style={m ? { background: m.bg, color: m.ink, boxShadow: `inset 0 0 0 1px ${m.ring}` } : { background: "var(--surface-soft)", color: "var(--muted)" }}
      aria-label={`${m ? `${tr(m.label)} · ` : ""}${total} ball`}
    >
      {m && <span className="mb-1 text-[10.5px] font-bold leading-tight">{tr(m.label)}</span>}
      <b className="font-display text-[20px] font-extrabold tabular">{total}</b>
      <span className="mt-0.5 text-[11px] font-semibold opacity-80">{tr("ball")}</span>
    </span>
  );
}
