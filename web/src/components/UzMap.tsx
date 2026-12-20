import { useEffect, useId, useMemo, useState, type MouseEvent as RMouseEvent } from "react";
import { Link, useNavigate } from "react-router";
import { geoMercator, geoPath, type GeoStream, type GeoStreamWrapper } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { Arc, RegionStat } from "../types";
import { mapColor, wallColor, useThemeTick } from "../lib/risk";
import { regionMeta } from "../lib/regions";
import { clean, fmtInt, fmtPct } from "../lib/format";
import { useElementWidth, useReducedMotion } from "../lib/useAsync";
import { maskName, useMask } from "../lib/mask";
import { tr } from "../lib/i18n";
import { kindLabel, useMapEvents, type MapArc, type MapEvents, type MapPulse, type MapRegion } from "./map/mapData";
import { ArcFlows, type ArcGeom } from "./map/ArcFlows";
import { QueuePulses, layoutPulses, pulseGap, type PulseGeom } from "./map/QueuePulses";
import { ReplayFlashes, ReplayTicker, useReplay } from "./map/Replay";

/*
 * Home map. Every visual is backed by data (GET /api/map/events, falls back to /api/overview when absent):
 * - region fill: share of lots with <= 2 bidders over the last 90 days (relative scale, legend shows min/max);
 * - arcs: every row of arcs.parquet = one suspicious group that won lots in both regions; width = lots;
 *   comet + arrowhead run in time order (the group won in the first region earlier);
 * - pulses: one marker per case in today's inspector queue, click opens the lot; blue diamond = from a commission member;
 * - replay: steps through the days of the active window and flashes regions with new protocols that day.
 */

type RegionFeature = Feature<Polygon | MultiPolygon, { iso: string }>;
type FC = FeatureCollection<Polygon | MultiPolygon, { iso: string }>;

/* Geo boundaries: geoBoundaries gbOpen UZB ADM1 (simplified), © OpenStreetMap contributors, ODbL 1.0 */
let geoPromise: Promise<FC> | null = null;
function loadGeo(): Promise<FC> {
  if (!geoPromise) {
    geoPromise = fetch("/geo/uzb-adm1.json")
      .then((r) => {
        if (!r.ok) throw new Error(`geo ${r.status}`);
        return r.json() as Promise<FC>;
      })
      .catch((e) => {
        geoPromise = null;
        throw e;
      });
  }
  return geoPromise;
}

/** Hand-placed label/dot anchors [lon, lat] — centroids of multipart regions land in odd places. */
const ANCHOR: Record<string, [number, number]> = {
  "UZ-QR": [59.3, 43.2],
  "UZ-XO": [60.75, 41.45],
  "UZ-NW": [64.1, 41.75],
  "UZ-BU": [63.75, 40.05],
  "UZ-SA": [66.15, 39.72],
  "UZ-QA": [65.85, 38.75],
  "UZ-SU": [67.55, 37.95],
  "UZ-JI": [67.95, 40.32],
  "UZ-SI": [68.62, 40.5],
  "UZ-TO": [70.1, 41.72],
  "UZ-TK": [69.27, 41.31],
  "UZ-NG": [71.2, 41.3],
  "UZ-AN": [72.45, 40.78],
  "UZ-FA": [71.62, 40.36],
};

const SQUASH = 0.8; // flattens latitude for a gentle "tilted relief" perspective
/** Small regions whose labels collide on narrow screens (tap shows the tooltip instead). */
const COMPACT_HIDE = new Set(["UZ-SI", "UZ-NG", "UZ-AN", "UZ-TO"]);
/** Small regions: name only, no permanent badge (details in the tooltip). */
const SMALL = new Set(["UZ-SI", "UZ-TO", "UZ-NG", "UZ-AN", "UZ-FA", "UZ-XO"]);

interface Tip {
  x: number;
  y: number;
  code: string;
  kind: "region" | "arc" | "pulse";
  arc?: MapArc;
  pulse?: PulseGeom;
  pinned?: boolean;
}

/** Overview arcs (fallback when /api/map/events is unavailable): no direction or group facts. */
const fromOverviewArc = (a: Arc): MapArc => ({
  ...a,
  kind: "",
  n_firms: 0,
  group_lots: 0,
  direction: "none",
  first_from: null,
  first_to: null,
  firms_both: 0,
  top_firms: [],
});

/** Fill metric per region: events (<= 2 bidders, 90 days) or the overview share as a fallback. */
function useFill(regions: RegionStat[], ev: MapEvents | null) {
  return useMemo(() => {
    const m = new Map<string, number>();
    if (ev) ev.regions.forEach((r) => r.low_comp_share !== null && m.set(r.code, r.low_comp_share));
    else regions.forEach((r) => m.set(r.code, r.low_comp_share));
    const v = [...m.values()];
    const min = v.length ? Math.min(...v) : 0;
    const max = v.length ? Math.max(...v) : 1;
    return { m, min, max };
  }, [regions, ev]);
}

