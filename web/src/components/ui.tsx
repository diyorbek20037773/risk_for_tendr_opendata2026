import { useId, useSyncExternalStore, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router";
import type { Family, SignalChip as Chip } from "../types";
import { FAMILY } from "../lib/risk";
import { dataSource } from "../api";
import { IconClock, IconCoins, IconCycle, IconLink, IconRefresh } from "./Icons";
import { tr } from "../lib/i18n";
import { STRENGTH_META, type Strength } from "../lib/strength";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export { cx };

/* ---------------- GlassCard ---------------- */
export function GlassCard({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("glass", className)} {...rest}>
      {children}
    </div>
  );
}

/* ---------------- Button ---------------- */
type Variant = "primary" | "secondary" | "ghost";
const BTN: Record<Variant, string> = {
  primary:
    "text-white bg-gradient-to-b from-[#2a66ff] to-[#1846d1] shadow-[0_8px_20px_-8px_rgba(31,91,240,0.7),inset_0_1px_0_rgba(255,255,255,0.25)] hover:from-[#2f6bff] hover:to-[#1a4fd6] active:translate-y-px",
  secondary:
    "text-ink bg-white/80 border border-white shadow-[0_4px_14px_-8px_rgba(25,45,110,0.35)] hover:bg-white active:translate-y-px",
  ghost: "text-primary hover:bg-primary-soft/70",
};
const btnBase =
  "inline-flex items-center justify-center gap-2 rounded-xl px-4 h-10 text-[14px] font-semibold transition-all duration-150 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";

