import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useRole } from "../context/RoleContext";
import { useAsync } from "../lib/useAsync";
import { useMask } from "../lib/mask";
import { tr } from "../lib/i18n";
import { clean, fmtInt, fmtSom, isCyrillic, uz } from "../lib/format";
import { Button, ButtonLink, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { AgentGlyph } from "../components/AgentChip";
import { IconArrowRight, IconChart, IconDoc, IconExternal, IconLink, IconList, IconPlay, IconRefresh, IconSearch } from "../components/Icons";
import { fixAgentWording, STEP_STATUS, stepStatus, StepStatusChip, type StepStatus } from "../components/lot/AgentSteps";

/* ---------------- API types (API_CONTRACT.md §14) ---------------- */
type Step = "watch" | "read" | "lookup" | "compare" | "score" | "queue";
type EvStatus = "ok" | "skipped" | "error";
interface AgentEvent {
  seq: number;
  ts: string;
  run_id: string;
  lot: string | null;
  step: Step;
  status: EvStatus;
  message_uz: string | null;
  details: Record<string, unknown>;
  mode: string;
}
interface AgentFeed {
  meta: { generated_at?: string; run_id?: string; credit?: string; note?: string; privacy?: { dropped_fields: number; aliased_names: number } };
  mode: string;
  source: "live" | "cache" | "bundled" | string;
  fetched_at: string | null;
  summary: { lots_checked: number; links_found: number; recommended: number; queued: number };
  known_lots: string[];
  events: AgentEvent[];
}
interface AgentSignal {
  code: string;
  text_uz: string | null;
  our_code: string | null;
  our_label: string | null;
}
interface AgentCase {
  lot_id: string;
  trade_id: number;
  title: string;
  customer: string | null;
  amount_som: number;
  status: string;
  registry_status: string;
  winner_stir: string | null;
  reserve_stir: string | null;
  evidence_uz: string[];
  checks_uz: string[];
  source_urls: string[];
  processed_at: string;
  signals: AgentSignal[];
  score: number;
  /** score shown in the queue and on the lot page (same rule); absent on older payloads */
  lot_score?: number;
  agent_score: number | null;
  registry_link: boolean;
  registry_note_uz: string | null;
  registry_hits_uz: string[];
  in_our_data: boolean;
}
interface AgentCases {
  cases: AgentCase[];
  score_rule?: string;
}

class Offline extends Error {}
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (res.status === 204 || res.headers.get("x-risk-offline")) throw new Offline(tr("API ulanmagan: backend ishga tushirilmagan."));
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  if (!(res.headers.get("content-type") ?? "").includes("json")) throw new Offline(tr("API ulanmagan: backend ishga tushirilmagan."));
  return (await res.json()) as T;
}
const loadAll = () => Promise.all([getJson<AgentFeed>("/api/agent/feed?role=inspector"), getJson<AgentCases>("/api/agent/cases?role=inspector")]);

/* ---------------- step / status visuals ---------------- */
function EyeGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </svg>
  );
}
const STEP: Record<Step, { label: string; icon: (p: { size?: number }) => ReactNode }> = {
  watch: { label: "Kuzatish", icon: EyeGlyph },
  read: { label: "Bayonnomani o‘qish", icon: IconDoc },
  lookup: { label: "Reestrdan qidirish", icon: IconSearch },
  compare: { label: "Solishtirish", icon: IconLink },
  score: { label: "Baholash", icon: IconChart },
  queue: { label: "Navbat qarori", icon: IconList },
};
const SOURCE: Record<string, string> = {
  live: "jonli manba (5 daqiqada yangilanadi)",
  cache: "keshdagi nusxa (manba javob bermadi)",
  bundled: "repodagi nusxa (internetsiz)",
};

const STIR_RX = /(?<!\d)\d{9}(?!\d)/g;
const hhmmss = (ts: string) => (ts && ts.length >= 19 ? ts.slice(11, 19) : ts || "—");

