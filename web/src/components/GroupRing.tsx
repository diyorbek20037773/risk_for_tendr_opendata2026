import { useId, useMemo, useState, type MouseEvent as RMouseEvent } from "react";
import { useElementWidth } from "../lib/useAsync";
import { tr } from "../lib/i18n";

export interface RingFirm {
  id: string;
  /** full display name for tooltips (already masked by the caller when Demo niqobi is on) */
  name: string;
  letter: string;
  /** the one short label drawn on the node ("Firma A" or a short public name) */
  label: string;
}

/** One line in the small pair graph. Colours are fixed per kind; thickness never encodes "strength". */
export interface RingLink {
  key: string;
  from: string;
  to: string;
  /** cobid: grey dashed (no direction) · handoff: blue arrow (documented winner change) · registry: purple solid */
  kind: "cobid" | "handoff" | "registry";
  /** number drawn on the line (lots); registry lines get a document icon instead */
  count?: number;
  /** tooltip title, e.g. "Birga qatnashgan · 6 lot" */
  label: string;
  /** tooltip second line */
  sub?: string;
}

export const LINK_COLOR = { cobid: "#75819f", handoff: "#0b4aa8", registry: "#5b21b6" } as const;

type Tip = { x: number; y: number; l: RingLink; pinned: boolean };

/**
 * Small firm graph (≤ 8 firms): one short label per node and no overlap (the ellipse grows taller until every pill has
 * room). Line details appear only on hover or tap; numbers on the lines are lot counts.
 */
