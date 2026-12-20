import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { useAsync } from "../lib/useAsync";
import { maskText, useMask } from "../lib/mask";
import { regionShort } from "../lib/regions";
import { getOverview } from "../api";
import { tr } from "../lib/i18n";
import { cx, EmptyState, ErrorState, SkeletonRows } from "../components/ui";
import { IconArrowRight, IconX } from "../components/Icons";
import Home from "./Home";
import { RiskHero } from "../components/risk/RiskHero";
import { MethodologyDialog } from "../components/MethodologyDialog";
import { AgentTicker } from "../components/risk/AgentTicker";
import { DataFlowSection } from "../components/DataFlow";
import { RiskGlowMap, riskBuckets } from "../components/risk/RiskGlowMap";
import { RiskCard } from "../components/risk/RiskCard";
import { RiskDrawer } from "../components/risk/RiskDrawer";
import { BAND_META, pointsBand } from "../components/PointsPill";
import { getRisks, type RiskLot } from "../components/risk/riskApi";
import { RIcon } from "../components/risk/RiskIcons";
import { TeamSection } from "../components/TeamSection";

/** "/" — inspector: the proven methods end to end; commission keeps its own home. */
export default function RisksIndex() {
  const { role } = useRole();
  const loc = useLocation();
  // old deep link (/#faktlar) now lives on /umumiy
  if (role !== "commission" && loc.hash === "#faktlar") return <Navigate to={`/umumiy${loc.hash}`} replace />;
  return role === "commission" ? <Home /> : <Risks />;
}

/** The home list is a short "start here" list: top N by points (the full list lives on /navbat). */
const TOP_N = 5;

/* traffic-light filter by the open points band (api/points.py): ≥40 red, 25–39 amber, 20–24 green */
type Filter = "all" | "review" | "queue" | "watch";
const pass = (l: RiskLot, f: Filter) => f === "all" || pointsBand(l.points_total) === f;
const byPoints = (a: RiskLot, b: RiskLot) => (b.points_total ?? 0) - (a.points_total ?? 0) || (b.amount_som ?? 0) - (a.amount_som ?? 0);