const arcLabel = (a: MapArc) =>
  `${a.group_id} ${tr("guruh")}${a.n_firms ? `: ${a.n_firms} ${tr("firma")}` : ""}, ${a.lots} lot, ${regionMeta(a.from)?.short ?? a.from} → ${regionMeta(a.to)?.short ?? a.to}`;

export function UzMap({ regions, arcs, onSelect, selected, showArcs = false }: { regions: RegionStat[]; arcs: Arc[]; onSelect?: (code: string) => void; selected?: string | null; showArcs?: boolean }) {
  useThemeTick();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const [geo, setGeo] = useState<FC | null>(null);
  const [geoErr, setGeoErr] = useState(false);
  const [hover, setHover] = useState<Tip | null>(null);
  const [pin, setPin] = useState<Tip | null>(null);
  const [paused, setPaused] = useState(false);
  const ev = useMapEvents();
  const evData = ev.data;
  useMask(); // re-render firm names when the demo mask is toggled
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let onScreen = true;
    const apply = () => {
      const stop = !onScreen || document.hidden;
      setPaused(stop);
      const svg = el.querySelector<SVGSVGElement>("svg[data-map-anim]");
      if (svg && "pauseAnimations" in svg) (stop ? svg.pauseAnimations() : svg.unpauseAnimations());
    };
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      apply();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", apply);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", apply);
    };
  }, [wrapRef]);
  const reduced = useReducedMotion();
  const nav = useNavigate();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    let alive = true;
    loadGeo()
      .then((g) => alive && setGeo(g))
      .catch(() => alive && setGeoErr(true));
    return () => {
      alive = false;
    };
  }, []);

  const byCode = useMemo(() => new Map(regions.map((r) => [r.code, r])), [regions]);
  const evByCode = useMemo(() => new Map((evData?.regions ?? []).map((r) => [r.code, r])), [evData]);
  const fill = useFill(regions, evData);
  const tOf = (code: string) => {
    const s = fill.m.get(code);
    return s === undefined ? -1 : Math.pow((s - fill.min) / (fill.max - fill.min || 1), 1.35);
  };

  const compact = width > 0 && width < 620;
  const height = Math.round(Math.max(260, Math.min(width * (compact ? 0.95 : 0.555), 610)));
  const depth = compact ? 6 : 11;
  const k = Math.max(0.62, Math.min(1.12, width / 1000));

  // Projection: Mercator fitted to the box, then latitude squashed.
  const geom = useMemo(() => {
    if (!geo || !width) return null;
    const padX = compact ? 8 : 24;
    const padTop = compact ? 16 : 34;
    const padBottom = depth + (compact ? 10 : 22);
    const merc = geoMercator().fitExtent(
      [
        [padX, padTop / SQUASH],
        [width - padX, (height - padBottom) / SQUASH],
      ],
      geo,
    );
    const tilted: GeoStreamWrapper = {
      stream: (out: GeoStream) =>
        merc.stream({
          point: (x: number, y: number) => out.point(x, y * SQUASH),
          lineStart: () => out.lineStart(),
          lineEnd: () => out.lineEnd(),
          polygonStart: () => out.polygonStart(),
          polygonEnd: () => out.polygonEnd(),
          sphere: () => out.sphere?.(),
        }),
    };
    const path = geoPath(tilted);
    const project = (ll: [number, number]): [number, number] => {
      const p = merc(ll) ?? [0, 0];
      return [p[0], p[1] * SQUASH];
    };
    const feats = (geo.features as RegionFeature[]).map((f) => ({
      code: f.properties.iso,
      d: path(f) ?? "",
      anchor: project(ANCHOR[f.properties.iso] ?? (merc.invert?.(path.centroid(f)) as [number, number])),
    }));
    return { feats, project };
  }, [geo, width, height, compact, depth]);

  // Arcs: ALL rows of arcs.parquet (12), drawn source (earlier) -> target (later).
  const mapArcs = useMemo<MapArc[]>(() => showArcs ? evData?.arcs ?? arcs.map(fromOverviewArc) : [], [evData, arcs, showArcs]);
  const arcGeom = useMemo<ArcGeom[]>(() => {
    if (!geom) return [];
    return mapArcs
      .map((a, i) => {
        if (!ANCHOR[a.from] || !ANCHOR[a.to]) return null;
        const pa = geom.project(ANCHOR[a.from]);
        const pb = geom.project(ANCHOR[a.to]);
        const dx = pb[0] - pa[0];
        const dy = pb[1] - pa[1];
        const dist = Math.hypot(dx, dy);
        let nx = -dy / (dist || 1);
        let ny = dx / (dist || 1);
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const bend = Math.min(dist * 0.38, 170 * k);
        const c: [number, number] = [(pa[0] + pb[0]) / 2 + nx * bend, (pa[1] + pb[1]) / 2 + ny * bend];
        const d = `M${pa[0].toFixed(1)},${pa[1].toFixed(1)} Q${c[0].toFixed(1)},${c[1].toFixed(1)} ${pb[0].toFixed(1)},${pb[1].toFixed(1)}`;
        const len = (dist + Math.hypot(c[0] - pa[0], c[1] - pa[1]) + Math.hypot(pb[0] - c[0], pb[1] - c[1])) / 2;
        return { a, i, pa, pb, d, len };
      })
      .filter((x): x is ArcGeom => !!x);
  }, [mapArcs, geom, k]);

  // Pulses: today's queue cases at their region.
  const pulses = useMemo<PulseGeom[]>(() => {
    if (!geom || !evData) return [];
    const anchors = new Map(geom.feats.map((f) => [f.code, f.anchor]));
    return layoutPulses(evData.pulses, (c) => anchors.get(c), k);
  }, [geom, evData, k]);

  // Replay of the active window.
  const days = evData?.days ?? [];
  const replay = useReplay(days, reduced, paused);
  const day = days[replay.idx];

  const go = (code: string) => {
    setPin(null);
    if (onSelect) onSelect(code);
    else nav(`/navbat?region=${encodeURIComponent(code)}`);
  };
  const openArc = (g: ArcGeom) => nav(`/guruh/${encodeURIComponent(g.a.group_id)}`);
  const openPulse = (g: PulseGeom) => nav(`/lot/${encodeURIComponent(g.p.lot_id)}`);
  const top5 = useMemo(() => new Set([...regions].sort((a, b) => b.risky_count - a.risky_count).slice(0, 5).map((r) => r.code)), [regions]);

  const tipFromEvent = (e: RMouseEvent, code: string, kind: Tip["kind"], extra: Partial<Tip> = {}) => {
    const box = (e.currentTarget as Element).closest("[data-map-wrap]")?.getBoundingClientRect();
    if (!box) return;
    setHover({ x: e.clientX - box.left, y: e.clientY - box.top, code, kind, ...extra });
  };
  const onArcTap = (e: RMouseEvent, g: ArcGeom) => {
    const touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
    if (!touch) return openArc(g);
    // touch: first tap pins the tooltip (with a link), a second tap on the same arc opens the group
    if (pin?.kind === "arc" && pin.arc === g.a) return openArc(g);
    const box = (e.currentTarget as Element).closest("[data-map-wrap]")?.getBoundingClientRect();
    if (!box) return;
    setPin({ x: e.clientX - box.left, y: e.clientY - box.top, code: g.a.from, kind: "arc", arc: g.a, pinned: true });
  };

  const tip = pin ?? hover;
  const hoveredFeat = geom?.feats.find((f) => f.code === (hover?.kind === "region" ? hover.code : selected));
  const hoverArc = tip?.kind === "arc" ? arcGeom.find((g) => g.a === tip.arc)?.i ?? null : null;
  const hottestCode = useMemo(() => [...fill.m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0], [fill]);
  const hotFeat = hottestCode ? geom?.feats.find((f) => f.code === hottestCode) : undefined;
  const P = (s: string) => `${uid}-${s}`;
  // re-apply SMIL pause once the SVG exists (geometry loads asynchronously)
  useEffect(() => {
    const svg = wrapRef.current?.querySelector<SVGSVGElement>("svg[data-map-anim]");
    if (svg && "pauseAnimations" in svg) (paused ? svg.pauseAnimations() : svg.unpauseAnimations());
  }, [paused, geom, wrapRef, evData]);

  const ready = geom && ev.settled;
  const unplaced = evData ? evData.pulses.filter((p) => !p.region).length : 0;
  const ticker =
    ready && evData && days.length > 1 ? (
      <ReplayTicker
        days={days}
        idx={replay.idx}
        playing={replay.playing}
        onToggle={() => replay.setPlaying(!replay.playing)}
        onPick={(i) => {
          replay.setIdx(i);
          replay.setPlaying(false);
        }}
        windowDays={evData.window_days}
        className={compact ? "mx-2 mt-1" : "absolute bottom-1 left-2 z-10 w-[min(340px,40%)]"}
      />
    ) : null;

  return (
    <div>
      <div ref={wrapRef} data-map-wrap className={`relative w-full select-none${paused ? " anim-paused" : ""}`} style={{ height: width ? height : 420 }}>
        {!ready && !geoErr && <div className="skeleton absolute inset-6 rounded-[40px] opacity-70" aria-label={tr("Xarita yuklanmoqda")} />}
        {geoErr && (
          <div className="absolute inset-0 grid place-items-center text-sm text-muted" role="alert">
            Xarita chegaralarini yuklab bo‘lmadi.{" "}
            <button className="ml-1 font-semibold text-primary underline" onClick={() => location.reload()}>
              {tr("Qayta yuklash")}
            </button>
          </div>
        )}
        {ready && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="group"
            aria-label="O‘zbekiston viloyatlari xaritasi: rang — so‘nggi 90 kunda 2 va undan kam ishtirokchili lotlar ulushi, nuqtalar — bugungi navbatdagi holatlar, yoylar — ikki viloyatda lot yutgan shubhali guruhlar"
            className="fade-up block overflow-visible"
            style={{ position: "absolute", inset: 0, willChange: "transform" }}
            onMouseLeave={() => setHover(null)}
          >
            <defs>
              {geom.feats.map((f) => (
                <path key={f.code} id={P(f.code)} d={f.d} />
              ))}
              <clipPath id={P("land")}>
                {geom.feats.map((f) => (
                  <use key={f.code} href={`#${P(f.code)}`} />
                ))}
              </clipPath>
              <linearGradient id={P("sheen")} x1="0" y1="0" x2="0.35" y2="1">
                <stop offset="0" stopColor="#d8e8ff" stopOpacity=".18" />
                <stop offset=".45" stopColor="#d8e8ff" stopOpacity=".04" />
                <stop offset="1" stopColor="#08152d" stopOpacity=".12" />
              </linearGradient>
              <filter id={P("shadow")} x="-10%" y="-10%" width="120%" height="140%">
                <feGaussianBlur stdDeviation={compact ? 6 : 14} />
              </filter>
              <filter id={P("halo")} x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation={compact ? 8 : 22} />
              </filter>
              <filter id={P("lift")} x="-20%" y="-20%" width="140%" height="150%">
                <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#000814" floodOpacity=".5" />
              </filter>
              <marker id={P("arrow")} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={10 * Math.max(0.8, k)} markerHeight={10 * Math.max(0.8, k)} markerUnits="userSpaceOnUse" orient="auto">
                <path d="M0,1 L10,5 L0,9 L2.6,5 Z" fill="#ef6a55" />
              </marker>
              <radialGradient id={P("base")} cx="50%" cy="50%" r="50%">
                <stop offset="0" stopColor="#10366f" stopOpacity=".5" />
                <stop offset=".55" stopColor="#0b1d3a" stopOpacity=".35" />
                <stop offset="1" stopColor="#08152d" stopOpacity="0" />
              </radialGradient>
              {arcGeom.map(({ i, pa, pb }) => (
                <linearGradient key={i} id={P(`arc${i}`)} gradientUnits="userSpaceOnUse" x1={pa[0]} y1={pa[1]} x2={pb[0]} y2={pb[1]}>
                  <stop offset="0" stopColor="#4d86ff" />
                  <stop offset=".55" stopColor="#9b7cf4" />
                  <stop offset="1" stopColor="#ef6a55" />
                </linearGradient>
              ))}
            </defs>

            {/* glass base under the relief */}
            <ellipse cx={width / 2} cy={height * 0.6} rx={width * 0.5} ry={height * 0.42} fill={`url(#${P("base")})`} pointerEvents="none" />

            {/* warm halo under the regions with the highest low-competition share */}
            <g filter={`url(#${P("halo")})`} opacity=".55" pointerEvents="none">
              {geom.feats.map((f) => {
                const t = tOf(f.code);
                return t > 0.6 ? <use key={f.code} href={`#${P(f.code)}`} fill={mapColor(t)} transform={`translate(0 ${depth})`} /> : null;
              })}
            </g>

            {/* soft floor shadow */}
            <g transform={`translate(0 ${depth + (compact ? 6 : 16)})`} opacity=".42" filter={`url(#${P("shadow")})`}>
              {geom.feats.map((f) => (
                <use key={f.code} href={`#${P(f.code)}`} fill="#6d83c4" />
              ))}
            </g>

            {/* extruded side walls */}
            {Array.from({ length: depth }, (_, li) => depth - li).map((dy) => (
              <g key={dy} transform={`translate(0 ${dy})`}>
                {geom.feats.map((f) => {
                  const t = tOf(f.code);
                  return <use key={f.code} href={`#${P(f.code)}`} fill={t < 0 ? "var(--map-neutral)" : wallColor(t)} />;
                })}
              </g>
            ))}
            <g transform="translate(0 1)" opacity=".5">
              {geom.feats.map((f) => (
                <use key={f.code} href={`#${P(f.code)}`} fill="none" stroke="#fff" strokeWidth="1" />
              ))}
            </g>

            {/* top faces (interactive) */}
            <g>
              {geom.feats.map((f) => {
                const t = tOf(f.code);
                const e = evByCode.get(f.code);
                const stat = byCode.get(f.code);
                const meta = regionMeta(f.code);
                const label = e
                  ? `${meta?.full ?? e.name}: past raqobat ${e.low_comp_share === null ? "—" : fmtPct(e.low_comp_share)}, so‘nggi ${evData?.window_days} kunda ${e.window_lots} lot, navbatda ${e.queue_cases} holat, ${e.rings} guruh`
                  : stat
                    ? `${meta?.full ?? stat.name}: past raqobat ${fmtPct(stat.low_comp_share)}, navbatda ${stat.queue_count} ta`
                    : meta?.full ?? f.code;
                return (
                  <use
                    key={f.code}
                    href={`#${P(f.code)}`}
                    className="map-region"
                    fill={t < 0 ? "var(--map-neutral)" : mapColor(t)}
                    stroke="#9cb5d9"
                    strokeOpacity=".52"
                    strokeWidth={compact ? 0.9 : 1.4}
                    strokeLinejoin="round"
                    tabIndex={0}
                    role="button"
                    aria-label={label}
                    aria-pressed={selected === f.code}
                    onMouseMove={(ev2) => tipFromEvent(ev2, f.code, "region")}
                    onClick={() => go(f.code)}
                    onKeyDown={(ev2) => {
                      if (ev2.key === "Enter" || ev2.key === " ") {
                        ev2.preventDefault();
                        go(f.code);
                      }
                    }}
                    onFocus={() => setHover({ x: f.anchor[0], y: f.anchor[1], code: f.code, kind: "region" })}
                    onBlur={() => setHover(null)}
                  />
                );
              })}
            </g>

            {/* glass sheen */}
            <rect x="0" y="0" width={width} height={height} fill={`url(#${P("sheen")})`} clipPath={`url(#${P("land")})`} pointerEvents="none" />

            {/* hovered region lifted */}
            {hoveredFeat && (
              <g pointerEvents="none" transform="translate(0 -4)" filter={`url(#${P("lift")})`}>
                <use href={`#${P(hoveredFeat.code)}`} fill={tOf(hoveredFeat.code) < 0 ? "var(--map-neutral)" : mapColor(tOf(hoveredFeat.code))} stroke="rgba(255,255,255,.7)" strokeWidth="2.4" />
                <use href={`#${P(hoveredFeat.code)}`} fill="#fff" fillOpacity=".16" />
              </g>
            )}
          </svg>
        )}

        {/* live layer: replay flashes, group arcs, queue pulses (separate layer so the relief is never repainted per frame) */}
        {ready && (
          <svg
            data-map-anim
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="group"
            aria-label={tr("Guruh yoylari va bugungi navbat")}
            className="block overflow-visible"
            style={{ position: "absolute", inset: 0, willChange: "transform" }}
            pointerEvents="none"
          >
            <ReplayFlashes day={day} feats={geom.feats} P={P} k={k} reduced={reduced} />

            {showArcs && <ArcFlows
              arcs={arcGeom}
              reduced={reduced}
              k={k}
              P={P}
              hover={hoverArc}
              onHover={(e, g) => tipFromEvent(e, g.a.from, "arc", { arc: g.a })}
              onLeave={() => setHover(null)}
              onTap={onArcTap}
              onOpen={openArc}
              onFocusArc={(g) => {
                const mid = geom.project(ANCHOR[g.a.to]);
                setHover({ x: mid[0], y: mid[1], code: g.a.from, kind: "arc", arc: g.a });
              }}
              label={arcLabel}
            />}

            <QueuePulses
              pulses={pulses}
              k={k}
              gap={pulseGap(k)}
              reduced={reduced}
              hover={tip?.kind === "pulse" ? tip.pulse?.p.lot_id ?? null : null}
              onHover={(e, g) => tipFromEvent(e, g.p.region ?? "", "pulse", { pulse: g })}
              onLeave={() => setHover(null)}
              onOpen={openPulse}
              onFocusPulse={(g) => setHover({ x: g.x, y: g.y, code: g.p.region ?? "", kind: "pulse", pulse: g })}
            />
          </svg>
        )}

        {/* static top layer: labels + Toshkent shahri callout */}
        {ready && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="block overflow-visible" style={{ position: "absolute", inset: 0, willChange: "transform" }} pointerEvents="none">
            <g pointerEvents="none">
              {geom.feats.map((f) => {
                if (f.code === "UZ-TK") return null;
                if (compact && COMPACT_HIDE.has(f.code)) return null;
                if (!compact && (f.code === "UZ-TO" || f.code === "UZ-SI")) return null; // small: hover tooltip only
                const small = SMALL.has(f.code);
                const stat = byCode.get(f.code);
                const meta = regionMeta(f.code);
                const name = meta?.short ?? f.code;
                const [x, y] = f.anchor;
                const fs = (compact ? 10 : 14) * (compact ? 1 : k);
                const ly = y - (compact ? 9 : 14) * k - 2;
                const count = stat?.risky_count;
                const pillText = count !== undefined ? tr("kuzatuvda {n}", { n: count }) : "";
                const pillW = (pillText.length * 6.3 + 14) * k;
                const pillH = (compact ? 13 : 17) * (compact ? 1 : k);
                return (
                  <g key={f.code}>
                    <text
                      x={x}
                      y={ly}
                      textAnchor="middle"
                      fontSize={fs}
                      fontWeight={700}
                      fill="var(--map-label-ink)"
                      stroke="var(--map-label)"
                      strokeWidth={4.2}
                      strokeOpacity=".78"
                      paintOrder="stroke"
                      style={{ fontFamily: "var(--font-display)", letterSpacing: "-0.01em" }}
                    >
                      {name}
                    </text>
                    {count !== undefined && !compact && !small && (top5.has(f.code) || hover?.code === f.code || selected === f.code) && (
                      <g transform={`translate(${x} ${y + 12 * k + pillH / 2})`}>
                        <rect x={-pillW / 2} y={-pillH / 2} width={pillW} height={pillH} rx={pillH / 2} fill="var(--map-label)" fillOpacity=".96" stroke="var(--surface-border)" />
                        <text y={4 * k} textAnchor="middle" fontSize={11 * k} fontWeight={700} fill="var(--map-label-ink)" style={{ fontFamily: "var(--font-display)" }}>
                          {pillText}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Toshkent shahri: tiny polygon → marker + callout */}
            {(() => {
              const f = geom.feats.find((x) => x.code === "UZ-TK");
              if (!f) return null;
              const stat = byCode.get("UZ-TK");
              const [x, y] = f.anchor;
              const bx = x - (compact ? 22 : 46) * k;
              const by = y - (compact ? 36 : 74) * k;
              const w = (compact ? 78 : 126) * (compact ? 1 : k);
              const h = (compact ? 22 : 40) * (compact ? 1 : k);
              return (
                <g className="cursor-pointer" pointerEvents="all" onMouseMove={(e) => tipFromEvent(e, "UZ-TK", "region")} onClick={() => go("UZ-TK")}>
                  <line x1={x} y1={y} x2={bx} y2={by + h / 2} stroke="var(--map-label-ink)" strokeWidth="1.3" strokeOpacity=".7" />
                  <circle cx={x} cy={y} r={3.4 * k + 0.6} fill="var(--map-label-ink)" stroke="#fff" strokeWidth="1.6" />
                  <g transform={`translate(${bx - w / 2} ${by - h / 2})`}>
                    <rect width={w} height={h} rx={compact ? 7 : 12} fill="var(--map-label)" fillOpacity=".96" stroke="var(--surface-border)" filter={`url(#${P("lift")})`} />
                    <text x={w / 2} y={compact ? 14.5 : 16 * k} textAnchor="middle" fontSize={(compact ? 9.5 : 12.5) * (compact ? 1 : k)} fontWeight={700} fill="var(--map-label-ink)" style={{ fontFamily: "var(--font-display)" }}>
                      {tr("Toshkent shahri")}
                    </text>
                    {!compact && stat && (
                      <text x={w / 2} y={32 * k} textAnchor="middle" fontSize={11.5 * k} fontWeight={700} fill="var(--ink-2)" style={{ fontFamily: "var(--font-display)" }}>
                        {tr("kuzatuvda {n}", { n: stat.risky_count })}
                      </text>
                    )}
                  </g>
                </g>
              );
            })()}
          </svg>
        )}

        {/* permanent glass callout: region with the highest low-competition share */}
        {ready && hottestCode && hotFeat && !tip && !selected && !compact && (
          <HotCallout
            code={hottestCode}
            share={fill.m.get(hottestCode) ?? 0}
            e={evByCode.get(hottestCode)}
            stat={byCode.get(hottestCode)}
            fillDays={evData?.fill_days}
            style={{ left: Math.min(hotFeat.anchor[0] + 34 * k, width - 220), top: Math.min(hotFeat.anchor[1] + 26 * k, height - 120) }}
          />
        )}

        {!compact && ticker}

        {/* tooltip */}
        {tip && geom && (
          <MapTooltip tip={tip} stat={byCode.get(tip.code)} e={evByCode.get(tip.code)} ev={evData} width={width} height={height} onClose={() => setPin(null)} />
        )}
        {unplaced > 0 && <span className="sr-only">{tr("Navbatdagi {n} ta holatning viloyati aniqlanmagan, ular xaritada ko‘rsatilmagan", { n: unplaced })}</span>}
      </div>
      {compact && ticker}
    </div>
  );
}

function HotCallout({ code, share, e, stat, fillDays, style }: { code: string; share: number; e?: MapRegion; stat?: RegionStat; fillDays?: number; style: React.CSSProperties }) {
  return (
    <div className="glass-strong pointer-events-none absolute z-10 w-[210px] px-4 py-3 text-[14px] leading-relaxed text-ink" style={style} aria-hidden>
      <div className="font-display text-[15.5px] font-bold">{regionMeta(code)?.full ?? stat?.name ?? code}</div>
      <div>
        {tr("past raqobat")} <b className="text-coral">{fmtPct(share)}</b>
      </div>
      {e ? (
        <>
          <div className="text-ink-2">{tr("{d} kunda {n} lot", { d: fillDays ?? 90, n: fmtInt(e.lots_90d) })}</div>
          <div>
            {tr("navbatda")} <b>{tr("{n} holat", { n: e.queue_cases })}</b>
          </div>
        </>
      ) : (
        stat && (
          <div>
            {tr("navbatda")} <b>{stat.queue_count} ta</b>
          </div>
        )
      )}
    </div>
  );
}

const ym = (iso: string | null) => (iso ? `${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

function MapTooltip({ tip, stat, e, ev, width, height, onClose }: { tip: Tip; stat?: RegionStat; e?: MapRegion; ev: MapEvents | null; width: number; height: number; onClose: () => void }) {
  const top = Math.min(Math.max(8, tip.y + 14), Math.max(8, height - 130));
  const pos = (w: number) => ({ left: Math.min(Math.max(8, tip.x + 18), Math.max(8, width - w - 8)), top });
  const cls = `glass-strong absolute z-20 px-4 py-2.5 text-[13.5px] leading-snug text-ink ${tip.pinned ? "pointer-events-auto" : "pointer-events-none"}`;

  if (tip.kind === "arc" && tip.arc) {
    const a = tip.arc;
    const from = regionMeta(a.from)?.short ?? a.from;
    const to = regionMeta(a.to)?.short ?? a.to;
    return (
      <div className={`${cls} max-w-[330px]`} style={pos(330)} role="tooltip" data-map-tip="arc">
        <div>
          <b>
            {a.group_id} {tr("guruh")}
          </b>
          {a.n_firms ? `: ${a.n_firms} ${tr("firma")},` : ":"} {fmtInt(a.lots)} lot, {from} → {to}
        </div>
        {a.kind && <div className="mt-0.5 text-[12.5px] text-ink-2">{tr("Turi")}: {tr(kindLabel(a.kind))}</div>}
        {a.direction === "time" && (
          <div className="text-[12.5px] text-ink-2">
            {tr("Avval {a} ({d1}), keyin {b} ({d2})", { a: from, d1: ym(a.first_from), b: to, d2: ym(a.first_to) })}
          </div>
        )}
        {a.top_firms.length > 0 && (
          <div className="text-[12.5px] text-ink-2">
            {tr("Faol firmalar")}: {a.top_firms.map((n) => clean(maskName(n))).join(", ")}
          </div>
        )}
        {tip.pinned ? (
          <div className="mt-1.5 flex items-center gap-3">
            <Link to={`/guruh/${encodeURIComponent(a.group_id)}`} className="font-semibold text-primary underline">
              {tr("Guruhni ochish")} →
            </Link>
            <button type="button" onClick={onClose} className="ml-auto text-[12.5px] text-muted underline">
              {tr("Yopish")}
            </button>
          </div>
        ) : (
          <div className="mt-0.5 text-[12.5px] text-muted">{tr("Bosing: guruhni ochish")}</div>
        )}
      </div>
    );
  }

  if (tip.kind === "pulse" && tip.pulse) {
    const { p, rank } = tip.pulse;
    return (
      <div className={`${cls} max-w-[320px]`} style={pos(320)} role="tooltip" data-map-tip="pulse">
        <div>
          <b>{tr("Navbatda {n}-o‘rin", { n: rank })}</b>
          {p.score !== null && <> · {tr("ball")} <b className="text-coral">{p.score}</b></>}
          {p.case_size > 1 && <> · {tr("{n} lotli holat", { n: p.case_size })}</>}
        </div>
        {p.from_commission && <div className="text-[12.5px] font-semibold text-primary">{tr("Komissiyadan yuborilgan")}</div>}
        {p.source === "agent" && <div className="text-[12.5px] font-semibold text-[#4b2fb8]">{tr("Agent tavsiyasi")} · Risk AI agent: NeoTech</div>}
        {p.status && p.status !== "open" && <div className="text-[12.5px] text-muted">{tr("Qaror qabul qilingan")}</div>}
        <PulseTitle p={p} />
        <div className="mt-0.5 text-[12.5px] text-muted">{tr("Bosing: lotni ochish")}</div>
      </div>
    );
  }

  const meta = regionMeta(tip.code);
  return (
    <div className={`${cls} max-w-[310px] px-3.5`} style={pos(310)} role="tooltip" data-map-tip="region">
      <div className="font-display text-[15px] font-bold">{meta?.full ?? e?.name ?? stat?.name ?? tip.code}</div>
      {e && ev ? (
        <div className="text-ink-2">
          <div>
            {tr("Past raqobat")} <b className="text-coral">{e.low_comp_share === null ? "—" : fmtPct(e.low_comp_share)}</b>{" "}
            <span className="text-[12.5px] text-muted">({tr("{d} kunda {a} lotdan {b} tasida ≤2 ishtirokchi", { d: ev.fill_days, a: fmtInt(e.lots_90d), b: fmtInt(e.low_comp_90d) })})</span>
          </div>
          <div>
            {tr("{d} kunda {n} lot", { d: ev.window_days, n: fmtInt(e.window_lots) })} · {tr("navbatda")} <b>{tr("{n} holat", { n: e.queue_cases })}</b> · <b>{e.rings}</b> {tr("guruh")}
          </div>
        </div>
      ) : stat ? (
        <div className="text-ink-2">
          {fmtInt(stat.deals)} {tr("ta savdo")} · {tr("past raqobat")} <b className="text-coral">{fmtPct(stat.low_comp_share)}</b> · {tr("navbatda")} <b>{stat.queue_count}</b>
        </div>
      ) : (
        <div className="text-muted">{tr("Ma’lumot yo‘q")}</div>
      )}
    </div>
  );
}

function PulseTitle({ p }: { p: MapPulse }) {
  const t = clean(p.title);
  if (!t) return null;
  return (
    <div className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-2" lang="uz">
      {t}
    </div>
  );
}

/** Legend under the map: one entry per visual, in plain Uzbek. */
export function MapLegend({ regions }: { regions: RegionStat[]; arcCount?: number }) {
  const { data } = useMapEvents(regions.length > 0);
  if (!regions.length) return null;
  const v = data ? data.regions.map((r) => r.low_comp_share).filter((x): x is number => x !== null) : regions.map((r) => r.low_comp_share);
  if (!v.length) return null;
  const min = Math.min(...v);
  const max = Math.max(...v);
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => `${mapColor(Math.pow(t, 1.35))} ${t * 100}%`).join(",");
  const placed = data ? data.pulses.filter((p) => p.region).length : 0;
  const total = data ? Math.max(data.queue_total ?? 0, data.pulses.length) : 0;
  const fromComm = data?.pulses.filter((p) => p.from_commission).length ?? 0;
  const byAgent = data?.pulses.filter((p) => p.source === "agent").length ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-medium text-ink-2" data-map-legend>
      <span className="flex items-center gap-1.5" title={data ? tr("So‘nggi {d} kunda 2 va undan kam ishtirokchi bo‘lgan lotlar ulushi", { d: data.fill_days }) : undefined}>
        {data ? tr("Past raqobat (≤2 ishtirokchi, {d} kun)", { d: data.fill_days }) : tr("Past raqobat")}
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <span className="tabular font-semibold">{fmtPct(min)}</span>
          <span className="h-2.5 w-16 rounded-full border border-white shadow-sm" style={{ background: `linear-gradient(90deg, ${stops})` }} aria-hidden />
          <span className="tabular font-semibold">{fmtPct(max)}</span>
        </span>
      </span>
      {data && total > 0 && (
        <span className="flex items-center gap-1.5" title={placed < total ? tr("{n} ta holatning viloyati aniqlanmagan", { n: total - placed }) : undefined}>
          <span className="inline-block size-2.5 rounded-full border-2 border-white bg-coral shadow" aria-hidden />
          {tr("bugungi navbat")} <span className="tabular">({placed < total ? `${placed}/${total}` : total})</span>
        </span>
      )}
      {byAgent > 0 && (
        <span className="flex items-center gap-1.5" title={tr("Risk AI agent: NeoTech")}>
          <span className="inline-block size-2.5 rounded-full border-2 border-white bg-[#7c5cf0] shadow" aria-hidden />
          {tr("Agent tavsiyasi")}
        </span>
      )}
      {fromComm > 0 && (
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rotate-45 border-2 border-white bg-[#0b4aa8] shadow" aria-hidden />
          {tr("Komissiyadan")}
        </span>
      )}
      <span className="flex items-center gap-1.5">
        <span className="inline-block h-[3px] w-5 rounded-full bg-gradient-to-r from-[#4d86ff] to-[#ef6a55]" aria-hidden />
        {tr("bir guruh 2 viloyatda yutgan")} <span className="text-muted">({tr("qalinlik = lot")})</span>
      </span>
    </div>
  );
}