export function Button({
  variant = "primary",
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button className={cx(btnBase, BTN[variant], className)} {...rest} />;
}

export function ButtonLink({ variant = "primary", className, ...rest }: LinkProps & { variant?: Variant }) {
  return <Link className={cx(btnBase, BTN[variant], className)} {...rest} />;
}

/* ---------------- RiskRing ---------------- */
/** Honest score bands (score is for ordering only): 0-30 past, 30-50 o'rta, 50+ yuqori. */
export function scoreBand(s: number) {
  if (s >= 50) return { key: "high", label: "yuqori", color: "#ec5f4f", light: "#f6a58f" };
  if (s >= 30) return { key: "mid", label: "o‘rta", color: "#f2a33a", light: "#f7cd83" };
  return { key: "low", label: "past", color: "#2bb3a8", light: "#86d8d3" };
}

export function RiskRing({ score, size = 52, stroke = 5 }: { score: number | null | undefined; size?: number; stroke?: number }) {
  if (score === null || score === undefined) return null; // commission role: never render a score
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const b = scoreBand(s);
  const bg = `conic-gradient(from -90deg, ${b.light} 0%, ${b.color} ${Math.max(s, 1)}%, #e7ecf6 ${Math.max(s, 1)}% 100%)`;
  const mask = `radial-gradient(farthest-side, transparent calc(100% - ${stroke + 0.5}px), #000 calc(100% - ${stroke}px))`;
  return (
    <div
      className="relative shrink-0 rounded-full bg-white shadow-[0_4px_12px_-6px_rgba(25,45,110,0.35),inset_0_0_0_1px_rgba(255,255,255,0.9)]"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Xavf bali ${s} / 100`}
    >
      <div className="absolute inset-0 rounded-full" style={{ background: bg, WebkitMask: mask, mask }} />
      <span
        className="absolute inset-0 grid place-items-center font-display font-extrabold text-ink tabular"
        style={{ fontSize: Math.round(size * 0.34) }}
      >
        {s}
      </span>
    </div>
  );
}

/* ---------------- Family icon / chips ---------------- */
const FAMILY_ICON: Record<Family, typeof IconCoins> = {
  narx: IconCoins,
  ishtirok: IconCycle,
  vaqt: IconClock,
  boglanish: IconLink,
};

export function FamilyGlyph({ family, size = 16 }: { family: Family; size?: number }) {
  const I = FAMILY_ICON[family];
  return <I size={size} />;
}

/** Large soft gradient tile with a bold icon (mockup style). */
export function IconTile({ children, from = "#ffffff", to = "#e4ecff", color = "#1f5bf0", size = 46, round = false }: { children: ReactNode; from?: string; to?: string; color?: string; size?: number; round?: boolean }) {
  return (
    <span
      className={cx("grid shrink-0 place-items-center border border-white shadow-[0_8px_18px_-10px_rgba(31,90,224,0.45),inset_0_1px_0_#fff]", round ? "rounded-full" : "rounded-2xl")}
      style={{ width: size, height: size, background: `linear-gradient(150deg, ${from} 0%, ${to} 100%)`, color }}
      aria-hidden
    >
      {children}
    </span>
  );
}

export function FamilyIcon({ family, size = 40 }: { family: Family; size?: number }) {
  const f = FAMILY[family];
  return (
    <span
      className="grid shrink-0 place-items-center rounded-2xl border border-white shadow-[0_8px_18px_-10px_rgba(31,90,224,0.4),inset_0_1px_0_#fff]"
      style={{ width: size, height: size, background: `linear-gradient(150deg, #fff 0%, ${f.soft} 100%)`, color: f.color }}
      title={f.label}
      aria-label={`Signal oilasi: ${f.label}`}
      role="img"
    >
      <FamilyGlyph family={family} size={Math.round(size * 0.54)} />
    </span>
  );
}

export function SignalChip({ chip }: { chip: Chip }) {
  const f = FAMILY[chip.family];
  return (
    <span
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-semibold leading-none"
      style={{ background: f.soft, color: f.ink, borderColor: `${f.color}33` }}
      title={`${f.label}: ${chip.label}`}
    >
      <span style={{ color: f.color }} className="shrink-0">
        <FamilyGlyph family={chip.family} size={14} />
      </span>
      <span className="truncate">{chip.label}</span>
    </span>
  );
}

export function FamilyDot({ family }: { family: Family }) {
  const f = FAMILY[family];
  return (
    <span
      className="inline-block size-3 rounded-full"
      style={{ background: "#fff", boxShadow: `inset 0 0 0 3px ${f.color}` }}
      aria-hidden
    />
  );
}

/* ---------------- Sparkline ---------------- */
export function Sparkline({ values, color, width = 120, height = 44 }: { values: number[]; color: string; width?: number; height?: number }) {
  const id = useId().replace(/:/g, "");
  if (!values || values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = 4;
  const pts = values.map((v, i) => [
    pad + (i / (values.length - 1)) * (width - pad * 2),
    height - pad - ((v - min) / (max - min || 1)) * (height - pad * 2),
  ]);
  // Catmull-Rom → cubic bezier for a smooth line
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  const area = `${d} L${width - pad},${height} L${pad},${height} Z`;
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="overflow-visible">
      <defs>
        <linearGradient id={`a${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`l${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={color} stopOpacity=".25" />
          <stop offset="1" stopColor={color} stopOpacity="1" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#a${id})`} />
      <path d={d} fill="none" stroke={`url(#l${id})`} strokeWidth="2.2" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="#fff" stroke={color} strokeWidth="2" />
    </svg>
  );
}

/* ---------------- KPI card ---------------- */
export function KpiCard({
  icon,
  title,
  value,
  sub,
  badge,
  spark,
  sparkColor,
  loading,
  className,
}: {
  icon: ReactNode;
  title: string;
  value: ReactNode;
  sub?: ReactNode;
  badge?: ReactNode;
  spark?: number[];
  sparkColor: string;
  loading?: boolean;
  className?: string;
}) {
  return (
    <GlassCard className={cx("relative flex h-full min-h-[112px] flex-col items-start gap-1 overflow-hidden px-3.5 py-3.5 sm:flex-row sm:gap-3.5 sm:px-6 sm:py-4", className)}>
      <div className="-mb-1 mt-0.5 shrink-0 origin-top-left scale-[0.8] sm:mb-0 sm:scale-100">{icon}</div>
      <div className="relative z-10 flex min-w-0 flex-1 flex-col self-stretch">
        {/* title slot is always 2 lines tall, so the numbers of all cards share one baseline */}
        <div className="line-clamp-2 text-[14px] font-semibold leading-tight text-ink-2 sm:min-h-[2.5em] sm:text-[16px]">{title}</div>
        {loading ? (
          <div className="skeleton mt-3 h-9 w-28" />
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <KpiValue value={value} />
            {/* cards without a delta keep an empty badge-sized placeholder of the same height */}
            {badge ?? (
              <span className="invisible rounded-full px-2 py-0.5 text-[13px] font-bold" aria-hidden>
                ·
              </span>
            )}
          </div>
        )}
        {/* caption + sparkline row sits at the bottom of every card */}
        <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
          <div className="min-h-[1.375em] min-w-0 text-[12px] leading-snug text-muted sm:text-[13px] [text-shadow:0_0_6px_#fff,0_0_2px_#fff]">{!loading && sub}</div>
          {spark && !loading && (
            <div className="pointer-events-none hidden shrink-0 opacity-70 sm:block">
              <Sparkline values={spark} color={sparkColor} width={72} height={32} />
            </div>
          )}
        </div>
      </div>
    </GlassCard>
  );
}

/** Big number with the unit on a smaller line-height so long amounts ("8,5 mlrd so'm") never overflow. */
function KpiValue({ value }: { value: ReactNode }) {
  const big = "font-display font-extrabold leading-none tracking-[-0.02em] text-ink tabular";
  if (typeof value === "string") {
    const m = value.match(/^([\d\s\u00A0,.\u2212-]+?)[\s\u00A0]+(.+)$/);
    if (m)
      return (
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span className={cx(big, "text-[26px] sm:text-[34px] xl:text-[36px]")}>{m[1]}</span>
          <span className="whitespace-nowrap font-display text-[15px] font-bold text-ink-2 sm:text-[18px]">{m[2]}</span>
        </span>
      );
  }
  return <span className={cx(big, "whitespace-nowrap text-[26px] sm:text-[36px] xl:text-[38px]")}>{value}</span>;
}

/* Filled, gradient KPI glyphs (closer to the mockup's soft 3D icons) */
export function KpiGlyph({ kind }: { kind: "doc" | "users" | "coins" | "bell" }) {
  const id = useId().replace(/:/g, "");
  const g = `url(#k${id})`;
  return (
    <span className="grid size-[52px] place-items-center rounded-2xl border border-white bg-gradient-to-b from-white to-[#e6eeff] shadow-[0_8px_18px_-10px_rgba(31,90,224,0.45),inset_0_1px_0_#fff]">
    <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id={`k${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5b8cff" />
          <stop offset="1" stopColor="#1f4fd8" />
        </linearGradient>
      </defs>
      {kind === "doc" && (
        <>
          <path d="M11 5h13l7 7v21a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 9 33V7.5A2.5 2.5 0 0 1 11.5 5Z" fill={g} />
          <path d="M24 5v6a1.5 1.5 0 0 0 1.5 1.5H31" fill="#9fbcff" />
          <path d="M14 20h12M14 25h12M14 30h8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
      {kind === "users" && (
        <>
          <circle cx="13" cy="15" r="4.2" fill="#8fb0ff" />
          <circle cx="27" cy="15" r="4.2" fill="#8fb0ff" />
          <circle cx="20" cy="12.5" r="5.5" fill={g} />
          <path d="M5.5 31c0-4.2 3.3-7 7.5-7 1.3 0 2.5.3 3.5.8A10 10 0 0 0 13 32H5.5v-1ZM34.5 31c0-4.2-3.3-7-7.5-7-1.3 0-2.5.3-3.5.8A10 10 0 0 1 27 32h7.5v-1Z" fill="#8fb0ff" />
          <path d="M11 32.5c0-5.3 4-9 9-9s9 3.7 9 9V34H11v-1.5Z" fill={g} />
        </>
      )}
      {kind === "coins" && (
        <>
          <ellipse cx="20" cy="27" rx="11" ry="4.5" fill="#1f4fd8" />
          <rect x="9" y="21" width="22" height="6" fill="#2f63ea" />
          <ellipse cx="20" cy="21" rx="11" ry="4.5" fill="#3d70f0" />
          <rect x="9" y="15" width="22" height="6" fill="#4a7cf5" />
          <ellipse cx="20" cy="15" rx="11" ry="4.5" fill={g} />
          <ellipse cx="20" cy="14.4" rx="7" ry="2.2" fill="#a9c2ff" opacity=".6" />
        </>
      )}
      {kind === "bell" && (
        <>
          <path d="M20 5.5a10 10 0 0 0-10 10V24l-2.8 4.2A1.2 1.2 0 0 0 8.2 30h23.6a1.2 1.2 0 0 0 1-1.8L30 24v-8.5a10 10 0 0 0-10-10Z" fill={g} />
          <path d="M16 32.5a4 4 0 0 0 8 0" fill="#8fb0ff" />
          <path d="M15 12.5a6 6 0 0 1 4-2.4" stroke="#fff" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" />
        </>
      )}
    </svg>
    </span>
  );
}

/* ---------------- Method strength badge (lib/strength.ts) ---------------- */
export function StrengthBadge({ strength, className }: { strength: Strength; className?: string }) {
  const m = STRENGTH_META[strength];
  return (
    <span
      className={cx("inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-tight", className)}
      style={{ background: m.bg, color: m.ink }}
      title={tr(m.hint)}
    >
      <span className="size-1.5 rounded-full" style={{ background: m.dot }} aria-hidden />
      {tr(m.label)}
      <span className="sr-only">: {tr(m.hint)}</span>
    </span>
  );
}

/* ---------------- Demo data pill ---------------- */
export function DemoPill() {
  const src = useSyncExternalStore(dataSource.subscribe, dataSource.get, dataSource.get);
  if (src !== "mock") return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber/30 bg-[#fff6e6]/90 px-2 py-0.5 text-[11px] font-semibold text-[#8a5300]"
      title={tr("API ulanmagan: namunaviy (demo) ma'lumot ko'rsatilmoqda")}
    >
      <span className="size-1.5 rounded-full bg-amber" aria-hidden />
      {tr("demo ma’lumot")}
    </span>
  );
}

/* ---------------- States ---------------- */
export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="alert">
      <div className="grid size-12 place-items-center rounded-2xl bg-[#fdeceb] text-coral">!</div>
      <div className="font-semibold text-ink">{tr("Ma’lumotni yuklab bo‘lmadi")}</div>
      {message && <div className="max-w-sm text-sm text-muted">{message}</div>}
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          <IconRefresh size={16} /> {tr("Qayta urinish")}
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <div className="font-display text-lg font-bold text-ink">{title}</div>
      {hint && <div className="max-w-md text-sm text-muted">{hint}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ n = 5, h = 56 }: { n?: number; h?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={tr("Yuklanmoqda")}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: h }} />
      ))}
    </div>
  );
}