export function GroupRing({ firms, links, selected, onSelect }: { firms: RingFirm[]; links: RingLink[]; selected: string | null; onSelect: (id: string | null) => void }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [tip, setTip] = useState<Tip | null>(null);
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const focusNode = hoverNode ?? selected;

  const compact = width > 0 && width < 560;
  const fs = compact ? 12.5 : 14;
  const maxChars = compact ? 12 : 18;
  const nodeH = compact ? 36 : 44;
  const pad = compact ? 26 : 34;

  /** Ellipse layout for a given pill width; grows the vertical radius until no two pills overlap. */
  const layout = (nodeW: number) => {
    const m = new Map<string, [number, number]>();
    const n = firms.length;
    const cx = width / 2;
    if (n <= 1) {
      const h = nodeH + pad * 2 + 40;
      firms.forEach((f) => m.set(f.id, [cx, h / 2]));
      return { pos: m, height: h, ry: 0 };
    }
    if (n === 2) {
      const h = nodeH + pad * 2 + 90;
      const dx = Math.max(nodeW / 2 + 20, Math.min(width / 2 - nodeW / 2 - 8, 220));
      m.set(firms[0].id, [cx - dx, h / 2]);
      m.set(firms[1].id, [cx + dx, h / 2]);
      return { pos: m, height: h, ry: 0 };
    }
    const rx = Math.max(nodeW / 2, width / 2 - nodeW / 2 - 6);
    const gapX = nodeW + 10;
    const gapY = nodeH + 12;
    const minRy = compact ? 80 : n <= 4 ? 110 : 140;
    let best = { ry: Infinity, off: 0 };
    for (const off of [0, Math.PI / n]) {
      for (let ry = minRy; ry <= 640; ry += 4) {
        const pts = firms.map((_, i) => {
          const a = -Math.PI / 2 + off + (i / n) * Math.PI * 2;
          return [rx * Math.cos(a), ry * Math.sin(a)];
        });
        let ok = true;
        for (let i = 0; i < n && ok; i++)
          for (let j = i + 1; j < n && ok; j++) if (Math.abs(pts[i][0] - pts[j][0]) < gapX && Math.abs(pts[i][1] - pts[j][1]) < gapY) ok = false;
        if (ok) {
          if (ry < best.ry) best = { ry, off };
          break;
        }
      }
    }
    if (!Number.isFinite(best.ry)) best = { ry: 9999, off: 0 };
    const ry = Math.min(best.ry, 640);
    const h = Math.round(2 * ry + nodeH + pad * 2);
    firms.forEach((f, i) => {
      const a = -Math.PI / 2 + best.off + (i / n) * Math.PI * 2;
      m.set(f.id, [cx + rx * Math.cos(a), h / 2 + ry * Math.sin(a)]);
    });
    return { pos: m, height: h, ry: best.ry };
  };

  // try the full short label, then a shorter one, then letter-only nodes: take the first that fits without overlap
  const { labels, nodeW, pos, height } = useMemo(() => {
    const maxRy = compact ? 230 : 260;
    let pick: { labels: Map<string, string>; nodeW: number; pos: Map<string, [number, number]>; height: number } | null = null;
    for (const chars of [maxChars, 9, 0]) {
      const labels = new Map(firms.map((f) => [f.id, chars ? truncate(f.label, chars) : ""]));
      const longest = chars ? Math.max(4, ...[...labels.values()].map((t) => t.length)) : 0;
      const w = chars ? Math.min(Math.max(80, Math.round(nodeH + longest * fs * 0.64 + 14)), width > 0 ? Math.max(80, width / 2 - 10) : 200) : nodeH;
      const l = layout(w);
      pick = { labels, nodeW: w, pos: l.pos, height: l.height };
      if (l.ry <= maxRy) break;
    }
    return pick!;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firms, width, nodeH, pad, compact, maxChars, fs]);

  const geom = useMemo(() => {
    const placed: [number, number][] = [];
    return links
      .filter((l) => pos.has(l.from) && pos.has(l.to) && l.from !== l.to)
      .map((l) => {
        const p1 = pos.get(l.from)!;
        const p2 = pos.get(l.to)!;
        const dx = p2[0] - p1[0];
        const dy = p2[1] - p1[1];
        const len = Math.hypot(dx, dy) || 1;
        let nx = dy / len;
        let ny = -dx / len;
        const mx0 = (p1[0] + p2[0]) / 2 - width / 2;
        const my0 = (p1[1] + p2[1]) / 2 - height / 2;
        if (nx * mx0 + ny * my0 < 0) {
          nx = -nx;
          ny = -ny;
        }
        // registry: straight; co-bid: slight bend; hand-offs bend more (the reverse direction even more)
        const twin = l.kind === "handoff" && links.some((o) => o.kind === "handoff" && o.from === l.to && o.to === l.from);
        const second = twin && l.from > l.to;
        const bend = l.kind === "registry" ? 0 : l.kind === "cobid" ? len * 0.06 + 4 : len * 0.12 + (compact ? 10 : 16) + (second ? (compact ? 14 : 22) : 0);
        const c: [number, number] = [
          Math.min(width - 4, Math.max(4, (p1[0] + p2[0]) / 2 + nx * bend)),
          Math.min(height - 4, Math.max(4, (p1[1] + p2[1]) / 2 + ny * bend)),
        ];
        const trim = (p: [number, number], toward: [number, number], extra: number): [number, number] => {
          const ux = toward[0] - p[0];
          const uy = toward[1] - p[1];
          const ll = Math.hypot(ux, uy) || 1;
          const r = Math.min(Math.abs(nodeW / 2 / (ux / ll || 1e-6)), Math.abs(nodeH / 2 / (uy / ll || 1e-6))) + extra;
          return [p[0] + (ux / ll) * r, p[1] + (uy / ll) * r];
        };
        const a = trim(p1, bend ? c : p2, 3);
        const b = trim(p2, bend ? c : p1, l.kind === "handoff" ? 8 : 3);
        const d = `M${a[0].toFixed(1)},${a[1].toFixed(1)} Q${c[0].toFixed(1)},${c[1].toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)}`;
        // badge position on the curve: middle first, then a third / two thirds, avoiding earlier badges
        const at = (t: number): [number, number] => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
        let mid = at(0.5);
        for (const t of [0.5, 0.36, 0.64, 0.28, 0.72]) {
          const q = at(t);
          if (!placed.some(([x, y]) => Math.abs(x - q[0]) < 26 && Math.abs(y - q[1]) < 22)) {
            mid = q;
            break;
          }
        }
        placed.push(mid);
        return { l, d, mid };
      });
  }, [links, pos, nodeW, nodeH, compact, width, height]);

  const touches = (l: RingLink) => !focusNode || l.from === focusNode || l.to === focusNode;
  const placeTip = (ev: RMouseEvent, l: RingLink, pinned: boolean) => {
    const box = (ev.currentTarget as Element).closest("[data-ring]")?.getBoundingClientRect();
    if (box) setTip({ x: ev.clientX - box.left, y: ev.clientY - box.top, l, pinned });
  };
  const P = (s: string) => `${uid}${s}`;
  const activeKey = tip?.l.key ?? null;
  const order = { cobid: 0, handoff: 1, registry: 2 } as const;

  return (
    <div ref={ref} data-ring className="relative w-full select-none" style={{ height: width ? height : 320 }} onMouseLeave={() => setTip((t) => (t?.pinned ? t : null))}>
      {width > 0 && (
        <svg width={width} height={height} className="block" role="img" aria-label={`Sxema: ${firms.length} ta firma, ${links.length} ta chiziq`}>
          <defs>
            <marker id={P("arrow")} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 L2.5,5 Z" fill={LINK_COLOR.handoff} />
            </marker>
            <filter id={P("node")} x="-20%" y="-30%" width="140%" height="180%">
              <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#1d2f6b" floodOpacity=".16" />
            </filter>
          </defs>

          <rect width={width} height={height} fill="transparent" onClick={() => setTip(null)} />

          {[...geom]
            .sort((x, y) => order[x.l.kind] - order[y.l.kind])
            .map(({ l, d, mid }) => {
              const on = activeKey ? activeKey === l.key : touches(l);
              const col = LINK_COLOR[l.kind];
              return (
                <g key={l.key} opacity={on ? 1 : 0.2} style={{ transition: "opacity .2s" }}>
                  {activeKey === l.key && <path d={d} fill="none" stroke={col} strokeOpacity=".18" strokeWidth={10} strokeLinecap="round" pointerEvents="none" />}
                  <path
                    d={d}
                    fill="none"
                    stroke={col}
                    strokeWidth={l.kind === "registry" ? 3 : l.kind === "handoff" ? 2 : 1.8}
                    strokeLinecap="round"
                    strokeDasharray={l.kind === "cobid" ? "6 5" : undefined}
                    markerEnd={l.kind === "handoff" ? `url(#${P("arrow")})` : undefined}
                    pointerEvents="none"
                  />
                  {l.kind === "registry" ? (
                    <g transform={`translate(${mid[0] - 11} ${mid[1] - 11})`} pointerEvents="none">
                      <circle cx={11} cy={11} r={11} fill="#fff" stroke={col} strokeWidth={1.5} />
                      <path d="M7.5 5.5h5l3 3v8h-8z M12.5 5.5v3h3" fill="none" stroke={col} strokeWidth={1.4} strokeLinejoin="round" />
                    </g>
                  ) : (
                    l.count != null && (
                      <g pointerEvents="none">
                        <rect x={mid[0] - 11} y={mid[1] - 9} width={22} height={18} rx={9} fill="#fff" stroke={col} strokeOpacity=".5" />
                        <text x={mid[0]} y={mid[1] + 4} textAnchor="middle" fontSize={11.5} fontWeight={700} fill={l.kind === "handoff" ? "#0f3dc0" : "#3d4866"}>
                          {l.count}
                        </text>
                      </g>
                    )
                  )}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={18}
                    className="cursor-pointer"
                    onMouseMove={(ev) => {
                      if (!tip?.pinned) placeTip(ev, l, false);
                    }}
                    onMouseLeave={() => setTip((t) => (t?.pinned ? t : null))}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      if (tip?.pinned && tip.l.key === l.key) setTip(null);
                      else placeTip(ev, l, true);
                    }}
                  />
                </g>
              );
            })}

          {firms.map((f) => {
            const p = pos.get(f.id);
            if (!p) return null;
            const sel = selected === f.id;
            const r = nodeH / 2 - 5;
            return (
              <g
                key={f.id}
                transform={`translate(${(p[0] - nodeW / 2).toFixed(1)} ${(p[1] - nodeH / 2).toFixed(1)})`}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                aria-pressed={sel}
                aria-label={`${f.label}: lotlarni filtrlash`}
                onClick={() => {
                  setTip(null);
                  onSelect(sel ? null : f.id);
                }}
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
                <rect width={nodeW} height={nodeH} rx={nodeH / 2} fill="#fff" fillOpacity=".97" stroke={sel ? "#0b4aa8" : "#e3e9f6"} strokeWidth={sel ? 2.5 : 1.2} filter={`url(#${P("node")})`} />
                <circle cx={nodeH / 2} cy={nodeH / 2} r={r} fill="#e7eeff" />
                <text x={nodeH / 2} y={nodeH / 2 + fs * 0.36} textAnchor="middle" fontSize={f.letter.length > 1 ? fs - 3 : fs} fontWeight={800} fill="#0b4aa8" style={{ fontFamily: "var(--font-display)" }}>
                  {f.letter}
                </text>
                <text x={nodeH + 2} y={nodeH / 2 + fs * 0.36} fontSize={fs} fontWeight={700} fill="#13234b" style={{ fontFamily: "var(--font-display)" }}>
                  {labels.get(f.id)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
      {tip && (
        <div
          className="glass-strong absolute z-20 w-[min(250px,calc(100%-12px))] px-4 py-3 text-[13px] leading-relaxed text-ink"
          style={{ left: Math.min(Math.max(6, tip.x + 14), Math.max(6, width - 256)), top: Math.max(4, Math.min(tip.y + 12, height - 110)), pointerEvents: tip.pinned ? "auto" : "none" }}
          role="tooltip"
        >
          <div className="font-display text-[14px] font-bold" style={{ color: tip.l.kind === "registry" ? LINK_COLOR.registry : undefined }}>
            {tip.l.label}
          </div>
          {tip.l.sub && <div className="text-ink-2">{tip.l.sub}</div>}
          {tip.pinned && (
            <button type="button" onClick={() => setTip(null)} className="mt-1 text-[12.5px] font-semibold text-primary hover:underline">
              {tr("Yopish")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Legend for the small pair graph (same words as the Tarmoq legend). */
export function RingLegend({ kinds }: { kinds: RingLink["kind"][] }) {
  const has = new Set(kinds);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 px-2 text-[12.5px] text-ink-2">
      {has.has("registry") && (
        <span className="flex items-center gap-1.5">
          <span className="h-[3px] w-6 rounded-full" style={{ background: LINK_COLOR.registry }} /> {tr("Binafsha chiziq — reestr maydoni mos")}
        </span>
      )}
      {has.has("cobid") && (
        <span className="flex items-center gap-1.5">
          <svg width="24" height="6" aria-hidden>
            <line x1="1" y1="3" x2="23" y2="3" stroke={LINK_COLOR.cobid} strokeWidth="2" strokeDasharray="5 4" />
          </svg>
          {tr("Punktir — bir lotda qatnashish")}
        </span>
      )}
      {has.has("handoff") && (
        <span className="flex items-center gap-1.5">
          <svg width="26" height="10" aria-hidden>
            <line x1="1" y1="5" x2="19" y2="5" stroke={LINK_COLOR.handoff} strokeWidth="2" />
            <polygon points="18,1 25,5 18,9" fill={LINK_COLOR.handoff} />
          </svg>
          {tr("Ko‘k strelka — hujjatdagi natija o‘zgarishi")}
        </span>
      )}
      <span className="text-muted">{tr("Raqam — lotlar soni. Chiziqni bosing — tafsilot.")}</span>
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, Math.max(3, n - 1))}…` : s;
}