function Risks() {
  const masked = useMask();
  const loc = useLocation();
  const { data, loading, error, reload } = useAsync(() => getRisks(masked), [masked]);
  const ov = useAsync(() => getOverview("inspector"), []);
  const [params, setParams] = useSearchParams();
  const open = params.get("lot");
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [methodOpen, setMethodOpen] = useState(false);
  const [region, setRegion] = useState<string | null>(null);
  const cardRefs = useRef(new Map<string, HTMLLIElement>());

  const byFilter = useMemo(() => (data?.lots ?? []).filter((l) => pass(l, filter)).sort(byPoints), [data, filter]);
  const lots = useMemo(() => byFilter.filter((l) => !region || l.region === region), [byFilter, region]);
  const count = useCallback((f: Filter) => (data?.lots ?? []).filter((l) => pass(l, f)).length, [data]);
  const active = hover ?? picked ?? open;

  useEffect(() => {
    if (loc.hash !== "#malumot-oqimi" && loc.hash !== "#jamoa") return;
    const t = window.setTimeout(() => document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" }), 600);
    return () => window.clearTimeout(t);
  }, [loc.hash]);

  const openLot = useCallback(
    (id: string) => {
      setPicked(id);
      const next = new URLSearchParams(params);
      next.set("lot", id);
      setParams(next);
    },
    [params, setParams],
  );
  const close = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("lot");
    setParams(next);
  }, [params, setParams]);
  const pickFromMap = useCallback(
    (id: string) => {
      window.setTimeout(() => cardRefs.current.get(id)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30);
      openLot(id);
    },
    [openLot],
  );
  // a list item click highlights its dot on the map (the card then offers "Qisqa kartochka" / "Lot sahifasi")
  const pickFromList = useCallback((id: string) => setPicked((p) => (p === id ? null : id)), []);
  // a card highlighted from the map scrolls into view inside the (desktop) list
  useEffect(() => {
    if (!hover) return;
    const el = cardRefs.current.get(hover);
    const box = el?.closest("[data-risk-list]") as HTMLElement | null;
    if (el && box && box.scrollHeight > box.clientHeight + 4) {
      const top = el.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTo({ top: top - 8, behavior: "smooth" });
    }
  }, [hover]);

  const shown = lots.slice(0, TOP_N);
  const noRegion = byFilter.filter((l) => !l.region).length;
  const buckets = useMemo(() => riskBuckets(byFilter), [byFilter]);
  const chips: { f: Filter; label: string; dot?: string }[] = [
    { f: "all", label: tr("Hammasi") },
    { f: "review", label: `${tr("Qizil")} · ${tr(BAND_META.review.label)} (≥40)`, dot: BAND_META.review.dot },
    { f: "queue", label: `${tr("Sariq")} · ${tr(BAND_META.queue.label)} (25–39)`, dot: BAND_META.queue.dot },
    { f: "watch", label: `${tr("Yashil")} · ${tr(BAND_META.watch.label)} (20–24)`, dot: BAND_META.watch.dot },
  ];

  return (
    <div className="flex flex-col gap-5">
      <RiskHero data={data} loading={loading} onMethod={() => setMethodOpen(true)} />
      <MethodologyDialog open={methodOpen} onClose={() => setMethodOpen(false)} />

      {error && !data && (
        <div className="glass">
          <ErrorState message={error.message} onRetry={reload} />
        </div>
      )}

      {/* filters */}
      <div className="-mx-1 -mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar lg:flex-wrap" role="group" aria-label={tr("Filtr")}>
        {chips.map(({ f, label, dot }) => (
          <FilterChip key={f} on={filter === f} onClick={() => setFilter(filter === f && f !== "all" ? "all" : f)} label={label} dot={dot} n={data ? count(f) : undefined} unit={tr("lot")} />
        ))}
      </div>

      {/* MAP + risk list: the product (60/40) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-5">
        <section aria-labelledby="risk-map-title" className="glass min-w-0 px-3 pb-4 pt-4 sm:px-5">
          <h2 id="risk-map-title" className="flex items-center gap-2 px-1 font-display text-[19px] font-bold tracking-[-0.01em] text-ink sm:text-[21px]">
            <RIcon k="pin" size={20} className="text-primary" />
            {tr("O‘zbekiston bo‘yicha xavfli lotlar")}
          </h2>
          <RiskGlowMap
            regions={ov.data?.regions ?? []}
            arcs={[]}
            lots={byFilter}
            active={active}
            region={region}
            onHover={setHover}
            onPick={pickFromMap}
            onRegion={(c) => setRegion((r) => (r === c ? null : c))}
          />
          <div className="mt-1 flex flex-wrap items-center gap-1.5 px-1 text-[12px] font-medium text-ink-2">
            <LegendPill color="#F61718">{tr("Yuqori (≥ {n} lot)", { n: buckets.hi })}</LegendPill>
            <LegendPill color="#F7F700">{tr("O‘rtacha ({a}–{b})", { a: buckets.mid, b: Math.max(buckets.mid, buckets.hi - 1) })}</LegendPill>
            <LegendPill color="#22C55E">{tr("Past (< {n})", { n: buckets.mid })}</LegendPill>
            <span className="glass-tile ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1"><RIcon k="map" size={13} /> {tr("Jami: {n} ta hudud", { n: buckets.regions })}</span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] text-muted">
            {(["review", "queue", "watch"] as const).map((b) => (
              <span key={b} className="inline-flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-full" style={{ background: BAND_META[b].dot }} /> {tr(BAND_META[b].label)}
              </span>
            ))}
            <span>{tr("Nuqta rangi — lotning xavf darajasi. Raqam — viloyatdagi xavfli lotlar soni (tanlangan rang bo‘yicha).")}</span>
            {noRegion > 0 && <span className="text-faint">{tr("{n} ta lotning viloyati aniqlanmagan.", { n: noRegion })}</span>}
          </div>
        </section>

        <section aria-labelledby="risk-list-title" className="glass flex min-w-0 flex-col px-3 pb-4 pt-4 sm:px-4">
          <div className="px-1">
            <h2 id="risk-list-title" className="flex items-center gap-2 font-display text-[19px] font-bold tracking-[-0.01em] text-ink sm:text-[21px]">
              <RIcon k="alert" size={20} className="text-risk-high" />
              {tr("Eng yuqori ball: top {n}", { n: TOP_N })}
            </h2>
            {data && (
              <p className="mt-0.5 text-[12.5px] text-muted" data-testid="top-count">
                {tr("ball bo‘yicha saralangan · {n} ta xavfli lotdan {k} tasi", { n: lots.length, k: shown.length })}
                {region ? ` · ${regionShort(region)}` : ""}
              </p>
            )}
          </div>
          {region && (
            <button
              type="button"
              onClick={() => setRegion(null)}
              aria-label={tr("Hudud filtrini olib tashlash")}
              className="mx-1 mt-2 inline-flex h-8 w-fit items-center gap-1.5 rounded-full bg-primary px-3 text-[12.5px] font-semibold text-white"
            >
              {tr("Hudud")}: {regionShort(region)} <IconX size={14} />
            </button>
          )}
          <div className="mt-3 min-h-0 flex-1">
            {loading && !data ? (
              <SkeletonRows n={5} h={92} />
            ) : lots.length === 0 ? (
              <EmptyState
                title={region ? tr("Bu hududda xavfli lot yo‘q") : tr("Bu filtr bo‘yicha lot yo‘q")}
                hint={region ? tr("Boshqa hududni tanlang yoki filtrni olib tashlang.") : tr("Boshqa filtrni tanlang.")}
                action={
                  region ? (
                    <button type="button" onClick={() => setRegion(null)} className="glass-tile h-10 rounded-full px-4 text-[13.5px] font-semibold text-primary hover:bg-white">
                      {tr("Hamma hududlar")}
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <ul data-risk-list className="flex flex-col gap-2.5">
                {shown.map((l) => (
                  <RiskCard
                    key={l.lot_id}
                    ref={(el) => {
                      if (el) cardRefs.current.set(l.lot_id, el);
                      else cardRefs.current.delete(l.lot_id);
                    }}
                    lot={l}
                    customer={masked ? maskText(l.customer) : l.customer}
                    active={active === l.lot_id}
                    selected={picked === l.lot_id}
                    onHover={setHover}
                    onPick={pickFromList}
                    onOpen={openLot}
                  />
                ))}
              </ul>
            )}
          </div>
          <Link
            to="/navbat"
            className="glass-tile mt-3 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold text-primary hover:bg-white"
          >
            {tr("Navbatda barchasini ochish")} <IconArrowRight size={15} />
          </Link>
        </section>
      </div>

      {/* data sources: the animated "Ma'lumot oqimi" hub (which sites we take data from) */}
      <div>
        <DataFlowSection />
      </div>

      {/* real agent replay: one compact line under the data-flow hub */}
      <AgentTicker />

      <div className="flex flex-col gap-2 px-1 pb-2 text-[14px] text-ink-2 sm:flex-row sm:items-center sm:justify-between">
        <span>
          {tr("Boshqa signallar (narx, vaqt, ishtirok) —")}{" "}
          <Link to="/navbat" className="font-semibold text-primary hover:underline">
            {tr("Navbat bo‘limida")}
          </Link>
        </span>
      </div>

      <TeamSection />

      {open && <RiskDrawer lotId={open} onClose={close} />}
    </div>
  );
}

function LegendPill({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="glass-tile inline-flex items-center gap-1.5 rounded-full px-2.5 py-1">
      <span className="inline-block size-2.5 rounded-full" style={{ background: color }} />
      {children}
    </span>
  );
}

function FilterChip({ on, onClick, label, n, dot, unit }: { on: boolean; onClick: () => void; label: string; n?: number; dot?: string; unit?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-colors",
        on ? "pill-active" : "glass-tile text-ink-2 hover:bg-white/90",
      )}
    >
      {dot && <span className="size-2 rounded-full" style={{ background: dot }} aria-hidden />}
      {label}
      {n !== undefined && (
        <span className={cx("tabular text-[12px]", on ? "text-white/80" : "text-muted")}>
          {n}
          {unit ? ` ${unit}` : ""}
        </span>
      )}
    </button>
  );
}
