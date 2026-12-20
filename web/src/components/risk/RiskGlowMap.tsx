import { useEffect, useId, useMemo, useState, type MouseEvent as RMouseEvent } from "react";
import { useNavigate } from "react-router";
import { geoMercator, geoPath, type GeoStream, type GeoStreamWrapper } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { Arc, RegionStat } from "../../types";
import { mapColor, wallColor, useThemeTick } from "../../lib/risk";
import { BAND_META, pointsBand } from "../PointsPill";
import { regionMeta } from "../../lib/regions";
import { fmtInt, fmtPct, fmtSom } from "../../lib/format";
import { useElementWidth, useReducedMotion } from "../../lib/useAsync";
import { tr } from "../../lib/i18n";
import { CHIP_META, chipsOf, RED, shortTitle } from "./meta";
import type { RiskLot } from "./riskApi";

/*
 * Risks page map in the original "glass relief" look (extruded regions, halo, sheen, gradient arcs with comets — the
 * home map style before c9b4f28), with the meaningful layer on top:
 *  - arcs = REAL suspicious groups that won in two regions (overview arcs, all of them; tooltip + click -> /guruh/:id);
 *  - pulsing markers = risk lots (registry link red, new pair orange, both = red with orange ring), sized by evidence;
 *    hover -> short tooltip, click -> risk drawer.
 * No decorative sparkles. UzMap.tsx (used by /umumiy) is not modified.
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

const ANCHOR: Record<string, [number, number]> = {
  "UZ-QR": [59.3, 43.2], "UZ-XO": [60.75, 41.45], "UZ-NW": [64.1, 41.75], "UZ-BU": [63.75, 40.05],
  "UZ-SA": [66.15, 39.72], "UZ-QA": [65.85, 38.75], "UZ-SU": [67.55, 37.95], "UZ-JI": [67.95, 40.32],
  "UZ-SI": [68.62, 40.5], "UZ-TO": [70.1, 41.72], "UZ-TK": [69.27, 41.31], "UZ-NG": [71.2, 41.3],
  "UZ-AN": [72.45, 40.78], "UZ-FA": [71.62, 40.36],
};
const SQUASH = 0.8;
const COMPACT_HIDE = new Set(["UZ-SI", "UZ-NG", "UZ-AN", "UZ-TO"]);
export const ORANGE = "#f08a24";

export const markerR = (evidence: number) => 4.5 + 2.2 * Math.min(evidence, 5);
const f3 = (n: number) => n.toFixed(3);

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Tip {
  x: number;
  y: number;
  kind: "region" | "arc" | "lot";
  code?: string;
  arc?: Arc;
  lot?: RiskLot;
}

export function RiskGlowMap({
  regions,
  arcs,
  lots,
  active,
  region,
  onHover,
  onPick,
  onRegion,
}: {
  regions: RegionStat[];
  arcs: Arc[];
  lots: RiskLot[];
  active: string | null;
  region: string | null;
  onHover: (id: string | null) => void;
  onPick: (id: string) => void;
  onRegion: (code: string) => void;
}) {
  useThemeTick();
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const [geo, setGeo] = useState<FC | null>(null);
  const [geoErr, setGeoErr] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const nav = useNavigate();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const P = (s: string) => `${uid}-${s}`;

  useEffect(() => {
    let alive = true;
    loadGeo()
      .then((g) => alive && setGeo(g))
      .catch(() => alive && setGeoErr(true));
    return () => {
      alive = false;
    };
  }, []);
  // pause SMIL + CSS animation off-screen
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let on = true;
    const apply = () => {
      const stop = !on || document.hidden;
      setPaused(stop);
      const svg = el.querySelector<SVGSVGElement>("svg[data-map-anim]");
      if (svg && "pauseAnimations" in svg) (stop ? svg.pauseAnimations() : svg.unpauseAnimations());
    };
    const io = new IntersectionObserver(([e]) => {
      on = e.isIntersecting;
      apply();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", apply);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", apply);
    };
  }, [wrapRef]);

  const byCode = useMemo(() => new Map(regions.map((r) => [r.code, r])), [regions]);
  // heat = number of risk lots per region (the same metric as the count pills and the legend buckets)
  const riskCount = useMemo(() => {
    const m = new Map<string, number>();
    lots.forEach((l) => l.region && m.set(l.region, (m.get(l.region) ?? 0) + 1));
    return m;
  }, [lots]);
  const maxRisk = Math.max(1, ...riskCount.values());
  const tOf = (code: string) => Math.pow((riskCount.get(code) ?? 0) / maxRisk, 0.75);

  const compact = width > 0 && width < 620;
  const height = Math.round(Math.max(260, Math.min(width * (compact ? 0.82 : 0.6), 600)));
  const depth = compact ? 6 : 11;
  const k = Math.max(0.62, Math.min(1.12, width / 1000));

  const geom = useMemo(() => {
    if (!geo || !width) return null;
    const padX = compact ? 8 : 24;
    const padTop = compact ? 16 : 34;
    const padBottom = depth + (compact ? 10 : 22);
    const merc = geoMercator().fitExtent([[padX, padTop / SQUASH], [width - padX, (height - padBottom) / SQUASH]], geo);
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

  const arcGeom = useMemo(() => {
    if (!geom) return [];
    return [...arcs]
      .sort((a, b) => b.lots - a.lots || b.amount_som - a.amount_som)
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
        const bend = Math.min(dist * 0.42, 190 * k) * (0.85 + (i % 3) * 0.12);
        const c: [number, number] = [(pa[0] + pb[0]) / 2 + nx * bend, (pa[1] + pb[1]) / 2 + ny * bend];
        const d = `M${pa[0].toFixed(1)},${pa[1].toFixed(1)} Q${c[0].toFixed(1)},${c[1].toFixed(1)} ${pb[0].toFixed(1)},${pb[1].toFixed(1)}`;
        const rnd = mulberry(7919 * (i + 1) + a.lots * 31);
        const travel = (2.4 - (Math.min(a.lots, 12) / 12) * 0.8) * 1.3;
        const rest = 0.9 + rnd() * 1.6;
        const T = travel + rest;
        return { a, i, pa, pb, d, T, kh: travel / T, begin: -(rnd() * T) };
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
  }, [arcs, geom, k]);

  // one marker per risk lot, spiralling around its region anchor
  const markers = useMemo(() => {
    if (!geom) return [];
    const byRegion = new Map<string, RiskLot[]>();
    lots.forEach((l) => {
      if (l.region && ANCHOR[l.region]) byRegion.set(l.region, [...(byRegion.get(l.region) ?? []), l]);
    });
    const out: { lot: RiskLot; x: number; y: number; r: number }[] = [];
    byRegion.forEach((arr, code) => {
      const [cx, cy] = geom.project(ANCHOR[code]);
      arr.forEach((lot, i) => {
        const r = markerR(lot.evidence) * Math.max(0.75, k);
        const ang = i * 2.4 + 0.6;
        const rad = i === 0 ? 0 : (8 + 5.2 * Math.sqrt(i)) * Math.max(0.75, k);
        out.push({ lot, x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad * 0.8, r });
      });
    });
    return out.sort((a, b) => b.r - a.r);
  }, [geom, lots, k]);

  const tipAt = (e: RMouseEvent, t: Omit<Tip, "x" | "y">) => {
    const box = (e.currentTarget as Element).closest("[data-map-wrap]")?.getBoundingClientRect();
    if (box) setTip({ x: e.clientX - box.left, y: e.clientY - box.top, ...t });
  };
  const hoverArc = tip?.kind === "arc" ? arcGeom.find((g) => g.a === tip.arc)?.i ?? null : null;
  const liftFeat = geom?.feats.find((f) => f.code === (tip?.kind === "region" ? tip.code : region));
  const activeM = markers.find((m) => m.lot.lot_id === active);

  return (
    <div ref={wrapRef} data-map-wrap className={`relative w-full select-none${paused ? " anim-paused" : ""}`} style={{ height: width ? height : 420 }} onMouseLeave={() => setTip(null)}>
      <style>{`@keyframes rgm-pulse{0%{transform:scale(1);opacity:.6}100%{transform:scale(2.5);opacity:0}}.rgm-pulse{animation:rgm-pulse 2.4s ease-out infinite;transform-box:fill-box;transform-origin:center}@media (prefers-reduced-motion: reduce){.rgm-pulse{animation:none;opacity:0}}`}</style>
      {!geom && !geoErr && <div className="skeleton absolute inset-6 rounded-[40px] opacity-70" aria-label={tr("Xarita yuklanmoqda")} />}
      {geoErr && (
        <div className="absolute inset-0 grid place-items-center text-sm text-muted" role="alert">
          {tr("Xarita chegaralarini yuklab bo‘lmadi.")}
          <button className="ml-1 font-semibold text-primary underline" onClick={() => location.reload()}>
            {tr("Qayta yuklash")}
          </button>
        </div>
      )}

      {/* relief layer */}
      {geom && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label={tr("O‘zbekiston xaritasi: xavf lotlari va bir necha viloyatda yutgan guruhlar")} className="fade-up block overflow-visible" style={{ position: "absolute", inset: 0 }}>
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
              <stop offset="0" stopColor="#fff" stopOpacity=".16" />
              <stop offset=".45" stopColor="#fff" stopOpacity=".04" />
              <stop offset="1" stopColor="#2a3f7a" stopOpacity=".08" />
            </linearGradient>
            <filter id={P("shadow")} x="-10%" y="-10%" width="120%" height="140%">
              <feGaussianBlur stdDeviation={compact ? 6 : 14} />
            </filter>
            <filter id={P("halo")} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation={compact ? 8 : 22} />
            </filter>
            <filter id={P("lift")} x="-20%" y="-20%" width="140%" height="150%">
              <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#1d2f6b" floodOpacity=".28" />
            </filter>
            <radialGradient id={P("base")} cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#4d8dff" stopOpacity=".16" />
              <stop offset=".6" stopColor="#4d8dff" stopOpacity=".06" />
              <stop offset="1" stopColor="#4d8dff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx={width / 2} cy={height * 0.6} rx={width * 0.5} ry={height * 0.42} fill={`url(#${P("base")})`} pointerEvents="none" />
          <g filter={`url(#${P("halo")})`} opacity=".55" pointerEvents="none">
            {geom.feats.map((f) => {
              const t = tOf(f.code);
              return t > 0.55 ? <use key={f.code} href={`#${P(f.code)}`} fill={mapColor(t)} transform={`translate(0 ${depth})`} /> : null;
            })}
          </g>
          <g transform={`translate(0 ${depth + (compact ? 6 : 16)})`} opacity=".42" filter={`url(#${P("shadow")})`} pointerEvents="none">
            {geom.feats.map((f) => (
              <use key={f.code} href={`#${P(f.code)}`} fill="#031a45" />
            ))}
          </g>
          {Array.from({ length: depth }, (_, li) => depth - li).map((dy) => (
            <g key={dy} transform={`translate(0 ${dy})`} pointerEvents="none">
              {geom.feats.map((f) => {
                const t = tOf(f.code);
                return <use key={f.code} href={`#${P(f.code)}`} fill={t < 0 ? "var(--map-neutral)" : wallColor(t)} />;
              })}
            </g>
          ))}
          <g>
            {geom.feats.map((f) => {
              const t = tOf(f.code);
              const meta = regionMeta(f.code);
              return (
                <use
                  key={f.code}
                  href={`#${P(f.code)}`}
                  className="map-region cursor-pointer"
                  fill={t < 0 ? "var(--map-neutral)" : mapColor(t)}
                  stroke="rgba(255,255,255,.5)"
                  strokeOpacity=".95"
                  strokeWidth={compact ? 0.9 : 1.4}
                  strokeLinejoin="round"
                  tabIndex={0}
                  role="button"
                  aria-label={tr("{r}: shu viloyat lotlarini ko‘rsatish", { r: meta?.full ?? f.code })}
                  aria-pressed={region === f.code}
                  onMouseMove={(e) => tipAt(e, { kind: "region", code: f.code })}
                  onClick={() => onRegion(f.code)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onRegion(f.code);
                    }
                  }}
                />
              );
            })}
          </g>
          <rect x="0" y="0" width={width} height={height} fill={`url(#${P("sheen")})`} clipPath={`url(#${P("land")})`} pointerEvents="none" />
          {liftFeat && (
            <g pointerEvents="none" transform="translate(0 -4)" filter={`url(#${P("lift")})`}>
              <use href={`#${P(liftFeat.code)}`} fill={tOf(liftFeat.code) < 0 ? "var(--map-neutral)" : mapColor(tOf(liftFeat.code))} stroke="#fff" strokeWidth="2.4" />
              <use href={`#${P(liftFeat.code)}`} fill="#fff" fillOpacity=".16" />
            </g>
          )}
        </svg>
      )}

      {/* animated layer: real group arcs with comets */}
      {geom && (
        <svg data-map-anim width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <defs>
            <marker id={P("arrow")} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={10 * Math.max(0.8, k)} markerHeight={10 * Math.max(0.8, k)} markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0,1 L10,5 L0,9 L2.6,5 Z" fill="#ef6a55" />
            </marker>
            {arcGeom.map(({ i, pa, pb }) => (
              <linearGradient key={i} id={P(`arc${i}`)} gradientUnits="userSpaceOnUse" x1={pa[0]} y1={pa[1]} x2={pb[0]} y2={pb[1]}>
                <stop offset="0" stopColor="#4d86ff" />
                <stop offset=".55" stopColor="#9b7cf4" />
                <stop offset="1" stopColor="#ef6a55" />
              </linearGradient>
            ))}
          </defs>
          {arcGeom.map((g) => {
            const { a, i, d, T, kh, begin } = g;
            const w = (1.4 + Math.min(a.lots, 14) * 0.12) * Math.max(0.8, k);
            const on = hoverArc === null || hoverArc === i;
            const hot = hoverArc === i;
            const common = { dur: `${T.toFixed(2)}s`, begin: `${begin.toFixed(2)}s`, repeatCount: "indefinite" as const };
            const kt = `0;0.02;${f3(kh)};${f3(Math.min(0.999, kh + 0.01))};1`;
            return (
              <g key={i} opacity={on ? 1 : 0.25} style={{ transition: "opacity .2s" }}>
                <path d={d} fill="none" stroke={`url(#${P(`arc${i}`)})`} strokeWidth={w * (hot ? 7 : 5)} strokeOpacity={hot ? 0.3 : 0.16} strokeLinecap="round" />
                <path d={d} fill="none" stroke={`url(#${P(`arc${i}`)})`} strokeWidth={hot ? w * 1.5 : w} strokeLinecap="round" markerEnd={`url(#${P("arrow")})`} />
                {!reduced && (
                  <g>
                    {[0.16, 0.08].map((lag, j) => (
                      <circle key={lag} r={(1.4 + j * 0.6) * k + 0.4} fill="#b9a2f7" opacity={0}>
                        <animateMotion path={d} keyPoints="0;1;1" keyTimes={`0;${f3(kh)};1`} calcMode="linear" dur={common.dur} begin={`${(begin + lag).toFixed(2)}s`} repeatCount="indefinite" />
                        <animate attributeName="opacity" values={`0;${0.35 + j * 0.25};${0.35 + j * 0.25};0;0`} keyTimes={kt} dur={common.dur} begin={`${(begin + lag).toFixed(2)}s`} repeatCount="indefinite" />
                      </circle>
                    ))}
                    <circle r={4.5 * k + 1} fill="#fff" opacity={0}>
                      <animateMotion path={d} keyPoints="0;1;1" keyTimes={`0;${f3(kh)};1`} calcMode="linear" {...common} />
                      <animate attributeName="opacity" values="0;.85;.85;0;0" keyTimes={kt} {...common} />
                    </circle>
                    <circle r={2.1 * k + 0.6} fill="#fff" opacity={0}>
                      <animateMotion path={d} keyPoints="0;1;1" keyTimes={`0;${f3(kh)};1`} calcMode="linear" {...common} />
                      <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={kt} {...common} />
                    </circle>
                  </g>
                )}
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  className="cursor-pointer"
                  style={{ pointerEvents: "stroke" }}
                  onMouseMove={(e) => tipAt(e, { kind: "arc", arc: a })}
                  onMouseLeave={() => setTip(null)}
                  onClick={() => nav(`/guruh/${encodeURIComponent(a.group_id)}`)}
                >
                  <title>{tr("Guruh {g}: bosing", { g: a.group_id })}</title>
                </path>
              </g>
            );
          })}
        </svg>
      )}

      {/* labels + risk markers (top, interactive markers only) */}
      {geom && (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block overflow-visible" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          <defs>
            <filter id={P("pill")} x="-20%" y="-30%" width="140%" height="170%">
              <feDropShadow dx="0" dy="3" stdDeviation="3.5" floodColor="#1d2f6b" floodOpacity=".18" />
            </filter>
          </defs>
          <g>
            {markers.map(({ lot, x, y, r }) => {
              const on = lot.lot_id === active;
              // traffic light by the open points band: red ≥40, amber 25–39, green 20–24
              const band = pointsBand(lot.points_total) ?? "watch";
              const fill = BAND_META[band].dot;
              return (
                <g
                  key={lot.lot_id}
                  data-testid={`dot-${lot.lot_id}`}
                  transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`}
                  role="button"
                  tabIndex={0}
                  aria-label={shortTitle(lot.title, 60)}
                  className="cursor-pointer outline-none"
                  style={{ pointerEvents: "all" }}
                  onMouseMove={(e) => {
                    onHover(lot.lot_id);
                    tipAt(e, { kind: "lot", lot });
                  }}
                  onMouseLeave={() => {
                    onHover(null);
                    setTip(null);
                  }}
                  onFocus={() => onHover(lot.lot_id)}
                  onBlur={() => onHover(null)}
                  onClick={() => onPick(lot.lot_id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onPick(lot.lot_id);
                    }
                  }}
                >
                  {!reduced && band === "review" && <circle r={r} fill={fill} className="rgm-pulse" pointerEvents="none" style={{ animationDelay: `${(lot.evidence * 0.37) % 2.4}s` }} />}
                  <circle r={r * 2.4} fill={fill} opacity={0.12} pointerEvents="none" />
                  <circle r={Math.max(r + 3, 9)} fill="transparent" />
                  <circle r={on ? r + 2 : r} fill={fill} stroke="#fff" strokeWidth={on ? 3 : 1.8} />
                  <circle cx={-r * 0.28} cy={-r * 0.3} r={r * 0.34} fill="#fff" opacity=".6" />
                </g>
              );
            })}
          </g>
          <g>
            {geom.feats.map((f) => {
              const n = riskCount.get(f.code) ?? 0;
              const hideName = (compact && COMPACT_HIDE.has(f.code)) || (!compact && (f.code === "UZ-TO" || f.code === "UZ-SI"));
              const name = f.code === "UZ-TK" ? tr("Toshkent sh.") : regionMeta(f.code)?.short ?? f.code;
              const [x, y] = f.anchor;
              const s1 = compact ? 1 : k;
              const fs = (compact ? 9.5 : 12.5) * s1;
              const spread = n > 1 ? (8 + 5.2 * Math.sqrt(n - 1)) * Math.max(0.75, k) * 0.8 : 0;
              const cy = y - spread - (hideName ? 20 : 30) * Math.max(0.8, k);
              if (hideName && n === 0) return null;
              const label = hideName ? "" : name;
              const w = Math.max(label.length * fs * 0.56, 22) + 14 * s1;
              const h = (label ? (compact ? 28 : 36) : 18) * s1;
              return (
                <g key={f.code} transform={`translate(${(x + (f.code === "UZ-TO" ? 30 * Math.max(0.8, k) : 0)).toFixed(1)} ${(cy - (f.code === "UZ-TO" ? 14 * Math.max(0.8, k) : 0)).toFixed(1)})`}>
                  <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={9 * s1} fill="var(--map-label)" fillOpacity=".96" stroke="var(--surface-border)" strokeWidth={0.8} />
                  {label && (
                    <text y={(n ? -3 : 4) * s1} textAnchor="middle" fontSize={fs} fontWeight={700} fill="var(--map-label-ink)" style={{ fontFamily: "var(--font-display)" }}>
                      {label}
                    </text>
                  )}
                  <text y={(label ? 12 : 4.5) * s1} textAnchor="middle" fontSize={(compact ? 11 : 14) * s1} fontWeight={800} fill={n ? "var(--map-label-ink)" : "var(--muted)"} style={{ fontFamily: "var(--font-display)" }}>
                    {n}
                  </text>
                </g>
              );
            })}
          </g>
          {activeM && <circle cx={activeM.x} cy={activeM.y} r={activeM.r + 9} fill="none" stroke={RED} strokeWidth={1.6} strokeDasharray="3 3" />}
        </svg>
      )}

      {tip && geom && <GlowTip tip={tip} stat={tip.code ? byCode.get(tip.code) : undefined} risk={tip.code ? riskCount.get(tip.code) ?? 0 : 0} width={width} height={height} />}
    </div>
  );
}

function GlowTip({ tip, stat, risk, width, height }: { tip: Tip; stat?: RegionStat; risk: number; width: number; height: number }) {
  const top = Math.min(Math.max(8, tip.y + 14), Math.max(8, height - 110));
  const left = Math.min(Math.max(8, tip.x + 16), Math.max(8, width - 300));
  const cls = "glass-strong pointer-events-none absolute z-20 max-w-[290px] px-3.5 py-2.5 text-[13px] leading-snug text-ink";
  if (tip.kind === "lot" && tip.lot) {
    const l = tip.lot;
    return (
      <div className={cls} style={{ left, top }} role="tooltip">
        <div className="font-semibold">{shortTitle(l.title, 70)}</div>
        <div className="mt-0.5 text-ink-2">
          {l.amount_som ? fmtSom(l.amount_som) : ""} · {chipsOf(l).map((c) => tr(CHIP_META[c].label)).join(" · ")}
        </div>
      </div>
    );
  }
  if (tip.kind === "arc" && tip.arc) {
    const a = tip.arc;
    return (
      <div className={cls} style={{ left, top }} role="tooltip">
        <b>
          {tr("Guruh")} {a.group_id}:
        </b>{" "}
        {regionMeta(a.from)?.short} → {regionMeta(a.to)?.short} · {fmtInt(a.lots)} {tr("lot")}
        <div className="mt-0.5 text-[12px] text-muted">{tr("Bosing: guruhni ochish")}</div>
      </div>
    );
  }
  const meta = regionMeta(tip.code);
  return (
    <div className={cls} style={{ left, top }} role="tooltip">
      <div className="font-display text-[15px] font-bold">{meta?.full ?? tip.code}</div>
      <div>
        <b style={{ color: RED }}>{risk}</b> {tr("ta xavfli lot")}
      </div>
      {stat && (
        <div className="text-ink-2">
          {fmtInt(stat.deals)} {tr("ta savdo")} · {tr("past raqobat")} <b className="text-coral">{fmtPct(stat.low_comp_share)}</b> · {tr("navbatda")} {stat.queue_count}
        </div>
      )}
      <div className="text-[12px] text-muted">{tr("Bosing: shu viloyat lotlari")}</div>
    </div>
  );
}

/** Legend buckets from the REAL per-region risk-lot counts. */
export function riskBuckets(lots: RiskLot[]) {
  const m = new Map<string, number>();
  lots.forEach((l) => l.region && m.set(l.region, (m.get(l.region) ?? 0) + 1));
  const max = Math.max(0, ...m.values());
  const hi = Math.max(2, Math.ceil(max * 0.6));
  const mid = Math.max(1, Math.ceil(max * 0.25));
  return { hi, mid, regions: m.size, max };
}
