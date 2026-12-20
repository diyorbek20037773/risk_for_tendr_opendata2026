import { useRole } from "../context/RoleContext";
import { getOverview, prefetchQueue } from "../api";
import { useEffect, useState } from "react";
import { useAsync } from "../lib/useAsync";
import { fmtDate, fmtInt } from "../lib/format";
import { ButtonLink, EmptyState, ErrorState, GlassCard, KpiCard, KpiGlyph, SkeletonRows } from "../components/ui";
import { MapLegend, UzMap } from "../components/UzMap";
import { TrendChart } from "../components/TrendChart";
import { TopQueueRow } from "../components/QueueRows";
import { DataFlowSection } from "../components/DataFlow";
import { KeyFactsSection } from "../components/KeyFacts";
import { MethodologyDialog } from "../components/MethodologyDialog";
import { RegionPanel } from "../components/RegionPanel";
import { AgentHomeCard } from "../components/AgentHomeCard";
import { TeamSection } from "../components/TeamSection";
import { useLocation } from "react-router";
import { CommissionHome } from "./CommissionHome";
import { IconArrowRight, IconBuilding, IconChart, IconClock, IconShield } from "../components/Icons";
import { tr } from "../lib/i18n";
import { getRoleLots } from "../lib/roleApi";

export default function Home() {
  const { role } = useRole();
  return role === "commission" ? <CommissionHome /> : <InspectorHome />;
}