function usePrefersReducedMotion() {
  const q = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const f = () => setReduced(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return reduced;
}

/* ---------------- page ---------------- */
export default function AgentJurnal() {
  const { apiRole: role } = useRole();
  if (role !== "inspector")
    return (
      <GlassCard className="mx-auto mt-2 max-w-xl">
        <EmptyState
          title={tr("Bu bo‘lim faqat Qo‘mita inspektori uchun")}
          hint={tr("Komissiya a’zosi faqat o‘z lotidagi ochiq faktlarni ko‘radi.")}
          action={<ButtonLink to="/navbat">{tr("Lotlarimga o‘tish")}</ButtonLink>}
        />
      </GlassCard>
    );
  return <AgentJurnalInspector />;
}

type Filter = "all" | "recommended" | "links";
interface LotGroup {
  lot: string;
  events: AgentEvent[];
  firstRank: number;
}

function AgentJurnalInspector() {
  const { data, loading, error, reload } = useAsync(loadAll, []);
  const masked = useMask();
  const reduced = usePrefersReducedMotion();
  const [filter, setFilter] = useState<Filter>("all");
  const feed = data?.[0];
  const cases = data?.[1];

  // chronological order (agent's own sequence), replay reveals in this order
  const ordered = useMemo(() => [...(feed?.events ?? [])].sort((a, b) => a.seq - b.seq), [feed]);
  const rank = useMemo(() => new Map(ordered.map((e, i) => [e.seq, i])), [ordered]);
  const byLot = useMemo(() => new Map((cases?.cases ?? []).map((c) => [c.lot_id, c])), [cases]);
  const known = useMemo(() => new Set(feed?.known_lots ?? []), [feed]);
  const { runEvents, groups } = useMemo(() => {
    const run: AgentEvent[] = [];
    const g = new Map<string, LotGroup>();
    ordered.forEach((e, i) => {
      if (!e.lot) return void run.push(e);
      const x = g.get(e.lot) ?? { lot: e.lot, events: [], firstRank: i };
      x.events.push(e);
      g.set(e.lot, x);
    });
    return { runEvents: run, groups: [...g.values()].sort((a, b) => a.firstRank - b.firstRank) };
  }, [ordered]);

  /* ---- replay ---- */
  const total = ordered.length;
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    setPlaying(false);
  }, []);
  const play = useCallback(() => {
    stop();
    if (reduced || total === 0) {
      setShown(total);
      return;
    }
    setShown(0);
    setPlaying(true);
    const step = Math.max(1, Math.round(total / 220)); // ~9 s whatever the run size
    timer.current = window.setInterval(() => {
      setShown((s) => {
        const n = Math.min(total, s + step);
        if (n >= total) {
          if (timer.current !== null) window.clearInterval(timer.current);
          timer.current = null;
          setPlaying(false);
        }
        return n;
      });
    }, 40);
  }, [reduced, total, stop]);
  useEffect(() => {
    if (feed) play();
    return stop;
  }, [feed, play, stop]);
  const visible = (e: AgentEvent) => (rank.get(e.seq) ?? 0) < shown;

  const counts = useMemo(
    () => ({
      all: groups.length,
      recommended: groups.filter((g) => byLot.get(g.lot)?.status === "agent_recommended").length,
      links: groups.filter((g) => byLot.get(g.lot)?.registry_link).length,
    }),
    [groups, byLot],
  );
  const filtered = groups.filter((g) => {
    const c = byLot.get(g.lot);
    if (filter === "recommended") return c?.status === "agent_recommended";
    if (filter === "links") return !!c?.registry_link;
    return true;
  });
  const replay = feed?.mode === "replay";
  const credit = feed?.meta.credit || "Risk AI agent: NeoTech";
  const text = (s: string | null | undefined) => {
    const t = fixAgentWording(uz(s ?? ""));
    return masked ? t.replace(STIR_RX, "•••") : t;
  };
  const stepCounts = useMemo(() => {
    const c: Record<StepStatus, number> = { done: 0, missing: 0, error: 0, skipped: 0 };
    ordered.forEach((e) => c[stepStatus(e)]++);
    return c;
  }, [ordered]);
  const startEv = runEvents.find((e) => e.step === "watch");
  const endEv = [...runEvents].reverse().find((e) => e.step === "queue");

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-display text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[30px]">
            {replay ? tr("Agent jurnali — qayta o‘ynatish rejimi (keshdagi lotlar)") : tr("Agent jurnali")}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14.5px] text-ink-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#4b2fb8]">
              <AgentGlyph size={15} /> {credit}
            </span>
            {feed && (
              <span className="text-muted">
                · {tr(SOURCE[feed.source] ?? feed.source)}
                {feed.meta.generated_at && <> · {tr("ishga tushgan")} {feed.meta.generated_at.slice(0, 10)} {hhmmss(feed.meta.generated_at)}</>}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {!reduced && (
            <Button variant="secondary" onClick={play} disabled={!feed || total === 0} aria-label={tr("Agent ishini qayta o‘ynatish")}>
              <IconPlay size={15} /> {playing ? tr("Boshidan") : tr("Qayta o‘ynatish")}
            </Button>
          )}
          <Button variant="ghost" onClick={reload} disabled={loading}>
            <IconRefresh size={15} /> {tr("Yangilash")}
          </Button>
        </div>
      </header>

      {error && !data ? (
        <GlassCard>
          <ErrorState message={error.message} onRetry={reload} />
        </GlassCard>
      ) : !data ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="skeleton h-[104px] !rounded-[22px]" />
            ))}
          </div>
          <SkeletonRows n={4} h={120} />
        </>
      ) : (
        <>
          {/* run summary */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label={tr("Agent ishining natijasi")}>
            <SummaryCard label={tr("Tekshirilgan lotlar")} value={feed!.summary.lots_checked} hint={tr("bayonnomasi chiqqan, keshdagi lotlar")} />
            <SummaryCard label={tr("Reestr bog‘lanishi topildi")} value={feed!.summary.links_found} hint={tr("g‘olib va 2-o‘rindagi firma orginfo.uz da bog‘liq")} accent="#1fae74" />
            <SummaryCard
              label={tr("Tekshiruvga tavsiya")}
              value={feed!.summary.recommended}
              hint={tr("navbatda “Agent” belgisi bilan")}
              accent="#7c5cf0"
              action={
                <Link to="/navbat" className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline">
                  {tr("Navbatga")} <IconArrowRight size={13} />
                </Link>
              }
            />
          </section>

          {/* progress + filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div role="tablist" aria-label={tr("Lotlar filtri")} className="flex w-full gap-1 rounded-2xl border border-white bg-white/60 p-1 sm:w-fit">
              {(
                [
                  ["all", tr("Hammasi")],
                  ["recommended", tr("Tavsiya")],
                  ["links", tr("Bog‘lanish")],
                ] as [Filter, string][]
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={cx(
                    "flex-1 whitespace-nowrap rounded-xl px-3 py-2 text-[13.5px] font-semibold transition-colors sm:flex-none",
                    filter === k ? "bg-white text-ink shadow-[0_4px_12px_-8px_rgba(25,45,110,0.5)]" : "text-muted hover:text-ink",
                  )}
                >
                  {l} <span className="tabular text-faint">{fmtInt(counts[k])}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 text-[13px] text-muted" aria-live="polite">
              <div className="h-1.5 w-36 overflow-hidden rounded-full bg-white/80" aria-hidden>
                <div className="h-full rounded-full bg-gradient-to-r from-[#7c5cf0] to-[#3a75ff]" style={{ width: `${total ? (shown / total) * 100 : 0}%` }} />
              </div>
              <span className="tabular">
                {fmtInt(shown)} / {fmtInt(total)} {tr("qadam")}
              </span>
              {playing && (
                <button type="button" onClick={() => (stop(), setShown(total))} className="font-semibold text-primary hover:underline">
                  {tr("Hammasini ko‘rsatish")}
                </button>
              )}
            </div>
          </div>

          {/* step status legend: four plain statuses with counts */}
          {total > 0 && (
            <div className="-mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted" aria-label={tr("Qadamlar holati")}>
              <span className="mr-0.5 font-semibold">{tr("Qadamlar holati")}:</span>
              {(["done", "missing", "error", "skipped"] as StepStatus[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <StepStatusChip s={k} />
                  <span className="tabular">
                    {fmtInt(stepCounts[k])} {tr("ta")}
                  </span>
                </span>
              ))}
            </div>
          )}

          {/* timeline */}
          {total === 0 ? (
            <GlassCard>
              <EmptyState title={tr("Agent hali ishlamagan")} hint={tr("NeoTech agentining jurnali bo‘sh. Keyinroq yangilang.")} action={<Button variant="secondary" onClick={reload}>{tr("Yangilash")}</Button>} />
            </GlassCard>
          ) : (
            <ol className="flex flex-col gap-3" aria-label={tr("Agent qadamlari, lotlar bo‘yicha")}>
              {startEv && visible(startEv) && <RunRow ev={startEv} text={text} />}
              {filtered.map((g) => {
                const evs = g.events.filter(visible);
                if (!evs.length) return null;
                return <LotCard key={g.lot} group={g} evs={evs} c={byLot.get(g.lot)} known={known.has(g.lot)} masked={masked} text={text} />;
              })}
              {filtered.length === 0 && (
                <li>
                  <GlassCard>
                    <EmptyState title={tr("Bu filtrda lot yo‘q")} action={<Button variant="secondary" onClick={() => setFilter("all")}>{tr("Hammasini ko‘rsatish")}</Button>} />
                  </GlassCard>
                </li>
              )}
              {endEv && visible(endEv) && <RunRow ev={endEv} text={text} />}
            </ol>
          )}

          <p className="text-[12.5px] leading-relaxed text-muted">
            {tr("Bu signal, ayblov emas. Yakuniy qarorni inson qabul qiladi.")}{" "}
            {tr("Navbatdagi ball bizning qoida bilan qayta hisoblangan (reestr bog‘lanishi = 30); agent balli alohida ko‘rsatiladi.")}{" "}
            {tr("Shaxs ma’lumoti yo‘q: yakka tadbirkorlar faqat taxallus bilan.")}
          </p>
        </>
      )}
    </div>
  );
}

