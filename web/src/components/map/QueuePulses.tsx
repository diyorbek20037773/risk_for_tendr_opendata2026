import type { MouseEvent as RMouseEvent } from "react";
import type { MapPulse } from "./mapData";

export interface PulseGeom {
  p: MapPulse;
  rank: number; // 1-based position in today's queue
  x: number;
  y: number;
}

/** Distance between markers of one region (= their hit diameter). */
export const pulseGap = (k: number) => Math.max(13, 14 * k);

/** Lay out today's queue cases at their region anchor; several cases in one region sit in a short row. */
export function layoutPulses(pulses: MapPulse[], anchorOf: (code: string) => [number, number] | undefined, k: number): PulseGeom[] {
  const byRegion = new Map<string, { p: MapPulse; rank: number }[]>();
  pulses.forEach((p, i) => {
    if (!p.region) return;
    const arr = byRegion.get(p.region) ?? [];
    arr.push({ p, rank: i + 1 });
    byRegion.set(p.region, arr);
  });
  const out: PulseGeom[] = [];
  const gap = pulseGap(k); // = hit diameter, so neighbours never cover each other
  byRegion.forEach((arr, code) => {
    const a = anchorOf(code);
    if (!a) return;
    arr.forEach((it, j) => out.push({ ...it, x: a[0] + (j - (arr.length - 1) / 2) * gap, y: a[1] }));
  });
  return out;
}

/**
 * One marker per case in today's inspector queue (same list as /navbat). Coral dot = open case (pulses),
 * muted dot = already decided, blue diamond = referred by a commission member, violet dot = added by the NeoTech
 * agent (only agent rows with a known region are sent). Click opens the lot.
 */
export function QueuePulses({
  pulses,
  k,
  gap,
  reduced,
  hover,
  onHover,
  onLeave,
  onOpen,
  onFocusPulse,
}: {
  pulses: PulseGeom[];
  k: number;
  gap: number;
  reduced: boolean;
  hover: string | null;
  onHover: (e: RMouseEvent, g: PulseGeom) => void;
  onLeave: () => void;
  onOpen: (g: PulseGeom) => void;
  onFocusPulse: (g: PulseGeom) => void;
}) {
  return (
    <g>
      {pulses.map((g) => {
        const { p, x, y } = g;
        const open = !p.status || p.status === "open";
        const s = Math.max(0.8, k);
        const r = (3.3 + Math.min(1, (p.score ?? 0) / 60) * 1.8) * s;
        const color = p.from_commission ? "#2f6bff" : !open ? "#8a96b3" : p.source === "agent" ? "#7c5cf0" : "#ef5d4c";
        const hot = hover === p.lot_id;
        return (
          <g
            key={p.lot_id}
            data-map-pulse={p.lot_id}
            className="cursor-pointer"
            style={{ outline: "none" }} // focus is shown by the enlarged marker + tooltip
            pointerEvents="all"
            role="link"
            tabIndex={0}
            aria-label={`Navbatdagi ${g.rank}-holat${p.from_commission ? " (komissiyadan)" : p.source === "agent" ? " (agent tavsiyasi)" : ""}: lotni ochish`}
            onMouseMove={(e) => onHover(e, g)}
            onMouseLeave={onLeave}
            onClick={() => onOpen(g)}
            onFocus={() => onFocusPulse(g)}
            onBlur={onLeave}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpen(g);
              }
            }}
          >
            <circle cx={x} cy={y} r={gap / 2} fill="transparent" data-hit />
            {open && !reduced && (
              <circle cx={x} cy={y} r={r * 1.15} fill="none" stroke={color} strokeWidth="1.5" pointerEvents="none" className="map-pulse" style={{ animationDelay: `${((g.rank * 0.37) % 2.6).toFixed(2)}s` }} />
            )}
            {p.from_commission ? (
              <path d={`M${x},${y - r * 1.35} L${x + r * 1.35},${y} L${x},${y + r * 1.35} L${x - r * 1.35},${y} Z`} fill={color} stroke="#fff" strokeWidth={hot ? 2.6 : 1.8} strokeLinejoin="round" pointerEvents="none" />
            ) : (
              <circle cx={x} cy={y} r={hot ? r * 1.25 : r} fill={color} stroke="#fff" strokeWidth={1.8} pointerEvents="none" style={{ transition: "r .15s" }} />
            )}
            <circle cx={x - r * 0.28} cy={y - r * 0.3} r={r * 0.34} fill="#fff" opacity=".7" pointerEvents="none" />
          </g>
        );
      })}
    </g>
  );
}
