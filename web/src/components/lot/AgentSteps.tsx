import { Link } from "react-router";
import { useAsync } from "../../lib/useAsync";
import { maskText, useMask } from "../../lib/mask";
import { uz } from "../../lib/format";
import { tr } from "../../lib/i18n";
import { cx, GlassCard } from "../ui";
import { AgentGlyph } from "../AgentChip";
import { IconArrowRight } from "../Icons";
import { getAgentReplay } from "../risk/riskApi";

/* Agent step status, shared by the Agent jurnali page and the lot page. */

export type StepStatus = "done" | "missing" | "error" | "skipped";

/** One of four plain statuses instead of a green tick everywhere. */
export const STEP_STATUS: Record<StepStatus, { label: string; tile: string; chip: string; text: string }> = {
  done: { label: "Bajarildi", tile: "bg-[#e2f5f2] text-[#16857b] ring-risk-low/30", chip: "bg-[#e2f5f2] text-[#11665e]", text: "text-ink-2" },
  missing: { label: "Ma’lumot yetishmadi", tile: "bg-risk-med-soft text-risk-mid-ink ring-risk-med/35", chip: "bg-risk-med-soft text-risk-mid-ink", text: "text-ink-2" },
  error: { label: "Xato", tile: "bg-risk-high-soft text-risk-high-ink ring-risk-high/35", chip: "bg-risk-high-soft text-risk-high-ink", text: "text-risk-high-ink" },
  skipped: { label: "O‘tkazib yuborildi", tile: "bg-[#eef1f7] text-[#5b6785] ring-[#9aa6c2]/30", chip: "bg-[#eef1f7] text-[#4a5675]", text: "text-muted" },
};

/** Missing data (a firm not loaded, no 2nd-place firm, nothing found) vs a rule-based skip (e.g. sole trader). */
const MISSING_RX = /yuklanmagan|topilmadi|aniqlanmadi|ma[’'‘ʻ]lumot yo[’'‘ʻ]q|javob bermadi|olinmadi|o[’'‘ʻ]qilmadi|yo[’'‘ʻ]q yoki/i;

export function stepStatus(ev: { status: string; message_uz?: string | null }): StepStatus {
  if (ev.status === "ok") return "done";
  if (ev.status === "error") return "error";
  return MISSING_RX.test(ev.message_uz ?? "") ? "missing" : "skipped";
}

/** Agent messages use the old word for the 2nd-place firm: show the current one. */
export function fixAgentWording(s: string): string {
  return s
    .replace(/[Zz]a[hx]ira\s+g[’'‘ʻ]olib(ni|ning|ga|da|lar)?/g, (_m, suf: string | undefined) => `2-o‘rindagi firma${suf ?? ""}`)
    .replace(/g[’'‘ʻ]olib\s*[-–]\s*[Zz]a[hx]ira/g, "g‘olib – 2-o‘rindagi firma")
    .replace(/[Zz]a[hx]ira/g, "2-o‘rindagi firma");
}

const STEP_LABEL: Record<string, string> = {
  watch: "Kuzatish",
  read: "Bayonnomani o‘qish",
  lookup: "Reestrdan qidirish",
  compare: "Solishtirish",
  score: "Baholash",
  queue: "Navbat qarori",
};
const STIR_RX = /(?<!\d)\d{9}(?!\d)/g;
const hhmmss = (ts: string) => (ts && ts.length >= 19 ? ts.slice(11, 19) : ts || "—");

export function StepStatusChip({ s }: { s: StepStatus }) {
  return <span className={cx("inline-flex whitespace-nowrap rounded-full px-2 py-[2px] text-[11.5px] font-semibold leading-none", STEP_STATUS[s].chip)}>{tr(STEP_STATUS[s].label)}</span>;
}

/** Lot page: "Shu lotning agent qadamlari" — rendered only when the agent feed has events for this lot. */
export function LotAgentSteps({ lotId }: { lotId: string }) {
  const masked = useMask();
  const { data } = useAsync(() => getAgentReplay(), []);
  const evs = (data ?? []).filter((e) => e.lot === lotId);
  if (!evs.length) return null;
  const text = (s: string | null | undefined) => {
    const t = maskText(fixAgentWording(uz(s ?? "")));
    return masked ? t.replace(STIR_RX, "•••") : t;
  };
  return (
    <GlassCard className="no-print p-4 sm:p-5" aria-labelledby="lot-agent-steps">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="lot-agent-steps" className="flex items-center gap-2 font-display text-[17px] font-bold text-ink">
          <span className="grid size-8 place-items-center rounded-xl bg-[#efe9ff] text-[#4b2fb8]">
            <AgentGlyph size={16} />
          </span>
          {tr("Shu lotning agent qadamlari")}
          <span className="text-[13px] font-semibold text-faint tabular">
            {evs.length} {tr("qadam")}
          </span>
        </h2>
        <Link to="/agent" className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline">
          {tr("Agent jurnali")} <IconArrowRight size={13} />
        </Link>
      </div>
      <ol className="mt-3 flex flex-col divide-y divide-[#e8edf6] rounded-2xl border border-white bg-white/55">
        {evs.map((e) => {
          const s = stepStatus(e);
          return (
            <li key={e.seq} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-start sm:gap-3 sm:px-4">
              <div className="flex shrink-0 items-center gap-2 sm:w-[260px]">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-faint">{tr(STEP_LABEL[e.step] ?? e.step)}</span>
                <StepStatusChip s={s} />
                <span className="ml-auto text-[11.5px] tabular text-faint sm:hidden">{hhmmss(e.ts)}</span>
              </div>
              <p className={cx("min-w-0 flex-1 text-[13.5px] leading-snug", STEP_STATUS[s].text)} lang="uz">
                {e.message_uz ? text(e.message_uz) : tr("(matn maxfiylik sababli olib tashlangan)")}
              </p>
              <span className="hidden shrink-0 text-[11.5px] tabular text-faint sm:block">{hhmmss(e.ts)}</span>
            </li>
          );
        })}
      </ol>
    </GlassCard>
  );
}
