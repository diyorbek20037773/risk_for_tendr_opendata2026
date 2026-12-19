// Force-directed procurement network. Ported from NeoTech "Risk" (Tarmoq tahlili: NeoTech (Risk)),
// restyled for our glass UI: shapes = node type, colour = descriptive community or signal level.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import { forceX, forceY } from "d3-force-3d";
import type { NetEdgeType, NetGraph, NetLink, NetNode, NetNodeType } from "../api";

export type ColorMode = "cluster" | "risk";

export const NET_COLORS = {
  ink: "#13234b",
  muted: "#4b5878",
  faint: "#75819f",
  primary: "#1f5bf0",
  red: "#ec5f4f",
  green: "#2bb3a8",
  bg: "rgba(247,249,254,0.55)",
  labelBg: "rgba(255,255,255,0.88)",
  edge: "rgba(117,129,159,0.45)",
  clusters: ["#2f6bff", "#8b5cf6", "#1fae74", "#f2a52a", "#0ea5c6", "#e8618c", "#5b6ee1", "#b7791f", "#2bb3a8", "#7c8aa5"],
};

export const EDGE_LABEL: Record<NetEdgeType, string> = {
  contract: "Shartnoma",
  cobid: "Birga qatnashish",
  handoff: "Lotni topshirish (rad etish → zaxira)",
  sells: "Tovar guruhi",
  located: "Hudud",
};

export const TYPE_LABEL: Record<NetNodeType, string> = {
  supplier: "Yetkazib beruvchi",
  customer: "Buyurtmachi",
  category: "Tovar guruhi",
  region: "Hudud",
};

export const EDGE_DASH: Record<NetEdgeType, number[] | null> = {
  contract: null,
  cobid: [5, 3],
  handoff: null,
  sells: [1.5, 3],
  located: [2, 2],
};

