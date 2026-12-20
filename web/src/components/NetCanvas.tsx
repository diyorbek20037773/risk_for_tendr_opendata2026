// Force-directed procurement network. Ported from NeoTech "Risk" (Tarmoq tahlili: NeoTech (Risk)),
// restyled for our glass UI: shapes = node type, colour = descriptive community or signal level.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import { forceX, forceY } from "d3-force-3d";
import { NotFoundError, type NetEdgeType, type NetGraph, type NetLink, type NetNode, type NetNodeType } from "../api";
import { fmtInt, fmtSom } from "../lib/format";
import { useReducedMotion } from "../lib/useAsync";

export type ColorMode = "cluster" | "risk";

/** Three signal levels used across the app (red / amber / green). Derived only from real node fields:
 *  qizil = risk_level "qizil"; sariq = has high-signal lots but below the node threshold; yashil = no high-signal lots. */
export type Sig3 = "qizil" | "sariq" | "yashil";
export const SIG3_COLOR: Record<Sig3, string> = { qizil: "#F61718", sariq: "#F7F700", yashil: "#22C55E" };
export function sig3(n: { risk_level?: string | null; red_lots?: number | null }): Sig3 {
  if (n.risk_level === "qizil") return "qizil";
  return (n.red_lots ?? 0) > 0 ? "sariq" : "yashil";
}
/** Imperative camera controls for the page toolbar (zoom in / out / fit). */
export type NetControls = { zoomIn: () => void; zoomOut: () => void; fit: () => void };


/* ---- registry-link edges (winner–reserve linked in the company registry): our strongest, proven evidence ---- */
export type NetEdgeKind = NetEdgeType | "registry";
export type NetLinkX = Omit<NetLink, "type"> & {
  type: NetEdgeKind;
  fields?: string[];
  /** registry edges: registry date (YYYY-MM-DD), source ("orginfo" | "agent"), cross-role direction (source = winner) */
  as_of?: string | null;
  source_name?: string | null;
  cross_dir?: "winner_director" | "reserve_director" | "both" | null;
};
export type NetNodeX = NetNode & { registry?: boolean };
export type NetGraphX = Omit<NetGraph, "nodes" | "links"> & { nodes: NetNodeX[]; links: NetLinkX[]; registry_edges?: number; registry_firms?: string[]; pair?: string[] };

/** Concrete registry facts for a pair, e.g. "A rahbari = B ta’sischisi". `a` / `b` are the names used for the edge
 *  source (winner) and target (2nd place). Only WHICH field matches — never the value. */
export function regFacts(l: Pick<NetLinkX, "fields" | "cross_dir">, a: string, b: string): string[] {
  const out: string[] = [];
  const f = new Set(l.fields ?? []);
  if (f.has("same_founder")) out.push(`${a} ta’sischisi = ${b} ta’sischisi`);
  if (f.has("same_director")) out.push(`${a} rahbari = ${b} rahbari`);
  if (f.has("cross_role"))
    out.push(
      l.cross_dir === "winner_director"
        ? `${a} rahbari = ${b} ta’sischisi`
        : l.cross_dir === "reserve_director"
          ? `${b} rahbari = ${a} ta’sischisi`
          : l.cross_dir === "both"
            ? `${a} rahbari = ${b} ta’sischisi (va aksincha)`
            : `biri rahbar, boshqasida ta’sischi`,
    );
  if (f.has("founder_chain")) out.push(`${a} va ${b} ta’sischilari uchinchi firma orqali bog‘liq`);
  if (f.has("same_address_exact") || f.has("same_address_house")) out.push(`${a} manzili = ${b} manzili`);
  if (f.has("same_phone")) out.push(`${a} telefoni = ${b} telefoni`);
  if (f.has("same_email")) out.push(`${a} emaili = ${b} emaili`);
  return out;
}

/** "orginfo, 02.12.2026" — where and when the registry fact was read. */
export function regSourceLine(l: Pick<NetLinkX, "as_of" | "source_name">): string {
  const src = l.source_name === "agent" ? "NeoTech agenti (orginfo)" : "orginfo";
  const d = l.as_of ? l.as_of.slice(0, 10).split("-").reverse().join(".") : "";
  return d ? `${src}, ${d}` : src;
}

/** Registry match fields -> plain words. Only WHICH field matches, never the value (no address, name or phone). */
export const REG_FIELD_LABEL: Record<string, string> = {
  same_address_exact: "bir manzil",
  same_address_house: "bir manzil",
  same_founder: "bir ta’sischi",
  same_director: "bir rahbar",
  cross_role: "rahbar–ta’sischi kesishuvi",
  founder_chain: "uchinchi firma orqali umumiy ta’sischi",
  same_phone: "bir telefon raqami",
  same_email: "bir email",
};
export function regFields(fields: string[] | undefined): string {
  const out: string[] = [];
  for (const f of fields ?? []) {
    const t = REG_FIELD_LABEL[f];
    if (t && !out.includes(t)) out.push(t);
  }
  return out.join(", ") || "reestr maydoni mos";
}