function InspectorHome() {
  const { data, loading, error, reload } = useAsync(() => getOverview("inspector"), []);
  const { data: riskLots, loading: riskLoading } = useAsync(() => getRoleLots("antimonopoly", { limit: 1, level: "all" }), []);
  const loc = useLocation();
  const [methodOpen, setMethodOpen] = useState(false);
  useEffect(() => {
    const id = loc.hash.slice(1);
    if (id !== "malumot-oqimi" && id !== "faktlar") return;
    // the facts block renders after /api/eda arrives: retry briefly until it exists
    let n = 0;
    const tick = () => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      else if (n++ < 12) t = window.setTimeout(tick, 250);
    };
    let t = window.setTimeout(tick, 350);
    return () => window.clearTimeout(t);
  }, [loc.hash]);
  useEffect(() => {
    if (data) prefetchQueue("inspector"); // after the overview (backend serialises requests); /navbat then opens from cache
  }, [data]);
  // arcs: the map draws time-directed arcs from /api/map/events; overview arcs are only its offline fallback
  const [sel, setSel] = useState<string | null>(null);
  const selStat = sel ? data?.regions.find((r) => r.code === sel) : undefined;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">{tr("Bosh sahifa — Qo‘mita inspektori")}</h1>
      <div className="order-0 -mb-1 lg:hidden">
        <p className="font-display text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-ink">{tr("Davlat xaridlaridagi xavf signallari")}</p>
        <p className="mt-1 text-[15px] text-ink-2">{tr("Ochiq ma’lumotlar asosida davlat xaridlari nazorati")}</p>
      </div>

      <section className="dashboard-hero glass relative isolate order-0 hidden overflow-hidden rounded-[30px] px-8 py-7 lg:block xl:px-10 xl:py-9">
        <div className="relative z-10 max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/90 bg-white/65 px-3 py-1.5 text-[12px] font-semibold text-primary shadow-sm backdrop-blur-xl">
            <span className="size-2 rounded-full bg-primary shadow-[0_0_0_4px_rgba(22,79,168,.12)]" />
            {tr("Ochiq ma’lumotlar")}
          </div>
          <p className="font-display text-[38px] font-bold leading-[1.12] tracking-[-0.035em] text-ink xl:text-[44px]">{tr("Davlat xaridlaridagi xavf signallari")}</p>
          <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-ink-2">{tr("Ochiq ma’lumotlar asosida davlat xaridlari nazorati")}</p>
          <div className="mt-6 flex items-center gap-3">
            <ButtonLink to="/navbat" className="h-11 px-5 shadow-[0_10px_24px_-12px_rgba(22,79,168,.8)]">{tr("Navbatni ochish")} <IconArrowRight size={17} /></ButtonLink>
            {data?.data_as_of && <span className="rounded-full border border-white/80 bg-white/50 px-3.5 py-2 text-[12px] font-medium text-muted backdrop-blur-lg">{tr("Ma’lumot holati: {d}", { d: fmtDate(data.data_as_of) })}</span>}
          </div>
        </div>
        <div className="pointer-events-none absolute bottom-0 right-[8%] top-0 hidden w-[30%] items-center justify-center lg:flex" aria-hidden>
          <div className="relative grid size-44 place-items-center rounded-full border border-white/80 bg-white/35 shadow-[0_25px_70px_-35px_rgba(22,79,168,.55),inset_0_2px_8px_rgba(255,255,255,.9)] backdrop-blur-xl xl:size-52">
            <div className="absolute inset-3 rounded-full border border-white/70" />
            <div className="absolute inset-7 rounded-full border border-primary/10" />
            <span className="grid size-24 place-items-center rounded-[30px] border border-white/90 bg-gradient-to-br from-white to-[#dce9fb] text-primary shadow-[0_14px_34px_-16px_rgba(22,79,168,.6),inset_0_2px_4px_#fff] xl:size-28">
              <IconChart size={44} />
            </span>
            <span className="absolute right-1 top-8 size-3 rounded-full border-2 border-white bg-primary shadow-[0_0_0_6px_rgba(22,79,168,.12)]" />
            <span className="absolute bottom-7 left-2 size-2 rounded-full bg-[#7da7e2] shadow-[0_0_0_5px_rgba(125,167,226,.16)]" />
          </div>
        </div>
      </section>

      {/* Risk levels and total lots come from the role API. */}
      <div className="order-2 grid grid-cols-2 items-stretch gap-3 sm:gap-4 lg:order-1 xl:grid-cols-4 xl:gap-5">
        <KpiCard icon={<span className="grid size-11 place-items-center rounded-[14px] bg-risk-high-soft text-risk-high"><IconShield size={22} /></span>} title={tr("Shoshilinch")} value={riskLots ? fmtInt(riskLots.levels?.high ?? 0) : "?"} sub={tr("Ko‘rish kerak")} sparkColor="#ff5a4f" loading={riskLoading && !riskLots} />
        <KpiCard icon={<span className="grid size-11 place-items-center rounded-[14px] bg-risk-mid-soft text-risk-mid"><IconClock size={22} /></span>} title={tr("Navbatda")} value={riskLots ? fmtInt(riskLots.levels?.medium ?? 0) : "?"} sub={tr("Keyingi ko‘rib chiqish")} sparkColor="#ffb020" loading={riskLoading && !riskLots} />
        <KpiCard icon={<span className="grid size-11 place-items-center rounded-[14px] bg-risk-low-soft text-risk-low"><IconBuilding size={22} /></span>} title={tr("Kuzatuvda")} value={riskLots ? fmtInt(riskLots.levels?.low ?? 0) : "?"} sub={tr("Kuzatib borish")} sparkColor="#2ecc71" loading={riskLoading && !riskLots} />
        <KpiCard icon={<KpiGlyph kind="doc" />} title={tr("Jami lotlar")} value={riskLots ? fmtInt(riskLots.total) : "?"} sub={riskLots?.data_as_of ? tr("Ma’lumot holati: {d}", { d: fmtDate(riskLots.data_as_of) }) : undefined} sparkColor="#4d8dff" loading={riskLoading && !riskLots} />
      </div>

      {error && !data && (
        <GlassCard className="order-1 lg:order-2">
          <ErrorState message={error.message} onRetry={reload} />
        </GlassCard>
      )}

      {/* Map + top 5 */}
      <div className="contents lg:order-3 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-5 xl:grid-cols-[minmax(0,1fr)_350px]">
        <section aria-labelledby="map-title" className="relative order-1 -mx-3 min-w-0 sm:mx-0 lg:order-none">
          <h2 id="map-title" className="sr-only">
            {tr("Viloyatlar xaritasi")}
          </h2>
          <UzMap regions={data?.regions ?? []} arcs={[]} showArcs={false} onSelect={(c) => setSel((s) => (s === c ? null : c))} selected={sel} />
          <div className="mt-1 flex flex-col gap-1.5 px-1 sm:flex-row sm:items-end sm:justify-between">
            <MapLegend regions={data?.regions ?? []} arcCount={0} />
            <div className="shrink-0 text-[10.5px] text-faint">{tr("Chegaralar: geoBoundaries · © OpenStreetMap (ODbL)")}</div>
          </div>
        </section>

        {selStat && data ? (
          <div className="order-2 min-w-0 self-stretch lg:order-none lg:mt-1 lg:self-start">
            <RegionPanel region={selStat} arcs={data.arcs} onClose={() => setSel(null)} />
          </div>
        ) : (
        <GlassCard className="order-3 flex min-w-0 flex-col self-stretch p-5 lg:order-none lg:mt-1 lg:self-start">
          <h2 className="font-display text-[20px] font-bold tracking-[-0.01em] text-ink">{tr("Bugungi navbat — top 5")}</h2>
          <div className="mt-3 flex-1">
            {loading && !data ? (
              <SkeletonRows n={5} h={58} />
            ) : data && data.queue_top.length > 0 ? (
              <>
                <div className="mb-1 grid grid-cols-[18px_minmax(0,1fr)_82px] gap-2 px-1 text-[10px] font-bold uppercase tracking-wide text-faint"><span>№</span><span>{tr("Buyurtmachi")}</span><span className="text-right">{tr("Miqdor / xavf")}</span></div>
                <ol className="divide-y divide-line">{data.queue_top.slice(0, 5).map((q, i) => <TopQueueRow key={q.lot_id} item={q} rank={i + 1} />)}</ol>
              </>
            ) : (
              <EmptyState title={tr("Bugun navbat bo‘sh")} hint={tr("Yangi bayonnomalar chiqqanda lotlar shu yerda paydo bo‘ladi.")} />
            )}
          </div>
          <ButtonLink to="/navbat" className="mt-4 h-12 w-full text-[15px]">
            {tr("Navbatni ochish")} <IconArrowRight size={18} />
          </ButtonLink>
        </GlassCard>
        )}
      </div>

      {/* Automatic agent (NeoTech): last run in one line, opens /agent (no nav tab) */}
      <AgentHomeCard className="order-4 lg:order-3" />

      <GlassCard className="order-5 px-5 pb-3 pt-4 sm:px-6">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-10">
          <h2 className="flex items-center gap-2.5 font-display text-[20px] font-bold tracking-[-0.01em] text-ink">
            <span className="text-primary">
              <IconChart size={24} />
            </span>
            {tr("Riskli xaridlar dinamikasi")}
          </h2>
          <p className="text-[12.5px] text-muted md:ml-auto md:order-last">{tr("har oydagi lotlar ichida signal yongan ulush")}</p>
        </div>
        {loading && !data ? (
          <div className="skeleton mt-3 h-[150px]" />
        ) : data && data.signal_trend.length > 0 ? (
          <div className="mt-1">
            <TrendChart data={data.signal_trend} height={150} />
          </div>
        ) : (
          <EmptyState title={tr("Trend ma’lumoti yo‘q")} />
        )}
      </GlassCard>

      <DataFlowSection />

      <KeyFactsSection onMethod={() => setMethodOpen(true)} />
      <MethodologyDialog open={methodOpen} onClose={() => setMethodOpen(false)} />

      <TeamSection className="order-7" />
    </div>
  );
}
