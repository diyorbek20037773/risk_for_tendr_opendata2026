import type { ReactNode } from "react";
import type { LotDetail } from "../../types";
import { clean, fmtSom, isCyrillic } from "../../lib/format";
import { GlassCard, IconTile } from "../ui";
import { IconBuilding, IconDoc, IconInfo, IconPin, IconShield, IconX } from "../Icons";
import { tr } from "../../lib/i18n";

/* The lot top (inspector) is evidence-first: header here, then components/lot/EvidenceCard.tsx (source links,
   winner ↔ 2nd-place evidence card, points badge). The old 0–100 ring, "Xulosa" and 2×2 family cards were removed:
   price, time and other signals give no points and live in the collapsed "Qo‘shimcha ma’lumot" section. */

/* ---------------- 1. Header card (both roles; never carries a score) ---------------- */
export function LotHeaderCard({
  d,
  region,
  amount,
  amountLabel,
  top,
  children,
  actions,
}: {
  d: LotDetail;
  region: string;
  amount: number | null;
  amountLabel?: string;
  top?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const n = d.n_participants || d.bids.length;
  return (
    <GlassCard className="relative p-4 sm:p-5 lg:p-6">
      {top}
      <div className="flex items-start gap-3 sm:gap-4">
        <IconTile size={48}>
          <IconDoc size={24} />
        </IconTile>
        <div className="min-w-0 flex-1">
          <h1 className="line-clamp-2 break-words font-display text-[19px] font-extrabold leading-tight tracking-[-0.01em] text-ink sm:text-[24px] lg:text-[27px]" title={clean(d.title)}>
            <span lang="uz">{clean(d.title)}</span>
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
            <span className="tabular">Lot № {d.lot_id}</span>
            {isCyrillic(d.title) && (
              <span className="rounded bg-[#eef1f7] px-1.5 py-px text-[11px]" title={tr("Portal tilidagi asl nom")}>
                {tr("asl nom")}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13.5px] text-ink-2">
            <IconPin size={15} className="shrink-0 text-muted" />
            <span>
              {region}
              <span className="ml-1.5 text-faint" aria-hidden>·</span>
            </span>
            <span className="whitespace-nowrap">
              <span className="tabular font-semibold text-ink" title={amountLabel}>
                {amount !== null ? fmtSom(amount) : "—"}
              </span>
              <span className="ml-1.5 text-faint" aria-hidden>·</span>
            </span>
            <span className="whitespace-nowrap">
              {n} {tr("ishtirokchi")}
            </span>
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
            <IconBuilding size={15} className="shrink-0" />
            <span className="truncate" title={clean(d.customer)}>
              <span lang="uz">{clean(d.customer)}</span>
            </span>
          </div>
          {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
        </div>
        {actions}
      </div>
    </GlassCard>
  );
}

/* ---------------- 2. Mobile sticky decision bar (3 decisions; each opens the reason sheet) ---------------- */
export const DECISION_LABEL = {
  investigate: "Tekshiruvga yuborish",
  info_request: "Qo‘shimcha ma’lumot so‘rash",
  dismiss: "Yopish",
} as const;

export function StickyDecisionBar({
  onInvestigate,
  onInfo,
  onDismiss,
  busy,
}: {
  onInvestigate: () => void;
  onInfo: () => void;
  onDismiss: () => void;
  busy: boolean;
}) {
  const sec =
    "inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white bg-white/85 px-3 text-[14px] font-bold text-ink shadow-[0_4px_14px_-8px_rgba(25,45,110,0.35)] transition-all active:translate-y-px disabled:pointer-events-none disabled:opacity-50";
  return (
    <div className="no-print glass-strong fixed inset-x-3 bottom-3 z-40 flex flex-col gap-2 !rounded-[22px] p-2 lg:hidden" style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
      <button
        type="button"
        onClick={onInvestigate}
        disabled={busy}
        className="inline-flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-b from-risk-high to-risk-high px-3 text-[15px] font-bold text-white shadow-[0_10px_22px_-10px_color-mix(in_srgb,var(--risk-high)_65%,transparent),inset_0_1px_0_rgba(255,255,255,0.25)] transition-all active:translate-y-px disabled:pointer-events-none disabled:opacity-50"
      >
        <IconShield size={18} /> {tr(DECISION_LABEL.investigate)}
      </button>
      <div className="flex gap-2">
        <button type="button" onClick={onInfo} disabled={busy} className={`${sec} min-w-0 flex-1 !px-2.5 !text-[13.5px]`}>
          <IconInfo size={16} className="shrink-0 text-primary" /> <span className="truncate">{tr(DECISION_LABEL.info_request)}</span>
        </button>
        <button type="button" onClick={onDismiss} disabled={busy} className={`${sec} w-[96px] shrink-0`}>
          <IconX size={16} className="text-primary" /> {tr(DECISION_LABEL.dismiss)}
        </button>
      </div>
    </div>
  );
}

/** Red primary action (same look as the sticky bar) for the desktop header. */
export const redBtn =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-b from-risk-high to-risk-high px-4 font-semibold text-white shadow-[0_10px_22px_-10px_color-mix(in_srgb,var(--risk-high)_65%,transparent),inset_0_1px_0_rgba(255,255,255,0.25)] transition-all hover:brightness-105 active:translate-y-px disabled:pointer-events-none disabled:opacity-50";