/** Short line for a registry match, e.g. "Rahbar va ta’sischi yozuvlari mos" (which records match, never values). */
export function regLabel(fields: string[] | undefined): string {
  const f = new Set(fields ?? []);
  const parts: string[] = [];
  if (f.has("same_director") || f.has("cross_role")) parts.push("rahbar");
  if (f.has("same_founder") || f.has("cross_role") || f.has("founder_chain")) parts.push("ta’sischi");
  if (f.has("same_address_exact") || f.has("same_address_house") || f.has("bir manzil")) parts.push("manzil");
  if (f.has("same_phone")) parts.push("telefon");
  if (f.has("same_email")) parts.push("email");
  if (!parts.length) return "Reestr maydoni mos";
  const s = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} va ${parts[parts.length - 1]}` : parts[0];
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} yozuvlari mos`;
}

/** Signal type and strength of each edge type (edge card, tooltip). */
/** Edge type tag + where the fact comes from (no "strong / weak" grading in the UI). */
export const EDGE_KIND: Record<NetEdgeKind, { tag: string; strength: string; level: "strong" | "medium" | "weak" }> = {
  registry: { tag: "Reestr maydoni mos", strength: "manba: reestr", level: "strong" },
  handoff: { tag: "G‘olib o‘zgargan", strength: "manba: lot hujjati", level: "medium" },
  cobid: { tag: "Bir lotda qatnashish", strength: "manba: bayonnoma", level: "weak" },
  contract: { tag: "Shartnoma", strength: "kontekst", level: "weak" },
  sells: { tag: "Tovar guruhi", strength: "kontekst", level: "weak" },
  located: { tag: "Hudud", strength: "kontekst", level: "weak" },
};

/** A shared address alone can be a business centre: weaker than founder / director / phone matches. */
export const ADDRESS_ONLY_NOTE = "Faqat bir manzil — biznes markaz bo‘lishi mumkin, tekshiring";
export function addressOnly(fields: string[] | undefined): boolean {
  return !!fields?.length && fields.every((f) => f.startsWith("same_address") || f === "bir manzil");
}

/** Why two nodes are connected, in plain words. `direction` is relative to the node shown in the side panel. */
export function edgeWhy(l: { type: NetEdgeKind; count?: number; weight?: number; amount?: number | null; fields?: string[]; direction?: "in" | "out" | "" }): string {
  const n = l.count ?? Math.round(l.weight ?? 0);
  switch (l.type) {
    case "registry":
      return `${regLabel(l.fields)} · ${fmtInt(n)} lotda g‘olib va 2-o‘rindagi firma`;
    case "contract":
      return `Shartnoma · ${fmtInt(n)} lot${l.amount ? `, ${fmtSom(l.amount)}` : ""}`;
    case "cobid":
      return `Birga qatnashgan · ${fmtInt(n)} lot`;
    case "handoff":
      return l.direction === "in" ? `G‘olib o‘zgargan · ${fmtInt(n)} lot (lot shu firmaga o‘tgan)` : `G‘olib o‘zgargan · ${fmtInt(n)} lot (lot boshqa firmaga o‘tgan)`;
    case "sells":
      return `tovar guruhi: ${fmtInt(n)} lot`;
    case "located":
      return `hudud: ${fmtInt(n)} lot`;
    default:
      return String(l.type);
  }
}

/** 2-4 word pill drawn on the edge (rich view). */
export function edgePill(l: { type: NetEdgeKind; count?: number; weight?: number; fields?: string[] }): string {
  const n = l.count ?? Math.round(l.weight ?? 0);
  switch (l.type) {
    case "registry":
      return regLabel(l.fields);
    case "cobid":
      return `Birga qatnashgan · ${fmtInt(n)} lot`;
    case "handoff":
      return `G‘olib o‘zgargan · ${fmtInt(n)} lot`;
    case "contract":
      return `shartnoma · ${fmtInt(n)} lot`;
    default:
      return "";
  }
}

/** Glass-card icons drawn on canvas (graph units). */
function drawBuilding(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  const w = s * 0.9;
  const h = s;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = s * 0.11;
  ctx.lineJoin = "round";
  ctx.strokeRect(x - w / 2, y - h / 2, w, h);
  const cw = w / 5;
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 2; c++) ctx.fillRect(x - w / 2 + cw * (1 + c * 2), y - h / 2 + h * (0.14 + r * 0.24), cw, h * 0.13);
  ctx.fillRect(x - cw / 2, y + h / 2 - h * 0.24, cw, h * 0.24);
  ctx.restore();
}
function drawBank(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = s * 0.11;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x - s * 0.55, y - s * 0.18);
  ctx.lineTo(x, y - s * 0.55);
  ctx.lineTo(x + s * 0.55, y - s * 0.18);
  ctx.closePath();
  ctx.fill();
  for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * s * 0.3 - s * 0.06, y - s * 0.1, s * 0.12, s * 0.42);
  ctx.fillRect(x - s * 0.58, y + s * 0.36, s * 1.16, s * 0.12);
  ctx.restore();
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Live-only JSON GET for the network endpoints this page owns (/api/network/registry, /api/network/rings). */
export async function netGet<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("API javob bermadi. Qayta urinib ko‘ring.");
    throw new Error("API ulanmagan: tarmoq faqat jonli ma’lumotda ishlaydi");
  }
  if (res.status === 404) throw new NotFoundError("Tarmoq ma’lumoti topilmadi");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!(res.headers.get("content-type") ?? "").includes("json")) throw new Error("API ulanmagan: tarmoq faqat jonli ma’lumotda ishlaydi");
  return (await res.json()) as T;
}

