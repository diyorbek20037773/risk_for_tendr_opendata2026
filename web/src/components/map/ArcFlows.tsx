import type { MouseEvent as RMouseEvent } from "react";
import type { MapArc } from "./mapData";

export interface ArcGeom {
  a: MapArc;
  i: number;
  d: string;
  pa: [number, number];
  pb: [number, number];
  /** approximate path length, px */
  len: number;
}

const f3 = (n: number) => n.toFixed(3);

/** Arc stroke width: thickness = number of lots the group won in the second region. */
export const arcWidth = (lots: number, k: number) => (1.1 + Math.sqrt(Math.max(1, lots)) * 0.62) * Math.max(0.8, k);

/**
 * Cross-region links: one arc = one suspicious group that won lots in both regions (arcs.parquet).
 * The comet travels in time order (first region -> later region). Speed is constant, so the comet carries no extra
 * meaning; the timing offset is only spread by index so arcs do not fire in unison. SMIL: no React render per frame.
 */
export function ArcFlows({
  arcs,
  reduced,
  k,
  P,
  hover,
  onHover,
  onLeave,
  onTap,
  onOpen,
  onFocusArc,
  label,
}: {
  arcs: ArcGeom[];
  reduced: boolean;
  k: number;
  P: (s: string) => string;
  hover: number | null;
  onHover: (e: RMouseEvent, g: ArcGeom) => void;
  onLeave: () => void;
  onTap: (e: RMouseEvent, g: ArcGeom) => void;
  onOpen: (g: ArcGeom) => void;
  onFocusArc: (g: ArcGeom) => void;
  label: (a: MapArc) => string;
}) {
  const n = arcs.length || 1;
  return (
    <g>
      {arcs.map((g) => {
        const { a, i, d } = g;
        const w = arcWidth(a.lots, k);
        const on = hover === null || hover === i;
        const hot = hover === i;
        const speed = 150 * Math.max(0.7, k); // px/s
        const travel = Math.max(1.4, g.len / speed);
        const rest = 2.2;
        const T = travel + rest;
        const kh = travel / T;
        const begin = -((i / n) * T * 2.3) % T;
        const common = { dur: `${T.toFixed(2)}s`, begin: `${begin.toFixed(2)}s`, repeatCount: "indefinite" as const };
        const motion = { path: d, keyPoints: "0;1;1", keyTimes: `0;${f3(kh)};1`, calcMode: "linear" as const };
        const fade = { attributeName: "opacity", keyTimes: `0;0.02;${f3(kh)};${f3(Math.min(0.999, kh + 0.01))};1` };
        return (
          <g key={`${a.group_id}-${a.from}-${a.to}`} opacity={on ? 1 : 0.22} style={{ transition: "opacity .2s" }} data-map-arc={a.group_id}>
            <path d={d} fill="none" stroke={`url(#${P(`arc${i}`)})`} strokeWidth={w * (hot ? 6 : 4.5)} strokeOpacity={hot ? 0.3 : 0.14} strokeLinecap="round" pointerEvents="none" />
            <path d={d} fill="none" stroke={`url(#${P(`arc${i}`)})`} strokeWidth={hot ? w * 1.4 : w} strokeLinecap="round" markerEnd={a.direction === "time" ? `url(#${P("arrow")})` : undefined} pointerEvents="none" />
            {!reduced && (
              <g pointerEvents="none">
                <circle r={1.6 * k + 0.5} fill="#b9a2f7" opacity={0}>
                  <animateMotion {...motion} dur={common.dur} begin={`${(begin + 0.12).toFixed(2)}s`} repeatCount="indefinite" />
                  <animate {...fade} values="0;.55;.55;0;0" dur={common.dur} begin={`${(begin + 0.12).toFixed(2)}s`} repeatCount="indefinite" />
                </circle>
                <circle r={4.2 * k + 1} fill="#fff" opacity={0}>
                  <animateMotion {...motion} {...common} />
                  <animate {...fade} values="0;.8;.8;0;0" {...common} />
                </circle>
                <circle r={2 * k + 0.6} fill="#fff" opacity={0}>
                  <animateMotion {...motion} {...common} />
                  <animate {...fade} values="0;1;1;0;0" {...common} />
                </circle>
              </g>
            )}
            <path
              d={d}
              fill="none"
              stroke="transparent"
              strokeWidth={18}
              className="cursor-pointer"
              style={{ outline: "none" }} // focus is shown by the arc highlight + tooltip
              pointerEvents="stroke"
              onMouseMove={(e) => onHover(e, g)}
              onMouseLeave={onLeave}
              onClick={(e) => onTap(e, g)}
              tabIndex={0}
              role="link"
              aria-label={label(a)}
              onFocus={() => onFocusArc(g)}
              onBlur={onLeave}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onOpen(g);
                }
              }}
            />
          </g>
        );
      })}
    </g>
  );
}