/* ---------------- parts ---------------- */
function SummaryCard({ label, value, hint, accent = "#1d5cff", action }: { label: string; value: number; hint: string; accent?: string; action?: ReactNode }) {
  return (
    <GlassCard className="flex flex-col gap-1 px-5 py-4">
      <div className="text-[13px] font-semibold text-muted">{label}</div>
      <div className="font-display text-[32px] font-extrabold leading-none tabular" style={{ color: accent }}>
        {fmtInt(value)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
        <span>{hint}</span>
        {action}
      </div>
    </GlassCard>
  );
}

function StepTile({ ev, st }: { ev: AgentEvent; st: StepStatus }) {
  const I = STEP[ev.step]?.icon ?? IconDoc;
  return (
    <span className={cx("relative z-[1] grid size-7 shrink-0 place-items-center rounded-full ring-1", STEP_STATUS[st].tile)} title={`${tr(STEP[ev.step]?.label ?? ev.step)}: ${tr(STEP_STATUS[st].label)}`}>
      <I size={14} />
    </span>
  );
}

function EventLine({ ev, text }: { ev: AgentEvent; text: (s: string | null | undefined) => string }) {
  const s = stepStatus(ev);
  return (
    <li className="fade-up relative flex items-start gap-3 py-1.5">
      <StepTile ev={ev} st={s} />
      <div className="min-w-0 flex-1 pt-[3px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-[12px] font-semibold uppercase tracking-wide text-faint">{tr(STEP[ev.step]?.label ?? ev.step)}</span>
          <StepStatusChip s={s} />
          <span className="ml-auto text-[11.5px] tabular text-faint">{hhmmss(ev.ts)}</span>
        </div>
        <p className={cx("text-[13.5px] leading-snug", STEP_STATUS[s].text)} lang="uz">
          {ev.message_uz ? text(ev.message_uz) : tr("(matn maxfiylik sababli olib tashlangan)")}
        </p>
      </div>
    </li>
  );
}

function RunRow({ ev, text }: { ev: AgentEvent; text: (s: string | null | undefined) => string }) {
  return (
    <li className="fade-up glass flex items-center gap-3 !rounded-[18px] px-4 py-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#efe9ff] text-[#4b2fb8]">
        <AgentGlyph size={16} />
      </span>
      <p className="min-w-0 flex-1 text-[14px] font-semibold text-ink" lang="uz">
        {text(ev.message_uz)}
      </p>
      <span className="shrink-0 text-[12px] tabular text-faint">{hhmmss(ev.ts)}</span>
    </li>
  );
}

function LotCard({ group, evs, c, known, masked, text }: { group: LotGroup; evs: AgentEvent[]; c?: AgentCase; known: boolean; masked: boolean; text: (s: string | null | undefined) => string }) {
  const title = clean(c?.title) || `Lot ${group.lot}`;
  const rec = c?.status === "agent_recommended";
  const inOurs = known || !!c?.in_our_data;
  const href = `/lot/${encodeURIComponent(group.lot)}`;
  const done = evs.length === group.events.length;
  return (
    <li className="fade-up glass flex flex-col gap-3 px-4 py-4 sm:px-5">
      {/* header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {c && (
              <span className={cx("inline-flex rounded-full px-2 py-[3px] text-[11.5px] font-semibold leading-none", rec ? "bg-[#efe9ff] text-[#4b2fb8]" : "bg-[#eef1f7] text-ink-2")}>
                {rec ? tr("Tekshiruvga tavsiya") : tr("Kuzatuvda")}
              </span>
            )}
            {c?.registry_link && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#e3f6ee] px-2 py-[3px] text-[11.5px] font-semibold leading-none text-[#11734c]">
                <IconLink size={11} /> {tr("Reestr bog‘lanishi")}
                {c.registry_hits_uz.length > 0 && <>: {c.registry_hits_uz.join(", ")}</>}
              </span>
            )}
            {c?.registry_note_uz && <span className="inline-flex rounded-full bg-[#fff6e6] px-2 py-[3px] text-[11.5px] font-semibold leading-none text-[#8a5300]">{c.registry_note_uz}</span>}
          </div>
          <h2 className="mt-1.5 line-clamp-2 text-[15px] font-bold leading-snug text-ink" title={title} lang={isCyrillic(title) ? "uz-Cyrl" : "uz"}>
            {title}
          </h2>
          <div className="mt-0.5 text-[13px] leading-snug text-muted">
            {c?.customer && (
              <>
                <span lang="uz">{clean(c.customer)}</span> ·{" "}
              </>
            )}
            {c && <span className="tabular font-semibold text-ink-2">{fmtSom(c.amount_som)}</span>} · <span className="tabular">lot {group.lot}</span>
          </div>
          {c && <Parties c={c} masked={masked} />}
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end">
          {c && (
            <div className="text-[12.5px] leading-tight text-muted sm:text-right">
              <div title={tr("Navbat va lot sahifasidagi ball: bizning signallar + agent signallari, bizning og‘irliklar bilan")}>
                {tr("Bizning qoida")} <b className="font-display text-[17px] tabular text-ink">{c.lot_score ?? c.score}</b>
              </div>
              <div>
                {tr("agent balli")} <span className="tabular">{c.agent_score ?? "—"}</span>
              </div>
            </div>
          )}
          {inOurs && (
            <ButtonLink to={href} variant="secondary" className="ml-auto h-9 px-3 text-[13px] sm:ml-0" aria-label={`${tr("Lot sahifasi")}: ${title}`}>
              {tr("Lot sahifasi")} <IconArrowRight size={14} />
            </ButtonLink>
          )}
        </div>
      </div>

      {/* steps */}
      <ol className="relative flex flex-col before:absolute before:bottom-3 before:left-[13px] before:top-3 before:w-px before:bg-[#dbe3f2]" aria-label={tr("Agent qadamlari")}>
        {evs.map((e) => (
          <EventLine key={e.seq} ev={e} text={text} />
        ))}
      </ol>

      {/* evidence: full card when the lot is not in our data, otherwise collapsible */}
      {done && c && (c.evidence_uz.length > 0 || c.checks_uz.length > 0 || c.source_urls.length > 0) &&
        (inOurs ? (
          <details className="group rounded-2xl border border-white/80 bg-white/50 px-4 py-2.5">
            <summary className="cursor-pointer list-none text-[13px] font-semibold text-primary marker:hidden">
              <span className="group-open:hidden">{tr("Agent dalillarini ko‘rsatish")}</span>
              <span className="hidden group-open:inline">{tr("Agent dalillarini yashirish")}</span>
            </summary>
            <Evidence c={c} masked={masked} text={text} />
          </details>
        ) : (
          <div className="rounded-2xl border border-white/80 bg-white/60 px-4 py-3">
            <div className="text-[12px] font-semibold uppercase tracking-wide text-faint">{tr("Agent dalillari (lot bizning ma’lumotda yo‘q)")}</div>
            <Evidence c={c} masked={masked} text={text} />
          </div>
        ))}
    </li>
  );
}

function Parties({ c, masked }: { c: AgentCase; masked: boolean }) {
  if (!c.winner_stir && !c.reserve_stir) return null;
  const one = (label: string, stir: string | null, alias: string) =>
    stir ? (
      <span>
        {label}: <span className="font-semibold text-ink-2">{masked ? alias : `STIR ${stir}`}</span>
      </span>
    ) : null;
  return (
    <div className="mt-1 flex flex-wrap gap-x-3 text-[12.5px] text-muted">
      {one(tr("G‘olib"), c.winner_stir, "Firma A")}
      {one(tr("2-o‘rindagi firma"), c.reserve_stir, "Firma B")}
    </div>
  );
}

function Evidence({ c, masked, text }: { c: AgentCase; masked: boolean; text: (s: string | null | undefined) => string }) {
  const mapped = c.signals.filter((s) => s.our_label);
  return (
    <div className="mt-2 grid gap-3 text-[13px] leading-snug sm:grid-cols-2">
      {c.evidence_uz.length > 0 && (
        <div>
          <div className="mb-1 font-semibold text-ink">{tr("Dalillar")}</div>
          <ul className="list-disc space-y-1 pl-4 text-ink-2" lang="uz">
            {c.evidence_uz.map((t, i) => (
              <li key={i}>{text(t)}</li>
            ))}
          </ul>
        </div>
      )}
      {c.checks_uz.length > 0 && (
        <div>
          <div className="mb-1 font-semibold text-ink">{tr("Nimani tekshirish kerak")}</div>
          <ul className="list-disc space-y-1 pl-4 text-ink-2" lang="uz">
            {c.checks_uz.map((t, i) => (
              <li key={i}>{text(t)}</li>
            ))}
          </ul>
        </div>
      )}
      {mapped.length > 0 && (
        <div className="text-[12.5px] text-muted sm:col-span-2">
          {tr("Bizning signallarga moslik:")} {mapped.map((s) => `${s.code} → ${s.our_label}`).join("; ")}
        </div>
      )}
      {c.source_urls.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 sm:col-span-2">
          {c.source_urls.map((u, i) => {
            const host = (() => {
              try {
                return new URL(u).hostname.replace(/^www\./, "");
              } catch {
                return u;
              }
            })();
            const hidesStir = masked && /\d{9}/.test(u);
            return hidesStir ? (
              <span key={i} className="text-[12.5px] text-muted">
                {host} ({tr("STIR yashirilgan")})
              </span>
            ) : (
              <a key={i} href={u} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
                {host} <IconExternal size={12} />
                <span className="sr-only">({tr("yangi oynada")})</span>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