export const NET_COLORS = {
  get ink() { return getComputedStyle(document.documentElement).getPropertyValue("--ink").trim() || "#eaf0ff"; },
  get muted() { return getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#a6b3cf"; },
  get faint() { return getComputedStyle(document.documentElement).getPropertyValue("--faint").trim() || "#8a97b5"; },
  primary: "#4d8dff",
  red: "#F61718",
  registry: "#b18aff",
  cobid: "#95a6c4",
  handoff: "#4d8dff",
  green: "#39d98a",
  get bg() { return getComputedStyle(document.documentElement).getPropertyValue("--surface-soft").trim() || "rgba(255,255,255,0.05)"; },
  get labelBg() { return getComputedStyle(document.documentElement).getPropertyValue("--surface-strong").trim() || "rgba(10,25,53,0.94)"; },
  get edge() { return getComputedStyle(document.documentElement).getPropertyValue("--line").trim() || "rgba(170,195,235,0.22)"; },
  clusters: ["#4d8dff", "#b18aff", "#39d98a", "#ffb020", "#32c5e8", "#ff7897", "#7d92ff", "#e68d41", "#42d4bd", "#a6b3cf"],
};

export const EDGE_LABEL: Record<NetEdgeKind, string> = {
  registry: "Reestr maydoni mos",
  contract: "Shartnoma",
  cobid: "Bir lotda qatnashish",
  handoff: "Hujjatdagi natija o‘zgarishi (g‘olib o‘zgargan)",
  sells: "Tovar guruhi",
  located: "Hudud",
};

export const TYPE_LABEL: Record<NetNodeType, string> = {
  supplier: "Yetkazib beruvchi",
  customer: "Buyurtmachi",
  category: "Tovar guruhi",
  region: "Hudud",
};

export const EDGE_DASH: Record<NetEdgeKind, number[] | null> = {
  registry: null,
  contract: null,
  cobid: [5, 4],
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

export function edgeColor(type: NetEdgeKind, strong = false): string {
  const c = NET_COLORS;
  switch (type) {
    case "registry":
      return withAlpha(c.registry, strong ? 1 : 0.92);
    case "cobid":
      return withAlpha(c.cobid, strong ? 0.95 : 0.7);
    case "handoff":
      return withAlpha(c.handoff, strong ? 0.95 : 0.85);
    case "contract":
      return withAlpha(c.faint, strong ? 0.8 : 0.45);
    case "sells":
      return withAlpha(c.clusters[3], strong ? 0.95 : 0.6);
    case "located":
      return withAlpha(c.faint, strong ? 0.8 : 0.35);
    default:
      return strong ? withAlpha(c.muted, 0.9) : c.edge;
  }
}

export const clusterColor = (cluster: number) => NET_COLORS.clusters[Math.abs(cluster ?? 0) % NET_COLORS.clusters.length];

export function nodeColor(n: Pick<NetNode, "cluster" | "risk_level" | "red_lots">, mode: ColorMode) {
  if (mode === "risk") return SIG3_COLOR[sig3(n)];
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

/** Container size. Measured synchronously before the first paint (useLayoutEffect), then kept current by a
 *  ResizeObserver plus a window-resize fallback. Relying on the observer alone left the canvas at its 300×300
 *  placeholder wherever the first observer callback is delayed (background tabs, headless renders). */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const w = Math.max(200, Math.floor(r.width));
      const h = Math.max(200, Math.floor(r.height));
      setSize((p) => (p.w === w && p.h === h ? p : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return { ref, ...size };
}

/** Screen area (px) covered by floating panels on each side; the fit keeps the graph inside the rest. */
export type FitInsets = { top: number; right: number; bottom: number; left: number };

type PosEnd = { id?: string; x?: number; y?: number };
/** A link after the simulation has replaced source/target ids with node objects. */
type PosLink = Omit<NetLinkX, "source" | "target"> & { source: PosEnd; target: PosEnd };
type N = NodeObject<NetNodeX>;
type L = LinkObject<NetNodeX, NetLinkX>;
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
  onLinkSelect,
  rich = false,
  pair = null,
  controls,
  dimExcept = null,
  fitPad = 30,
  fitInsets,
}: {
  data: NetGraphX;
  colorMode?: ColorMode;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  centerId?: string;
  labelTop?: number;
  ariaLabel?: string;
  /** Tarmoq → Halqalar: firms of the chosen ring get an amber halo; the rest is dimmed until hover/selection. */
  highlight?: Set<string> | null;
  /** Tap/click on an edge (phones have no hover): the page explains why the two nodes are connected. */
  onLinkSelect?: (l: { source: string; target: string; link: NetLinkX } | null) => void;
  /** Focused view (one firm + neighbours): glass nodes with icons, pinned radial layout, pill labels on edges. */
  rich?: boolean;
  /** Pair-centred view (/tarmoq?pair=a,b): both firms in the centre, every non-registry edge is grey "kontekst". */
  pair?: [string, string] | null;
  /** Filled with zoom in / out / fit callbacks for the page toolbar. */
  controls?: MutableRefObject<NetControls | null>;
  /** Signal filter: nodes outside this set are dimmed (no halo, unlike `highlight`). */
  dimExcept?: Set<string> | null;
  /** zoomToFit padding (px) for the force view: leaves room for the floating panels. */
  fitPad?: number;
  /** Overlay-covered margins: the fit centres the graph in the uncovered rectangle. */
  fitInsets?: FitInsets;
}) {
  const reduced = useReducedMotion();
  const ms = (x: number) => (reduced ? 0 : x);
  const inPair = useCallback((id: string) => !!pair && (id === pair[0] || id === pair[1]), [pair]);
  const fgRef = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const { ref, w, h } = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const [, setThemeTick] = useState(0);
  useEffect(() => {
    const refresh = () => setThemeTick((n) => n + 1);
    window.addEventListener("risk-theme-change", refresh);
    return () => window.removeEventListener("risk-theme-change", refresh);
  }, []);

  const graphData = useMemo(() => {
    if (rich && pair && data.nodes.some((n) => n.id === pair[0]) && data.nodes.some((n) => n.id === pair[1])) {
      // the two firms side by side in the centre, their neighbours on one ring around them
      const k = Math.sqrt(Math.min(1.9, Math.max(0.7, w / h)));
      const D = 95 * k;
      const touches = (n: NetNodeX, id: string) => data.links.some((l) => (l.source === n.id && l.target === id) || (l.target === n.id && l.source === id));
      const side = (n: NetNodeX) => {
        const ta = touches(n, pair[0]);
        const tb = touches(n, pair[1]);
        return ta && !tb ? -1 : tb && !ta ? 1 : 0;
      };
      // A-only neighbours on the left, B-only on the right, shared ones top / bottom
      const others = data.nodes.filter((n) => n.id !== pair[0] && n.id !== pair[1]);
      const left = others.filter((n) => side(n) === -1);
      const right = others.filter((n) => side(n) === 1);
      const shared = others.filter((n) => side(n) === 0);
      const pos = new Map<string, [number, number]>([
        [pair[0], [-D, 0]],
        [pair[1], [D, 0]],
      ]);
      const R = Math.max(230, others.length * 26);
      const arc = (list: NetNodeX[], from: number, to: number) =>
        list.forEach((n, i) => {
          const a = from + ((i + 0.5) / Math.max(1, list.length)) * (to - from);
          pos.set(n.id, [Math.cos(a) * R * k, Math.sin(a) * (R * 0.78) / k]);
        });
      arc(left, Math.PI * 0.56, Math.PI * 1.44);
      arc(right, -Math.PI * 0.44, Math.PI * 0.44);
      arc(shared.filter((_, i) => i % 2 === 0), -Math.PI * 0.62, -Math.PI * 0.38);
      arc(shared.filter((_, i) => i % 2 === 1), Math.PI * 0.38, Math.PI * 0.62);
      return {
        nodes: data.nodes.map((n) => {
          const [x, y] = pos.get(n.id) ?? [0, 0];
          return { ...n, x, y, fx: x, fy: y };
        }),
        links: data.links.map((l) => ({ ...l })),
      };
    }
    if (rich && centerId) {
      // suppliers on the inner ring (registry partners first), customers on the outer ring: no hairball
      const regNb = new Set(data.links.filter((l) => l.type === "registry" && (l.source === centerId || l.target === centerId)).map((l) => (l.source === centerId ? l.target : l.source)));
      const others = data.nodes.filter((n) => n.id !== centerId);
      const inner = others.filter((n) => n.type !== "customer").sort((a, b) => Number(regNb.has(b.id)) - Number(regNb.has(a.id)) || (b.lots ?? 0) - (a.lots ?? 0));
      const outer = others.filter((n) => n.type === "customer");
      const pos = new Map<string, [number, number]>([[centerId, [0, 0]]]);
      const R1 = Math.max(170, inner.length * 36);
      const R2 = Math.max(R1 + 120, outer.length * 30);
      // stretch the rings to the canvas shape so nodes stay large on wide screens and on phones
      const k = Math.sqrt(Math.min(1.9, Math.max(0.7, w / h)));
      inner.forEach((n, i) => {
        const a = -Math.PI / 2 + (i / Math.max(1, inner.length)) * Math.PI * 2 + 0.35;
        pos.set(n.id, [Math.cos(a) * R1 * k, Math.sin(a) * R1 / k]);
      });
      outer.forEach((n, i) => {
        const a = -Math.PI / 2 + ((i + 0.5) / Math.max(1, outer.length)) * Math.PI * 2 + 0.35;
        pos.set(n.id, [Math.cos(a) * R2 * k, Math.sin(a) * R2 / k]);
      });
      return {
        nodes: data.nodes.map((n) => {
          const [x, y] = pos.get(n.id) ?? [0, 0];
          return { ...n, x, y, fx: x, fy: y };
        }),
        links: data.links.map((l) => ({ ...l })),
      };
    }
    return {
      nodes: data.nodes.map((n) => (n.id === centerId ? { ...n, fx: 0, fy: 0 } : { ...n })),
      links: data.links.map((l) => ({ ...l })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, centerId, rich, pair?.[0], pair?.[1], rich ? Math.round((w / h) * 4) : 0]);
  const maxSize = useMemo(() => Math.max(1, ...data.nodes.map((n) => n.size || 0)), [data]);
  const radius = useCallback((n: NetNodeX) => (n.id === centerId ? 15 : 3.5 + Math.sqrt((n.size || 0) / maxSize) * 12), [maxSize, centerId]);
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
  /** The best-connected nodes: the only "ordinary" nodes labelled at overview zoom. */
  const topDeg = useMemo(
    () =>
      new Set(
        [...data.nodes]
          .sort((a, b) => (neighbours.get(b.id)?.size ?? 0) - (neighbours.get(a.id)?.size ?? 0) || (b.pagerank || 0) - (a.pagerank || 0))
          .slice(0, labelTop)
          .map((n) => n.id),
      ),
    [data, neighbours, labelTop],
  );

  /** Force view labels, drawn once per frame after all nodes so they can avoid each other.
   *  Priority: selected / centre > hovered > neighbours of the active node > chosen ring > red > amber > best-connected.
   *  A label that would overlap an already placed one (or an important node) tries below / above / right / left and is
   *  otherwise skipped; past a zoom threshold every node is a candidate. Full names stay in the hover tooltip. */
  const drawLabels = useCallback(
    (ctx: CanvasRenderingContext2D, scale: number) => {
      const nodes = graphData.nodes as unknown as (NetNodeX & { x?: number; y?: number })[];
      const ringOn = !!highlight && highlight.size > 0;
      const zoomAll = scale >= 2.2;
      type C = { n: NetNodeX & { x: number; y: number }; pr: number; deg: number };
      const cands: C[] = [];
      const obstacles: [number, number, number, number][] = [];
      for (const n of nodes) {
        if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
        const dim = activeSet ? !activeSet.has(n.id) : (ringOn && !highlight!.has(n.id)) || (!!dimExcept && !dimExcept.has(n.id));
        if (dim) continue;
        const r = radius(n);
        obstacles.push([n.x! - r, n.y! - r, n.x! + r, n.y! + r]);
        const lv = sig3(n);
        const pr =
          n.id === selected || n.id === centerId ? 0 : n.id === hover ? 1 : active && activeSet?.has(n.id) ? 2 : ringOn && highlight!.has(n.id) ? 3 : lv === "qizil" ? 4 : lv === "sariq" ? 5 : 6;
        if (pr === 6 && !zoomAll && !topDeg.has(n.id)) continue;
        cands.push({ n: n as C["n"], pr, deg: neighbours.get(n.id)?.size ?? 0 });
      }
      cands.sort((a, b) => a.pr - b.pr || b.deg - a.deg || (b.n.pagerank || 0) - (a.n.pagerank || 0));
      const placed: [number, number, number, number][] = [];
      const overlaps = (b: [number, number, number, number], list: [number, number, number, number][]) => list.some((p) => b[0] < p[2] && b[2] > p[0] && b[1] < p[3] && b[3] > p[1]);
      ctx.save();
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      for (const { n, pr } of cands) {
        const r = radius(n);
        const strong = pr <= 1;
        const fs = (strong ? 13 : 11.5) / scale;
        ctx.font = `${strong ? 700 : 600} ${fs}px Inter, system-ui, sans-serif`;
        const label = n.label.length > 28 ? `${n.label.slice(0, 26).trimEnd()}…` : n.label;
        const px = 5 / scale;
        const py = 2.5 / scale;
        const gap = 3 / scale;
        const w = ctx.measureText(label).width + 2 * px;
        const h = fs + 2 * py;
        const spots: [number, number][] = [
          [n.x - w / 2, n.y + r + gap],
          [n.x - w / 2, n.y - r - gap - h],
          [n.x + r + gap, n.y - h / 2],
          [n.x - r - gap - w, n.y - h / 2],
        ];
        // own node is not an obstacle for its own label
        const others = obstacles.filter((o) => !(o[0] <= n.x && o[2] >= n.x && o[1] <= n.y && o[3] >= n.y));
        let box = spots.map(([x, y]) => [x, y, x + w, y + h] as [number, number, number, number]).find((b) => !overlaps(b, placed) && (pr <= 2 || !overlaps(b, others)));
        if (!box) {
          if (pr > 0) continue;
          box = [spots[0][0], spots[0][1], spots[0][0] + w, spots[0][1] + h];
        }
        placed.push(box);
        roundRect(ctx, box[0], box[1], w, h, Math.min(h / 2, 6 / scale));
        ctx.fillStyle = strong ? "rgba(18,35,62,0.98)" : "rgba(13,27,49,0.94)";
        ctx.fill();
        ctx.lineWidth = 1 / scale;
        ctx.strokeStyle = strong ? withAlpha(NET_COLORS.primary, 0.55) : "rgba(151,181,229,0.22)";
        ctx.stroke();
        ctx.fillStyle = strong ? NET_COLORS.ink : "#d8e4fa";
        ctx.fillText(label, box[0] + px, box[1] + py + 0.5 / scale);
      }
      ctx.restore();
    },
    [graphData, highlight, activeSet, dimExcept, radius, selected, centerId, hover, active, topDeg, neighbours],
  );

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fg.d3Force("charge") as any)?.strength?.((n: NetNode) => -40 - radius(n) * 10);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (fg.d3Force("link") as any)?.distance?.((l: { source: NetNodeX; target: NetNodeX }) => 24 + radius(l.source) + radius(l.target));
    const g = data.nodes.length > 120 ? 0.05 : 0.08;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fg.d3Force("x", forceX(0).strength(g) as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fg.d3Force("y", forceY(0).strength(g) as any);
    fg.d3ReheatSimulation();
    const timers = (rich || reduced ? [60, 400] : [300, 800, 2000, 3800]).map((t) => window.setTimeout(() => fitRef.current(400), t));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphData, radius, data.nodes.length, rich, pair, w < 640, w > 0, fitPad, reduced]);

  const padNow = rich ? (pair ? (w < 640 ? 28 : 120) : 50) : fitPad;
  const insetKey = fitInsets ? `${fitInsets.top},${fitInsets.right},${fitInsets.bottom},${fitInsets.left}` : "";
  /** zoomToFit that respects the overlay insets (react-force-graph's own fit only knows the full canvas). */
  const fitNow = (dur: number) => {
    const fg = fgRef.current;
    if (!fg || w <= 0 || h <= 0) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const n of graphData.nodes as { x?: number; y?: number }[]) {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      x0 = Math.min(x0, n.x!);
      x1 = Math.max(x1, n.x!);
      y0 = Math.min(y0, n.y!);
      y1 = Math.max(y1, n.y!);
    }
    if (!Number.isFinite(x0)) return;
    // inset only what still leaves a usable area (phones: fall back to the full canvas)
    const ins = fitInsets && w - fitInsets.left - fitInsets.right > 240 && h - fitInsets.top - fitInsets.bottom > 200 ? fitInsets : { top: 0, right: 0, bottom: 0, left: 0 };
    const aw = Math.max(60, w - ins.left - ins.right - 2 * padNow);
    const ah = Math.max(60, h - ins.top - ins.bottom - 2 * padNow);
    // node radius + label below it, in graph units (labels are screen-sized, so this is approximate)
    const bw = Math.max(1, x1 - x0) + 40;
    const bh = Math.max(1, y1 - y0) + 52;
    const k = Math.max(0.2, Math.min(rich ? 1.6 : 5, aw / bw, ah / bh));
    const fx = ins.left + (w - ins.left - ins.right) / 2;
    const fy = ins.top + (h - ins.top - ins.bottom) / 2;
    fg.centerAt((x0 + x1) / 2 + (w / 2 - fx) / k, (y0 + y1) / 2 + 8 + (h / 2 - fy) / k, ms(dur));
    fg.zoom(k, ms(dur));
  };
  const fitRef = useRef(fitNow);
  fitRef.current = fitNow;
  useEffect(() => {
    if (!controls) return;
    controls.current = {
      zoomIn: () => {
        const fg = fgRef.current;
        if (fg) fg.zoom(fg.zoom() * 1.4, ms(250));
      },
      zoomOut: () => {
        const fg = fgRef.current;
        if (fg) fg.zoom(fg.zoom() / 1.4, ms(250));
      },
      fit: () => fitRef.current(400),
    };
    return () => {
      controls.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls, padNow, reduced]);

  // Re-fit when the container is resized (side panel opening, window resize).
  useEffect(() => {
    const t = window.setTimeout(() => fitRef.current(300), 120);
    return () => window.clearTimeout(t);
  }, [w, h, rich, pair, padNow, insetKey]);

  const richR = useCallback((n: NetNodeX) => (n.id === centerId || n.id === selected || inPair(n.id) ? 30 : 22), [centerId, selected, inPair]);
  const paintRich = useCallback(
    (node: N, ctx: CanvasRenderingContext2D) => {
      const n = node as unknown as NetNodeX & { x: number; y: number };
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      const r = richR(n);
      const big = n.id === centerId || n.id === selected || inPair(n.id);
      const dim = activeSet ? !activeSet.has(n.id) : !!dimExcept && !dimExcept.has(n.id);
      const reg = !!n.registry;
      ctx.globalAlpha = dim ? 0.3 : 1;
      if (big) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r + 9, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(29,92,255,0.10)";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(29,92,255,0.35)";
        ctx.stroke();
      }
      ctx.save();
      ctx.shadowColor = reg ? "rgba(177,138,255,0.42)" : "rgba(77,141,255,0.38)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 3;
      if (n.type === "customer") roundRect(ctx, n.x - r * 1.25, n.y - r, r * 2.5, r * 2, 7);
      else {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      }
      const g = ctx.createRadialGradient(n.x - r * 0.35, n.y - r * 0.45, r * 0.1, n.x, n.y, r * 1.3);
      g.addColorStop(0, reg ? "#5c4386" : "#285394");
      g.addColorStop(1, reg ? "#241b39" : "#102744");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
      ctx.lineWidth = reg ? 2 : 1.4;
      ctx.strokeStyle = reg ? "rgba(196,164,255,0.9)" : "rgba(120,169,255,0.78)";
      ctx.stroke();
      const ic = reg ? NET_COLORS.registry : NET_COLORS.primary;
      if (n.type === "customer") drawBank(ctx, n.x, n.y - 1, r * 0.75, ic);
      else drawBuilding(ctx, n.x, n.y - 1, r * 0.72, ic);
      // name under the node
      const fs = big ? 11.5 : 10;
      ctx.font = `700 ${fs}px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const label = n.label.length > 26 ? `${n.label.slice(0, 24)}…` : n.label;
      const tw = ctx.measureText(label).width;
      const ty = n.y + (n.type === "customer" ? r : r) + 5;
      ctx.fillStyle = "rgba(8,19,39,0.88)";
      roundRect(ctx, n.x - tw / 2 - 4, ty - 2, tw + 8, fs + 5, 4);
      ctx.fill();
      ctx.strokeStyle = "rgba(169,197,244,0.16)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.fillStyle = NET_COLORS.ink;
      ctx.fillText(label, n.x, ty);
      ctx.globalAlpha = 1;
    },
    [richR, centerId, selected, activeSet, inPair, dimExcept],
  );
  const areaRich = useCallback(
    (node: N, color: string, ctx: CanvasRenderingContext2D) => {
      const n = node as unknown as NetNodeX & { x: number; y: number };
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      const r = richR(n) + 4;
      ctx.fillStyle = color;
      if (n.type === "customer") ctx.fillRect(n.x - r * 1.25, n.y - r, r * 2.5, r * 2);
      else {
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    [richR],
  );
  // registry glow under the links, pills on top of everything (rich view)
  const framePre = useCallback(
    (ctx: CanvasRenderingContext2D) => {
      if (!rich) return;
      for (const l of graphData.links as unknown as PosLink[]) {
        if (l.type !== "registry" || typeof l.source !== "object" || l.source.x == null || l.target.x == null) continue;
        ctx.save();
        ctx.strokeStyle = "rgba(91,33,182,0.16)";
        ctx.lineWidth = 12;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(l.source.x, l.source.y!);
        ctx.lineTo(l.target.x, l.target.y!);
        ctx.stroke();
        ctx.restore();
      }
    },
    [rich, graphData],
  );
  const framePost = useCallback(
    (ctx: CanvasRenderingContext2D, scale: number) => {
      if (!rich) return drawLabels(ctx, scale);
      const links = [...(graphData.links as unknown as PosLink[])];
      const nContracts = links.filter((l) => l.type === "contract").length;
      const placed: [number, number, number][] = [];
      // registry pills first: they must always win the space
      links.sort((a, b) => Number(b.type === "registry") - Number(a.type === "registry"));
      // pair view: keep context pills well away from the two central firms and their name labels
      const nodePts = (graphData.nodes as unknown as PosEnd[]).filter((q) => q.x != null).map((q) => [q.x!, q.y!, pair && q.id && inPair(q.id) ? 95 : 40] as const);
      for (const l of links) {
        if (typeof l.source !== "object" || l.source.x == null || l.target.x == null) continue;
        const touches = !!active && (l.source.id === active || l.target.id === active);
        if (l.type === "contract" && nContracts > (pair ? 12 : 6) && !(touches && active !== centerId)) continue;
        if (activeSet && !touches && active !== centerId) continue;
        const text = edgePill(l);
        if (!text) continue;
        const icon = l.type === "registry" ? 12 : 0; // small document icon inside registry pills
        // keep pills off the nodes: try the middle, then a third of the way along the edge
        const sx = l.source.x;
        const sy = l.source.y!;
        const dx = l.target.x - sx;
        const dy = l.target.y! - sy;
        const fs = l.type === "registry" ? 10.5 : 9.5;
        ctx.font = `700 ${fs}px Inter, system-ui, sans-serif`;
        const tw = ctx.measureText(text).width;
        const w = tw + 12 + icon;
        const h = fs + 8;
        const free = (x: number, y: number) =>
          !nodePts.some((q) => Math.hypot(q[0] - x, q[1] - y) < q[2]) && !placed.some((b) => Math.abs(b[0] - x) < (b[2] + w) / 2 + 2 && Math.abs(b[1] - y) < h + 2);
        const t = [0.5, 0.36, 0.64, 0.25, 0.75].find((k) => free(sx + dx * k, sy + dy * k));
        if (t === undefined) continue;
        const mx = sx + dx * t;
        const my = sy + dy * t;
        placed.push([mx, my, w]);
        ctx.save();
        ctx.shadowColor = "rgba(25,45,110,0.18)";
        ctx.shadowBlur = 6;
        roundRect(ctx, mx - w / 2, my - h / 2, w, h, h / 2);
        ctx.fillStyle = l.type === "registry" ? "rgba(89,58,137,0.98)" : "rgba(12,25,46,0.96)";
        ctx.fill();
        ctx.restore();
        if (l.type !== "registry") {
          ctx.lineWidth = 0.8;
          ctx.strokeStyle = l.type === "handoff" ? "rgba(77,141,255,0.65)" : "rgba(151,181,229,0.32)";
          ctx.stroke();
        } else {
          // document glyph: page outline with a folded corner
          const ix = mx - w / 2 + 6;
          const iy = my - 5;
          ctx.save();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(ix, iy);
          ctx.lineTo(ix + 5, iy);
          ctx.lineTo(ix + 8, iy + 3);
          ctx.lineTo(ix + 8, iy + 10);
          ctx.lineTo(ix, iy + 10);
          ctx.closePath();
          ctx.moveTo(ix + 5, iy);
          ctx.lineTo(ix + 5, iy + 3);
          ctx.lineTo(ix + 8, iy + 3);
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = "#eef3ff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, mx + icon / 2, my + 0.5);
      }
    },
    [rich, graphData, active, activeSet, centerId, pair, inPair, drawLabels],
  );

  const paint = useCallback(
    (node: N, ctx: CanvasRenderingContext2D, scale: number) => {
      const n = node as unknown as NetNodeX & { x: number; y: number };
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      const r = radius(n);
      const ringOn = !!highlight && highlight.size > 0;
      const inRing = ringOn && highlight!.has(n.id);
      const dim = activeSet ? !activeSet.has(n.id) : (ringOn && !inRing) || (!!dimExcept && !dimExcept.has(n.id));
      ctx.globalAlpha = dim ? (activeSet ? 0.15 : 0.28) : 1;
      if (inRing) {
        drawShape(ctx, n.type, n.x, n.y, r + 4 / scale + 3);
        ctx.lineWidth = 3.2 / scale;
        ctx.strokeStyle = "#ffb020";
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
      if (colorMode === "cluster" && sig3(n) !== "yashil") {
        ctx.lineWidth = 2.5 / scale;
        ctx.strokeStyle = SIG3_COLOR[sig3(n)];
      } else {
        ctx.lineWidth = 1 / scale;
        ctx.strokeStyle = "rgba(120,169,255,0.78)";
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    },
    [radius, activeSet, selected, centerId, colorMode, highlight, dimExcept],
  );

  const area = useCallback(
    (node: N, color: string, ctx: CanvasRenderingContext2D) => {
      const n = node as unknown as NetNodeX & { x: number; y: number };
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return;
      drawShape(ctx, n.type, n.x, n.y, radius(n) + 3);
      ctx.fillStyle = color;
      ctx.fill();
    },
    [radius],
  );

  return (
    <div ref={ref} className="relative h-full w-full" role="img" aria-label={ariaLabel ?? `Tarmoq grafi: ${data.nodes.length} ta tugun, ${data.links.length} ta bog‘lanish`}>
      {w > 0 && h > 0 && (
      <ForceGraph2D<NetNodeX, NetLinkX>
        ref={fgRef}
        width={w}
        height={h}
        graphData={graphData}
        backgroundColor={NET_COLORS.bg}
        nodeId="id"
        nodeLabel={(n) => `${n.label} · ${TYPE_LABEL[n.type] ?? n.type}`}
        nodeCanvasObject={rich ? paintRich : paint}
        nodePointerAreaPaint={rich ? areaRich : area}
        onRenderFramePre={framePre}
        onRenderFramePost={framePost}
        linkColor={(l) => {
          const ty = (l as NetLinkX).type;
          if (!activeSet) {
            if (dimExcept && !(dimExcept.has(idOf(l.source)) || dimExcept.has(idOf(l.target)))) return withAlpha(NET_COLORS.faint, 0.1);
            if (highlight && highlight.size > 0) return highlight.has(idOf(l.source)) && highlight.has(idOf(l.target)) ? edgeColor(ty, true) : withAlpha(NET_COLORS.faint, 0.12);
            return edgeColor(ty);
          }
          const on = idOf(l.source) === active || idOf(l.target) === active;
          if (ty === "registry") return on ? edgeColor(ty, true) : withAlpha(NET_COLORS.registry, 0.4);
          if (rich && active === centerId) return edgeColor(ty, ty !== "contract");
          return on ? edgeColor(ty, true) : withAlpha(NET_COLORS.faint, rich ? 0.25 : 0.08);
        }}
        linkLineDash={(l) => EDGE_DASH[(l as NetLinkX).type] ?? null}
        // fixed width per type: thickness never encodes "strength"; counts are written on the pills
        linkWidth={(l) => {
          const ty = (l as NetLinkX).type;
          if (ty === "registry") return rich ? 3.2 : 2.4;
          if (ty === "handoff") return rich ? 2 : 1.4;
          if (ty === "cobid") return rich ? 1.6 : 1.1;
          return rich ? 0.9 : 0.6;
        }}
        linkCurvature={(l) => (rich && (l as NetLinkX).type === "handoff" ? 0.25 : 0)}
        linkDirectionalArrowLength={(l) => ((l as NetLinkX).type === "handoff" ? (rich ? 9 : 6) : 0)}
        linkDirectionalArrowRelPos={rich ? 0.8 : 0.92}
        linkDirectionalArrowColor={() => withAlpha(NET_COLORS.handoff, 0.95)}
        linkHoverPrecision={8}
        linkLabel={(l) => {
          const x = l as NetLinkX;
          const a = data.nodes.find((n) => n.id === idOf(l.source))?.label ?? "";
          const b = data.nodes.find((n) => n.id === idOf(l.target))?.label ?? "";
          const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
          const k = EDGE_KIND[x.type];
          const facts = x.type === "registry" ? regFacts(x, a, b) : [];
          const n = x.count ?? Math.round(x.weight ?? 0);
          const why = facts.length ? `${regLabel(x.fields)}: ${facts.join("; ")} · ${regSourceLine(x)}` : x.type === "handoff" ? `G‘olib ${a} dan ${b} ga o‘zgargan · ${fmtInt(n)} lot` : edgeWhy(x);
          return `<div style="max-width:300px;font:600 12.5px Inter,system-ui,sans-serif;line-height:1.35"><div style="font-size:11.5px;opacity:.85">${esc(k ? `${k.tag} · ${k.strength}` : "")}</div><div style="color:${x.type === "registry" ? "#d8ccff" : "#c9d6ff"}">${esc(why)}</div><div style="font-weight:500;opacity:.85;margin-top:2px">${esc(a)} — ${esc(b)}</div></div>`;
        }}
        onLinkClick={(l) => onLinkSelect?.({ source: idOf(l.source), target: idOf(l.target), link: l as NetLinkX })}
        onNodeClick={(n) => onSelect?.(String(n.id))}
        onNodeHover={(n) => setHover(n ? String(n.id) : null)}
        onBackgroundClick={() => {
          onSelect?.(null);
          onLinkSelect?.(null);
        }}
        cooldownTicks={rich || reduced ? 0 : 160}
        warmupTicks={reduced && !rich ? 160 : 0}
        d3AlphaDecay={0.035}
        minZoom={0.2}
        maxZoom={rich ? 1.6 : 5} // a pair with few neighbours must not blow up to poster size
        onEngineStop={() => fitRef.current(400)}
      />
      )}
    </div>
  );
}