/** "#rrggbb" + alpha -> rgba(); other colour strings are returned unchanged. */
export function withAlpha(c: string, a: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return c;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function edgeColor(type: NetEdgeType, strong = false): string {
  const c = NET_COLORS;
  switch (type) {
    case "cobid":
      return withAlpha(c.clusters[1], strong ? 0.95 : 0.7);
    case "handoff":
      return withAlpha(c.ink, strong ? 0.95 : 0.75);
    case "sells":
      return withAlpha(c.clusters[3], strong ? 0.95 : 0.6);
    case "located":
      return withAlpha(c.faint, strong ? 0.8 : 0.35);
    default:
      return strong ? withAlpha(c.muted, 0.9) : c.edge;
  }
}

export const clusterColor = (cluster: number) => NET_COLORS.clusters[Math.abs(cluster ?? 0) % NET_COLORS.clusters.length];

export function nodeColor(n: Pick<NetNode, "cluster" | "risk_level">, mode: ColorMode) {
  if (mode === "risk") return n.risk_level === "qizil" ? NET_COLORS.red : NET_COLORS.green;
  return clusterColor(n.cluster);
}

export function drawShape(ctx: CanvasRenderingContext2D, type: NetNodeType, x: number, y: number, r: number) {
  ctx.beginPath();
  if (type === "customer") {
    ctx.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76);
  } else if (type === "category") {
    ctx.moveTo(x, y - r * 1.1);
    ctx.lineTo(x + r, y + r * 0.8);
    ctx.lineTo(x - r, y + r * 0.8);
    ctx.closePath();
  } else if (type === "region") {
    ctx.moveTo(x, y - r * 1.15);
    ctx.lineTo(x + r * 1.15, y);
    ctx.lineTo(x, y + r * 1.15);
    ctx.lineTo(x - r * 1.15, y);
    ctx.closePath();
  } else {
    ctx.arc(x, y, r, 0, 2 * Math.PI);
  }
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 300, h: 300 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect;
      setSize({ w: Math.max(200, Math.floor(r.width)), h: Math.max(200, Math.floor(r.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

type N = NodeObject<NetNode>;
type L = LinkObject<NetNode, NetLink>;
const idOf = (x: L["source"]) => (typeof x === "object" && x ? String((x as N).id) : String(x));

export default function NetCanvas({
  data,
  colorMode = "cluster",
  selected = null,
  onSelect,
  centerId,
  labelTop = 15,
  ariaLabel,
  highlight = null,
}: {
  data: NetGraph;
  colorMode?: ColorMode;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  centerId?: string;
  labelTop?: number;
  ariaLabel?: string;
  /** Tarmoq → Halqalar: firms of the chosen ring get an amber halo; the rest is dimmed until hover/selection. */
  highlight?: Set<string> | null;
}) {
  const fgRef = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const { ref, w, h } = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);

  const graphData = useMemo(
    () => ({
      nodes: data.nodes.map((n) => (n.id === centerId ? { ...n, fx: 0, fy: 0 } : { ...n })),
      links: data.links.map((l) => ({ ...l })),
    }),
    [data, centerId],
  );
  const maxSize = useMemo(() => Math.max(1, ...data.nodes.map((n) => n.size || 0)), [data]);
  const radius = useCallback((n: NetNode) => (n.id === centerId ? 15 : 3.5 + Math.sqrt((n.size || 0) / maxSize) * 12), [maxSize, centerId]);
  const labelled = useMemo(
    () => new Set([...data.nodes].sort((a, b) => (b.pagerank || 0) - (a.pagerank || 0)).slice(0, labelTop).map((n) => n.id)),
    [data, labelTop],
  );
  const neighbours = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of data.links) {
      const a = String(l.source);
      const b = String(l.target);
      if (!m.has(a)) m.set(a, new Set());
      if (!m.has(b)) m.set(b, new Set());
      m.get(a)!.add(b);
      m.get(b)!.add(a);
    }
    return m;
  }, [data]);
  const active = selected ?? hover;
  const activeSet = useMemo(() => (active ? new Set([active, ...(neighbours.get(active) ?? [])]) : null), [active, neighbours]);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fg.d3Force("charge") as any)?.strength?.((n: NetNode) => -40 - radius(n) * 10);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fg.d3Force("link") as any)?.distance?.((l: { source: NetNode; target: NetNode }) => 24 + radius(l.source) + radius(l.target));
    const g = data.nodes.length > 120 ? 0.05 : 0.08;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fg.d3Force("x", forceX(0).strength(g) as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fg.d3Force("y", forceY(0).strength(g) as any);
    fg.d3ReheatSimulation();
    const timers = [800, 2000, 3800].map((ms) => window.setTimeout(() => fgRef.current?.zoomToFit(400, 30), ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [graphData, radius, data.nodes.length]);

  // Re-fit when the container is resized (side panel opening, window resize).
  useEffect(() => {
    const t = window.setTimeout(() => fgRef.current?.zoomToFit(300, 30), 120);
    return () => window.clearTimeout(t);
  }, [w, h]);

  const paint = useCallback(
    (node: N, ctx: CanvasRenderingContext2D, scale: number) => {
      const n = node as unknown as NetNode & { x: number; y: number };
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      const r = radius(n);
      const ringOn = !!highlight && highlight.size > 0;
      const inRing = ringOn && highlight!.has(n.id);
      const dim = activeSet ? !activeSet.has(n.id) : ringOn && !inRing;
      ctx.globalAlpha = dim ? (activeSet ? 0.15 : 0.28) : 1;
      if (inRing) {
        drawShape(ctx, n.type, n.x, n.y, r + 4 / scale + 3);
        ctx.lineWidth = 3.2 / scale;
        ctx.strokeStyle = "#f2a33a";
        ctx.stroke();
      }
      if (n.id === selected || n.id === centerId) {
        drawShape(ctx, n.type, n.x, n.y, r + 5 / scale + 2);
        ctx.fillStyle = withAlpha(NET_COLORS.primary, 0.22);
        ctx.fill();
      }
      drawShape(ctx, n.type, n.x, n.y, r);
      ctx.fillStyle = nodeColor(n, colorMode);
      ctx.fill();
      if (colorMode === "cluster" && n.risk_level === "qizil") {
        ctx.lineWidth = 2.5 / scale;
        ctx.strokeStyle = NET_COLORS.red;
      } else {
        ctx.lineWidth = 1 / scale;
        ctx.strokeStyle = "#ffffff";
      }
      ctx.stroke();
      const show =
        !dim &&
        (scale > 2.6 || labelled.has(n.id) || inRing || n.id === active || n.id === centerId || (activeSet !== null && activeSet.size <= 15 && activeSet.has(n.id)));
      if (show) {
        const fs = Math.max(12 / scale, 2.5);
        ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const label = n.label.length > 32 ? `${n.label.slice(0, 30)}…` : n.label;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = NET_COLORS.labelBg;
        ctx.fillRect(n.x - tw / 2 - 2 / scale, n.y + r + 2 / scale, tw + 4 / scale, fs + 3 / scale);
        ctx.fillStyle = NET_COLORS.ink;
        ctx.fillText(label, n.x, n.y + r + 3 / scale);
      }
      ctx.globalAlpha = 1;
    },
    [radius, activeSet, selected, centerId, colorMode, labelled, active, highlight],
  );

  const area = useCallback(
    (node: N, color: string, ctx: CanvasRenderingContext2D) => {
      const n = node as unknown as NetNode & { x: number; y: number };
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      drawShape(ctx, n.type, n.x, n.y, radius(n) + 3);
      ctx.fillStyle = color;
      ctx.fill();
    },
    [radius],
  );

  return (
    <div ref={ref} className="relative h-full w-full" role="img" aria-label={ariaLabel ?? `Tarmoq grafi: ${data.nodes.length} ta tugun, ${data.links.length} ta bog‘lanish`}>
      <ForceGraph2D<NetNode, NetLink>
        ref={fgRef}
        width={w}
        height={h}
        graphData={graphData}
        backgroundColor={NET_COLORS.bg}
        nodeId="id"
        nodeLabel={(n) => `${n.label} · ${TYPE_LABEL[n.type] ?? n.type}`}
        nodeCanvasObject={paint}
        nodePointerAreaPaint={area}
        linkColor={(l) => {
          const ty = (l as NetLink).type;
          if (!activeSet) {
            if (highlight && highlight.size > 0) return highlight.has(idOf(l.source)) && highlight.has(idOf(l.target)) ? edgeColor(ty, true) : withAlpha(NET_COLORS.faint, 0.12);
            return edgeColor(ty);
          }
          const on = idOf(l.source) === active || idOf(l.target) === active;
          return on ? edgeColor(ty, true) : withAlpha(NET_COLORS.faint, 0.08);
        }}
        linkLineDash={(l) => EDGE_DASH[(l as NetLink).type] ?? null}
        linkWidth={(l) => 0.8 + Math.log2(Math.max(1, (l as NetLink).weight)) * 0.9}
        linkDirectionalArrowLength={(l) => ((l as NetLink).type === "handoff" ? 6 : 0)}
        linkDirectionalArrowRelPos={0.92}
        linkDirectionalArrowColor={() => withAlpha(NET_COLORS.ink, 0.9)}
        linkLabel={(l) => `${EDGE_LABEL[(l as NetLink).type] ?? (l as NetLink).type}: ${(l as NetLink).weight}`}
        onNodeClick={(n) => onSelect?.(String(n.id))}
        onNodeHover={(n) => setHover(n ? String(n.id) : null)}
        onBackgroundClick={() => onSelect?.(null)}
        cooldownTicks={160}
        d3AlphaDecay={0.035}
        minZoom={0.2}
        maxZoom={5}
        onEngineStop={() => fgRef.current?.zoomToFit(400, 30)}
      />
    </div>
  );
}
