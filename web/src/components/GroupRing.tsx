import { useId, useMemo, useState, type MouseEvent as RMouseEvent } from "react";
import type { GroupEdge, GroupKind } from "../types";
import { fmtInt, fmtSom } from "../lib/format";
import { useElementWidth, useReducedMotion } from "../lib/useAsync";
import { tr } from "../lib/i18n";

export interface RingFirm {
  id: string;
  name: string;
  letter: string;
  label: string; // display name
  short: string; // second line on the node (≤14 chars)
}

/**
 * "Guruh halqasi": firms as glass pills on a ring; curved arrows = lots handed over (thickness = lots),
 * reciprocal pairs coral, faint dashed closed rings (cycles) with a drifting light particle.
 */
export function GroupRing({
  firms,
  edges,
  cycles,
  kind,
  selected,
  onSelect,
}: {
  firms: RingFirm[];
  edges: GroupEdge[];
  cycles: string[][]; // firm ids
  kind: GroupKind;
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const reduced = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [tip, setTip] = useState<{ x: number; y: number; e: GroupEdge } | null>(null);
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const focusNode = hoverNode ?? selected;
  const dense = firms.length >= 6;
  const isCobid = (e: GroupEdge) => e.type === "cobid_loss" || (!e.type && kind === "always_loser");

  const compact = width > 0 && width < 560;
  const few = firms.length <= 3;
  const height = Math.round(Math.max(few ? 240 : 320, Math.min(width * (compact ? (few ? 0.7 : 0.95) : few ? 0.5 : 0.66), few ? 380 : 560)));
  const nodeW = compact ? 112 : 176;
  const nodeH = compact ? 48 : 60;

  const pos = useMemo(() => {
    const n = firms.length;
    const cx = width / 2;
    const cy = height / 2;
    const R = Math.max(60, Math.min(cx - nodeW / 2 - 8, cy - nodeH / 2 - 14));
    const m = new Map<string, [number, number]>();
    if (n === 2) {
      // side by side with a curved edge between them
      const dx = Math.min(R * 1.1, width / 2 - nodeW / 2 - 12);
      m.set(firms[0].id, [cx - dx, cy]);
      m.set(firms[1].id, [cx + dx, cy]);
      return m;
    }
    firms.forEach((f, i) => {
      // n=3 → triangle; ellipse stretched horizontally to use the card width
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const rx = Math.min(width / 2 - nodeW / 2 - 8, R * 1.35);
      m.set(f.id, [cx + rx * Math.cos(a), cy + R * Math.sin(a)]);
    });
    return m;
  }, [firms, width, height, nodeW, nodeH]);

  const maxLots = Math.max(1, ...edges.map((e) => e.lots));
  const geom = useMemo(
    () =>
      edges
        .filter((e) => e.lots > 0 && pos.has(e.from) && pos.has(e.to))
        .map((e, i) => {
          const p1 = pos.get(e.from)!;
          const p2 = pos.get(e.to)!;
          const dx = p2[0] - p1[0];
          const dy = p2[1] - p1[1];
          const len = Math.hypot(dx, dy) || 1;
          // route edges OUTSIDE the ring: normal points away from the ring centre; the reverse
          // direction of a reciprocal pair gets a wider bend so the two arrows never overlap
          let nx = dy / len;
          let ny = -dx / len;
          const mx0 = (p1[0] + p2[0]) / 2 - width / 2;
          const my0 = (p1[1] + p2[1]) / 2 - height / 2;
          if (nx * mx0 + ny * my0 < 0) {
            nx = -nx;
            ny = -ny;
          }
          const twin = edges.some((o) => o.from === e.to && o.to === e.from);
          const second = twin && e.from > e.to;
          const bend = firms.length === 2 ? len * 0.45 + 20 : len * 0.14 + (compact ? 8 : 14) + (second ? (compact ? 16 : 26) : 0);
          const c: [number, number] = [(p1[0] + p2[0]) / 2 + nx * bend, (p1[1] + p2[1]) / 2 + ny * bend];
          const trim = (p: [number, number], toward: [number, number], extra: number): [number, number] => {
            const ux = toward[0] - p[0];
            const uy = toward[1] - p[1];
            const l = Math.hypot(ux, uy) || 1;
            const hw = nodeW / 2;
            const hh = nodeH / 2;
            const r = Math.min(Math.abs(hw / ((ux / l) || 1e-6)), Math.abs(hh / ((uy / l) || 1e-6))) + extra;
            return [p[0] + (ux / l) * r, p[1] + (uy / l) * r];
          };
          // offset parallel / reciprocal edges so arrowheads never sit on top of each other
          const off = compact ? 4 : 6;
          const a0 = trim(p1, c, 4);
          const b0 = trim(p2, c, 9);
          const a: [number, number] = [a0[0] + nx * off, a0[1] + ny * off];
          const b: [number, number] = [b0[0] + nx * off, b0[1] + ny * off];
          const d = `M${a[0].toFixed(1)},${a[1].toFixed(1)} Q${c[0].toFixed(1)},${c[1].toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)}`;
          const side = compact ? 10 : 16; // keep the bubble beside the edge, not on it
          const mid: [number, number] = [0.25 * a[0] + 0.5 * c[0] + 0.25 * b[0] + nx * side, 0.25 * a[1] + 0.5 * c[1] + 0.25 * b[1] + ny * side];
          const w = (compact ? 1.2 : 1.6) + (e.lots / maxLots) * (compact ? 2.6 : 4.2);
          return { e, i, d, mid, w };
        }),
    [edges, pos, nodeW, nodeH, compact, maxLots],
  );

  const touches = (e: GroupEdge) => !focusNode || e.from === focusNode || e.to === focusNode;
  // dense rings: only the strong (>=2 lots) links until a firm is hovered / selected
  const visible = (e: GroupEdge) => (focusNode ? true : !dense || e.lots >= 2);
  const tipAt = (ev: RMouseEvent, e: GroupEdge) => {
    const box = (ev.currentTarget as Element).closest("[data-ring]")?.getBoundingClientRect();
    if (box) setTip({ x: ev.clientX - box.left, y: ev.clientY - box.top, e });
  };
  const letter = (id: string) => firms.find((f) => f.id === id)?.letter ?? "?";
  const P = (s: string) => `${uid}${s}`;

  return (
    <div ref={ref} data-ring className="relative w-full select-none" style={{ height: width ? height : 420 }} onMouseLeave={() => setTip(null)}>
      {width > 0 && (
        <svg width={width} height={height} className="block overflow-visible" role="img" aria-label={`Guruh halqasi: ${firms.length} ta firma, ${edges.length} ta yo‘nalish`}>
          <defs>
            {(["blue", "coral"] as const).map((k) => (
              <marker key={k} id={P(k)} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 L2.5,5 Z" fill={k === "blue" ? "#2f6bff" : "#ec5f4f"} />
              </marker>
            ))}
            <linearGradient id={P("gb")} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#7aa6ff" />
              <stop offset="1" stopColor="#2f6bff" />
            </linearGradient>
            <linearGradient id={P("gc")} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f7a562" />
              <stop offset="1" stopColor="#ec5f4f" />
            </linearGradient>
            <filter id={P("glow")} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
            <filter id={P("node")} x="-20%" y="-30%" width="140%" height="180%">
              <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor="#1d2f6b" floodOpacity=".18" />
            </filter>
          </defs>

          {/* faint dashed closed rings (cycles) */}
          {cycles.slice(0, 8).map((cyc, ci) => {
            const pts = cyc.map((id) => pos.get(id)).filter((p): p is [number, number] => !!p);
            if (pts.length < 2) return null;
            const d = `M${pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" L")} Z`;
            return (
              <g key={ci} pointerEvents="none">
                <path d={d} fill="none" stroke="#8fb0ff" strokeOpacity=".35" strokeWidth="1.2" strokeDasharray="3 6" />
                {!reduced && (
                  <circle r="2.6" fill="#fff" opacity=".9">
                    <animateMotion dur={`${7 + ci * 1.3}s`} repeatCount="indefinite" path={d} />
                  </circle>
                )}
              </g>
            );
          })}

          {/* edges */}
          {geom.map(({ e, i, d, w }) => {
            if (!visible(e)) return null;
            const coral = e.reciprocal;
            const on = touches(e);
            const dash = isCobid(e) ? "7 6" : undefined;
            return (
              <g key={i} opacity={on ? 1 : 0.18} style={{ transition: "opacity .2s" }}>
                <path d={d} fill="none" stroke={coral ? "#ec5f4f" : "#2f6bff"} strokeOpacity=".1" strokeWidth={w + 6} strokeLinecap="round" pointerEvents="none" />
                <path d={d} fill="none" stroke={`url(#${P(coral ? "gc" : "gb")})`} strokeWidth={w} strokeLinecap="round" strokeDasharray={dash} markerEnd={`url(#${P(coral ? "coral" : "blue")})`} pointerEvents="none" />
                {!reduced && on && (
                  <circle r={Math.max(2.2, w * 0.42)} fill="#fff" pointerEvents="none">
                    <animateMotion dur={`${2.2 + (i % 4) * 0.35}s`} begin={`${-(i * 0.45)}s`} repeatCount="indefinite" path={d} />
                  </circle>
                )}
                <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(14, w + 10)} className="cursor-help" onMouseMove={(ev) => tipAt(ev, e)} onMouseLeave={() => setTip(null)} />
              </g>
            );
          })}

          {/* lot pills */}
          {(() => {
            const placed: [number, number][] = [];
            return geom
              .slice()
              .sort((a, b) => b.e.lots - a.e.lots)
              .filter(({ e, mid }) => {
                if (!visible(e)) return false;
                if (geom.length > 8 && e.lots < 2 && !(focusNode && touches(e))) return false;
                if (placed.some(([x, y]) => Math.abs(x - mid[0]) < 62 && Math.abs(y - mid[1]) < 22)) return false;
                placed.push(mid);
                return true;
              });
          })().map(({ e, i, mid }) => {
            const label = isCobid(e) ? `${e.lots} marta birga · ${letter(e.from)} yutgan` : `${e.lots} ta lot`;
            const w = label.length * (compact ? 6.2 : 7.2) + 16;
            const h = compact ? 20 : 24;
            return (
              <g key={`l${i}`} pointerEvents="none" opacity={touches(e) ? 1 : 0.2}>
                <rect x={mid[0] - w / 2} y={mid[1] - h / 2} width={w} height={h} rx={h / 2} fill={e.reciprocal ? "#fdecea" : "#fff"} fillOpacity=".95" stroke="#fff" />
                <text x={mid[0]} y={mid[1] + (compact ? 4 : 4.5)} textAnchor="middle" fontSize={compact ? 11 : 12.5} fontWeight={700} fill={e.reciprocal ? "#b2392b" : "#1d47b8"}>
                  {label}
                </text>
              </g>
            );
          })}

          {/* one explanatory callout on the strongest reciprocal hand-over */}
          {(() => {
            const g = geom.filter(({ e }) => e.reciprocal && !isCobid(e) && visible(e)).sort((x, y) => y.e.lots - x.e.lots)[0];
            if (!g || compact) return null;
            const label = "rad etdi → zahira g‘olibga o‘tdi";
            const w = label.length * 7 + 26;
            const x = Math.min(Math.max(g.mid[0] - w / 2, 6), width - w - 6);
            const y = Math.max(6, g.mid[1] - 58);
            return (
              <g pointerEvents="none">
                <path d={`M${g.mid[0]},${g.mid[1] - 14} L${g.mid[0]},${y + 30}`} stroke="#ec5f4f" strokeWidth="1.4" strokeDasharray="2 3" />
                <rect x={x} y={y} width={w} height={30} rx={15} fill="#fff" fillOpacity=".96" stroke="#f6c4bc" filter={`url(#${P("node")})`} />
                <text x={x + w / 2} y={y + 19.5} textAnchor="middle" fontSize="13" fontWeight={700} fill="#13234b">
                  {label}
                </text>
              </g>
            );
          })()}

          {/* nodes */}
          {firms.map((f) => {
            const p = pos.get(f.id);
            if (!p) return null;
            const sel = selected === f.id;
            const hot = edges.some((e) => e.reciprocal && (e.from === f.id || e.to === f.id));
            return (
              <g
                key={f.id}
                transform={`translate(${p[0] - nodeW / 2} ${p[1] - nodeH / 2})`}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-pressed={sel}
                aria-label={`${f.label}: lotlarni filtrlash`}
                onClick={() => onSelect(sel ? null : f.id)}
                onMouseEnter={() => setHoverNode(f.id)}
                onMouseLeave={() => setHoverNode(null)}
                onFocus={() => setHoverNode(f.id)}
                onBlur={() => setHoverNode(null)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect(sel ? null : f.id);
                  }
                }}
              >
                <title>{f.name}</title>
                <rect x={-4} y={-4} width={nodeW + 8} height={nodeH + 8} rx={(nodeH + 8) / 2} fill={hot ? "#ffd9d2" : "#cfdcff"} opacity=".45" filter={`url(#${P("glow")})`} />
                <rect width={nodeW} height={nodeH} rx={nodeH / 2} fill={hot ? "#fff6f4" : "#fff"} fillOpacity=".94" stroke={sel ? "#1f5bf0" : "#fff"} strokeWidth={sel ? 2.5 : 1.5} filter={`url(#${P("node")})`} />
                <circle cx={nodeH / 2} cy={nodeH / 2} r={nodeH / 2 - 7} fill={hot ? "#fdecea" : "#e7eeff"} />
                <text x={nodeH / 2} y={nodeH / 2 + (compact ? 4.5 : 6)} textAnchor="middle" fontSize={compact ? 13 : 17} fontWeight={800} fill={hot ? "#b2392b" : "#1f5bf0"} style={{ fontFamily: "var(--font-display)" }}>
                  {f.letter}
                </text>
                <text x={nodeH - 4} y={nodeH / 2 - (compact ? 2 : 3)} fontSize={compact ? 12 : 14.5} fontWeight={800} fill="#13234b" style={{ fontFamily: "var(--font-display)" }}>
                  Firma {f.letter}
                </text>
                <text x={nodeH - 4} y={nodeH / 2 + (compact ? 11 : 14)} fontSize={compact ? 10 : 12} fontWeight={600} fill="#4b5878">
                  {truncate(f.short, compact ? 10 : 14)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {width > 0 && dense && !focusNode && edges.some((e) => e.lots < 2) && (
        <p className="pointer-events-none absolute bottom-1 left-2 text-[12.5px] text-muted">{tr("1 lotlik bog‘lanishlar yashirilgan — firma ustiga olib boring")}</p>
      )}
      {tip && (
        <div className="glass-strong pointer-events-none absolute z-20 w-[240px] px-4 py-3 text-[13px] leading-relaxed text-ink" style={{ left: Math.min(Math.max(6, tip.x + 14), width - 246), top: Math.min(tip.y + 12, height - 110) }} role="tooltip">
          <div className="font-display text-[14px] font-bold">
            {letter(tip.e.from)} → {letter(tip.e.to)} · {fmtInt(tip.e.lots)} ta lot
          </div>
          <div className="text-ink-2">{isCobid(tip.e) ? `${tip.e.lots} marta birga qatnashgan · ${letter(tip.e.from)} yutgan` : "rad etdi → zahira g‘olibga o‘tdi"}</div>
          <div className="text-ink-2">{fmtSom(tip.e.amount_som)}</div>
          {tip.e.reciprocal && <div className="mt-1 text-[12px] font-semibold text-[#b2392b]">{tr("ikki tomonlama")}</div>}
        </div>
      )}
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, Math.max(3, n - 1))}…` : s;
}
