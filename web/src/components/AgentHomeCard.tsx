import { Link } from "react-router";
import { useAsync } from "../lib/useAsync";
import { fmtInt } from "../lib/format";
import { tr } from "../lib/i18n";
import { AgentGlyph } from "./AgentChip";
import { IconArrowRight, IconRefresh } from "./Icons";

/** Subset of GET /api/agent/feed (API_CONTRACT.md §14) the home card needs. Inspector only. */
interface FeedSummary {
  mode: string;
  meta: { credit?: string };
  summary: { lots_checked: number; links_found: number; recommended: number; queued?: number };
}

async function getFeedSummary(): Promise<FeedSummary> {
  const res = await fetch("/api/agent/feed?role=inspector", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (res.status === 204 || res.headers.get("x-risk-offline") || !(res.headers.get("content-type") ?? "").includes("json"))
    throw new Error(tr("API ulanmagan"));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as FeedSummary;
}

/**
 * Compact glass card on Bosh sahifa: what the automatic agent did in its last run, linking to /agent
 * (Agent jurnali has no nav tab on purpose).
 */
export function AgentHomeCard({ className = "" }: { className?: string }) {
  const { data, loading, error, reload } = useAsync(getFeedSummary, []);
  const base = `glass flex min-w-0 items-center gap-3 !rounded-[20px] px-4 py-3 sm:px-5 ${className}`;
  if (loading && !data) return <div className={`skeleton h-[64px] !rounded-[20px] ${className}`} aria-busy="true" aria-label={tr("Yuklanmoqda")} />;
  if (error && !data)
    return (
      <div className={base}>
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#efe9ff] text-[#4b2fb8]">
          <AgentGlyph size={19} />
        </span>
        <p className="min-w-0 flex-1 text-[14px] text-ink-2">{tr("Avtomatik agent jurnali hozir ochilmadi.")}</p>
        <button type="button" onClick={reload} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-semibold text-primary hover:bg-white/70">
          <IconRefresh size={14} /> {tr("Qayta urinish")}
        </button>
      </div>
    );
  if (!data) return null;
  const s = data.summary;
  const replay = data.mode === "replay";
  const credit = data.meta?.credit || "Risk AI agent: NeoTech";
  return (
    <Link
      to="/agent"
      className={`${base} group transition-transform hover:-translate-y-0.5`}
      aria-label={tr("Agent jurnalini ochish: {a} lot tekshirildi, {b} ta reestr bog‘lanishi, {c} ta tavsiya", { a: s.lots_checked, b: s.links_found, c: s.recommended })}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#efe9ff] text-[#4b2fb8]">
        <AgentGlyph size={19} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] leading-snug text-ink">
          <b className="font-semibold">{tr("Avtomatik agent")}:</b> {tr("bugun")} <b className="tabular">{fmtInt(s.lots_checked)}</b> {tr("lot tekshirildi")}
          <span className="text-muted"> · </span>
          <b className="tabular text-[#0f7a4f]">{fmtInt(s.links_found)}</b> {tr("ta reestr bog‘lanishi")}
          <span className="text-muted"> · </span>
          <b className="tabular text-[#4b2fb8]">{fmtInt(s.recommended)}</b> {tr("ta tavsiya")}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted">
          {replay && <span className="rounded-full bg-[#eef1f7] px-2 py-px font-semibold text-ink-2">{tr("qayta o‘ynatish rejimi")}</span>}
          <span>{credit}</span>
        </span>
      </span>
      <IconArrowRight size={18} className="shrink-0 text-primary transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
