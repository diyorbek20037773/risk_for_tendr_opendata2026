// /tarmoq — procurement network (inspector only). Tarmoq tahlili: NeoTech (Risk).
// Layout follows the analyst dashboard pattern: one stage with a floating toolbar (view · zoom · filter · colour),
// a year rail with activity bars, a legend that doubles as a red / amber / green filter, a bottom dock (KPIs + search +
// rule-based findings), a drill-down "Daraxt" view (node → relation groups → partners) and a detail panel on the right.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { getGroup, getGroups, getLot, getNetEgo, getNetNode, getNetwork, NotFoundError, type NetLevel, type NetNodeType, type NetPartner, type NetProfile } from "../api";
import { useAsync, useReducedMotion } from "../lib/useAsync";
import { clean, fmtDateDots, fmtDec, fmtInt, fmtPct, fmtSom } from "../lib/format";
import { maskName, maskText, registerFirms, useMask } from "../lib/mask";
import { tr } from "../lib/i18n";
import { Button, ButtonLink, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { IconArrowLeft, IconArrowRight, IconBuilding, IconChart, IconCheck, IconCycle, IconInfo, IconLink, IconList, IconNetwork, IconPin, IconRefresh, IconSearch, IconShield, IconUsers, IconX } from "../components/Icons";
import { RingsView } from "../components/RingsView";
import { KIND_LABEL, REG_STATE_LABEL, SET_NAME } from "./Group";
import NetCanvas, {
  addressOnly,
  ADDRESS_ONLY_NOTE,
  EDGE_DASH,
  EDGE_KIND,
  EDGE_LABEL,
  edgeColor,
  edgeWhy,
  NET_COLORS,
  netGet,
  regFacts,
  regFields,
  regLabel,
  regSourceLine,
  sig3,
  SIG3_COLOR,
  TYPE_LABEL,
  withAlpha,
  type ColorMode,
  type NetControls,
  type NetEdgeKind,
  type NetGraphX,
  type NetLinkX,
  type NetNodeX,
  type Sig3,
} from "../components/NetCanvas";

export const CREDIT = "Tarmoq tahlili: NeoTech (Risk)";
const TYPES: NetNodeType[] = ["supplier", "customer", "category", "region"];
const EDGES: NetEdgeKind[] = ["registry", "contract", "cobid", "handoff", "sells", "located"];
const REG_HINT = "Binafsha chiziq — reestr maydoni mos. Bosing: qaysi yozuvlar mos ekanini ko‘rasiz.";
/** One legend sentence per line type (owner-approved wording). */
const LEGEND: { type: NetEdgeKind; text: string }[] = [
  { type: "registry", text: "Binafsha chiziq — reestr maydoni mos." },
  { type: "cobid", text: "Punktir — bir lotda qatnashish." },
  { type: "contract", text: "Kulrang chiziq — shartnoma." },
  { type: "handoff", text: "Ko‘k strelka — hujjatdagi natija o‘zgarishi." },
];
type RegPair = { source: string; target: string; source_label: string; target_label: string; source_type: NetNodeType; fields: string[]; lots: number; score: number };
const getRegPairs = () => netGet<{ pairs: RegPair[]; available: boolean }>("/api/network/registry-pairs?role=inspector&mask=1");
/** Pair-centred view (lot page link "Ikki firmaning boshqa lotlari → Tarmoq"): both firms + their strongest neighbours. */
const getPair = (a: string, b: string) => netGet<NetGraphX>(`/api/network/pair?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}&role=inspector&mask=1&per_node=6`);
const getFocus = (id: string) => netGet<NetGraphX>(`/api/network/ego/${encodeURIComponent(id)}?role=inspector&mask=1&depth=1&limit_nodes=12&types=supplier,customer`);
/** "STIR: 30XXXXXXX" under the demo mask. */
const maskStir = (s: string) => `${s.slice(0, 2)}${"X".repeat(Math.max(0, s.length - 2))}`;
const LADDER_ICON = { registry: IconLink, handoff: IconArrowRight, cobid: IconUsers, concentration: IconChart } as const;
/** Neutral tags for the side panel (what the record is, never how "strong" it is). */
const LADDER_TAG: Record<string, string> = {
  registry: "Reestr maydoni mos",
  handoff: "G‘olib o‘zgargan (lot hujjati)",
  cobid: "Bir lotda qatnashish (bayonnoma)",
  concentration: "Buyurtmachi bilan shartnomalar",
};
/** Ladder items carry plain field words; map them back to registry keys for regLabel(). */
const REG_WORD_KEY: Record<string, string> = {
  "bir manzil": "same_address_exact",
  "bir ta’sischi": "same_founder",
  "bir rahbar": "same_director",
  "rahbar–ta’sischi kesishuvi": "cross_role",
  "uchinchi firma orqali umumiy ta’sischi": "founder_chain",
  "bir telefon raqami": "same_phone",
  "bir email": "same_email",
};
const regFieldKeys = (f: string[]) => f.map((x) => REG_WORD_KEY[x] ?? x);

/** /api/network/node → ladder: evidence ranked by strength (registry > hand-offs > repeated co-bidding > concentration). */
type LadderItem = {
  key: "registry" | "handoff" | "cobid" | "concentration";
  rank: number;
  strength: "strong" | "medium" | "weak";
  count: number;
  unit?: string;
  label: string;
  badge?: string;
  short?: string;
  text: string;
  /** signal type tag, e.g. "Bog‘liqlik (reestr)" */
  tag?: string;
  /** "kuchli signal" | "o‘rta" | "zaif — yolg‘iz o‘zi dalil emas" */
  strength_label?: string;
  /** what was measured, plain words; counterparts follow it */
  what?: string;
  counterparts?: { id: string; label: string; type: NetNodeType }[];
  fields?: string[];
};
type Ladder = { items: LadderItem[]; weak_only: boolean; note: string | null; contracts: number; cobids: number };
type PartnerX = Omit<NetPartner, "edge_type"> & { edge_type: NetEdgeKind; fields?: string[]; lot_ids?: string[] };

const getNetRegistry = () => netGet<NetGraphX>("/api/network/registry?role=inspector&mask=1&per_node=6");
const RISKS: { v: "all" | NetLevel; label: string }[] = [
  { v: "all", label: "Hammasi" },
  { v: "qizil", label: "Tekshirishga arziydi" },
  { v: "yashil", label: "Signal past" },
];


/* ---------------- dashboard data: overview (year rail, legend counts) and relations (drill-down) ---------------- */
type Overview = {
  available: boolean;
  months: { month: string; lots: number; red: number; amount: number | null }[];
  years: { year: number; lots: number; red: number; edges: number }[];
  node_types: Partial<Record<NetNodeType, number>>;
  edge_types: Partial<Record<NetEdgeKind, number>>;
  signal: Partial<Record<Sig3, number>>;
  clusters: number;
};
const getOverview = () => netGet<Overview>("/api/network/overview?role=inspector");

type WholeGraph = NetGraphX & { filters?: { year?: number | null } };
/** Overview graph for one year: only dated edges (contracts, hand-offs) active in that year. */
const getWholeYear = (types: NetNodeType[], risk: "all" | NetLevel, minWeight: number, year: number) =>
  netGet<WholeGraph>(
    `/api/network?role=inspector&mask=1&limit_nodes=300&types=${types.join(",")}&risk=${risk}${minWeight > 1 ? `&min_weight=${minWeight}` : ""}&year=${year}`,
  );

type RelItem = {
  id: string;
  label: string;
  type: NetNodeType;
  risk_level: NetLevel;
  red_lots: number;
  lots: number;
  count: number;
  amount: number | null;
  masked: boolean;
  direction?: "in" | "out" | "";
  fields?: string[];
};
type RelGroup = { type: NetEdgeKind; count: number; lots: number; items: RelItem[]; truncated: boolean };
type Relations = {
  center: { id: string; type: NetNodeType; label: string; risk_level: NetLevel; risk_score: number; red_lots: number; lots: number; masked: boolean; region: string | null };
  groups: RelGroup[];
  /** true when built from the ego graph (relations endpoint not deployed): counts are a lower bound */
  approx?: boolean;
};
const REL_ORDER: NetEdgeKind[] = ["registry", "handoff", "cobid", "contract", "sells", "located"];

/** /api/network/relations/{id}; falls back to the ego graph (first 160 neighbours) if the endpoint is not deployed yet. */
async function getRelations(id: string): Promise<Relations> {
  try {
    return await netGet<Relations>(`/api/network/relations/${encodeURIComponent(id)}?role=inspector&mask=1&per_type=40`);
  } catch (e) {
    const g = (await getNetEgo(id, 1)) as unknown as NetGraphX;
    const c = g.nodes.find((n) => n.id === g.center || n.is_center);
    if (!c) throw e;
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const groups = new Map<NetEdgeKind, RelItem[]>();
    for (const l of g.links) {
      const s = String(l.source);
      const t = String(l.target);
      if (s !== c.id && t !== c.id) continue;
      const o = byId.get(s === c.id ? t : s);
      if (!o) continue;
      const list = groups.get(l.type) ?? [];
      list.push({
        id: o.id,
        label: o.label,
        type: o.type,
        risk_level: o.risk_level,
        red_lots: o.red_lots ?? 0,
        lots: o.lots ?? 0,
        count: l.count ?? Math.round(l.weight ?? 0),
        amount: l.amount ?? null,
        masked: !!o.masked,
        direction: l.type === "handoff" ? (s === c.id ? "out" : "in") : "",
        fields: l.fields,
      });
      groups.set(l.type, list);
    }
    return {
      center: { id: c.id, type: c.type, label: c.label, risk_level: c.risk_level, risk_score: c.risk_score, red_lots: c.red_lots ?? 0, lots: c.lots ?? 0, masked: !!c.masked, region: c.region ?? null },
      groups: REL_ORDER.filter((t) => groups.has(t)).map((t) => {
        const items = groups.get(t)!.sort((a, b) => b.count - a.count);
        return { type: t, count: items.length, lots: items.reduce((s, x) => s + x.count, 0), items, truncated: !!g.truncated };
      }),
      approx: !!g.truncated,
    };
  }
}

/** Relation group titles depend on which side the centre node is on. */
function relTitle(t: NetEdgeKind, center: NetNodeType): string {
  switch (t) {
    case "registry":
      return "Reestr maydoni mos";
    case "handoff":
      return "G‘olib o‘zgargan";
    case "cobid":
      return "Bir lotda qatnashgan";
    case "contract":
      return center === "supplier" ? "Buyurtmachilar (shartnoma)" : center === "customer" ? "Yetkazib beruvchilar (shartnoma)" : "Shartnomalar";
    case "sells":
      return center === "category" ? "Yetkazib beruvchilar" : "Tovar guruhlari";
    case "located":
      return center === "region" ? "Shu hududdagi firmalar" : "Hudud";
    default:
      return String(t);
  }
}
const REL_ICON: Record<NetEdgeKind, typeof IconLink> = {
  registry: IconLink,
  handoff: IconArrowRight,
  cobid: IconUsers,
  contract: IconShield,
  sells: IconChart,
  located: IconPin,
};
const REL_COLOR: Record<NetEdgeKind, string> = {
  registry: NET_COLORS.registry,
  handoff: NET_COLORS.handoff,
  cobid: NET_COLORS.cobid,
  contract: "#4b5878",
  sells: "#b7791f",
  located: "#0e8f86",
};

/** Plain words for one partner line in the drill-down list. */
function relLine(t: NetEdgeKind, it: RelItem): string {
  const n = fmtInt(it.count);
  switch (t) {
    case "registry":
      return `${regLabel(it.fields)} · ${n} ${tr("lot")}`;
    case "handoff":
      return it.direction === "in" ? tr("Lot shu firmaga o‘tgan · {n} lot", { n }) : it.direction === "out" ? tr("Lot boshqa firmaga o‘tgan · {n} lot", { n }) : `${n} ${tr("lot")}`;
    case "cobid":
      return tr("{n} lotda birga", { n });
    case "contract":
      return `${n} ${tr("lot")}${it.amount ? ` · ${fmtSom(it.amount)}` : ""}`;
    default:
      return `${n} ${tr("lot")}`;
  }
}

export const SIG3_LABEL: Record<Sig3, string> = {
  qizil: "Tekshirishga arziydi",
  sariq: "Yuqori signalli lot bor",
  yashil: "Signal past",
};
const SIG3_HINT: Record<Sig3, string> = {
  qizil: "yuqori signalli lotlar ulushi chegaradan yuqori",
  sariq: "yuqori signalli lot bor, ulushi chegaradan past",
  yashil: "yuqori signalli lot yo‘q",
};
const SIG3_ORDER: Sig3[] = ["qizil", "sariq", "yashil"];

/** lg+ layout switch: overlays on the stage (wide) vs. stacked sections under it (phones, tablets). */
function useWide(): boolean {
  const q = "(min-width: 1024px)";
  const [v, setV] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const on = () => setV(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return v;
}

/* ---------------- small pieces ---------------- */
export function ShapeIcon({ type, color = NET_COLORS.muted, size = 14 }: { type: NetNodeType; color?: string; size?: number }) {
  const s = size;
  const h = s / 2;
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden className="shrink-0">
      {type === "customer" && <rect x={1.5} y={1.5} width={s - 3} height={s - 3} rx={1} fill={color} />}
      {type === "category" && <polygon points={`${h},1 ${s - 1},${s - 1.5} 1,${s - 1.5}`} fill={color} />}
      {type === "region" && <polygon points={`${h},0.5 ${s - 0.5},${h} ${h},${s - 0.5} 0.5,${h}`} fill={color} />}
      {type === "supplier" && <circle cx={h} cy={h} r={h - 1} fill={color} />}
    </svg>
  );
}

function EdgeIcon({ type }: { type: NetEdgeKind }) {
  const dash = EDGE_DASH[type];
  return (
    <svg width={28} height={10} viewBox="0 0 28 10" aria-hidden className="shrink-0">
      <line x1={1} y1={5} x2={type === "handoff" ? 21 : 27} y2={5} stroke={edgeColor(type, true)} strokeWidth={type === "registry" ? 4.5 : 2} strokeDasharray={dash ? dash.join(" ") : undefined} />
      {type === "handoff" && <polygon points="20,1 27,5 20,9" fill={NET_COLORS.handoff} />}
    </svg>
  );
}

function Pill({ on, onClick, children, label }: { on: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      onClick={onClick}
      className={cx(
        "inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3.5 text-[14px] font-semibold transition-colors",
        on ? "pill-active" : "glass-pill text-ink-2 hover:bg-white/90",
      )}
    >
      {children}
    </button>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="glass-pill flex shrink-0 p-1">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cx(
            "h-9 whitespace-nowrap rounded-full px-3.5 text-[13.5px] font-semibold transition-colors",
            value === o.v ? "pill-active" : "text-ink-2 hover:bg-white/70 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SignalBadge({ level }: { level: Sig3 }) {
  const tone = { qizil: "border-coral/30 bg-[#feeceb] text-[#b42318]", sariq: "border-amber/40 bg-[#fff4e0] text-[#b54708]", yashil: "border-teal/30 bg-[#e6f8ee] text-[#067647]" }[level];
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-semibold", tone)}>
      <span className="size-2 rounded-full" style={{ background: SIG3_COLOR[level] }} aria-hidden />
      {tr(SIG3_LABEL[level])}
    </span>
  );
}

/** Demo niqobi: supplier names (incl. YTT aliases) become "Firma A/B…"; public customers, categories, regions stay. */
const show = (type: NetNodeType, label: string, masked: boolean) => (masked && type === "supplier" ? maskName(clean(label)) : clean(label));

/* ---------------- radar (pure SVG; values 0..1) ---------------- */
function Radar({ axes }: { axes: { axis: string; value: number; hint?: string }[] }) {
  const W = 380;
  const H = 260;
  const cx0 = W / 2;
  const cy0 = H / 2;
  const R = 70;
  const n = axes.length;
  const clamp = (v: number) => Math.max(0.02, Math.min(1, v || 0));
  const pt = (i: number, r: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx0 + Math.cos(a) * r, cy0 + Math.sin(a) * r] as const;
  };
  const poly = axes.map((a, i) => pt(i, clamp(a.value) * R).join(",")).join(" ");
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto w-full max-w-[360px]" role="img" aria-label={`Xavf profili: ${axes.map((a) => `${a.axis} ${Math.round(a.value * 100)}%`).join(", ")}`}>
        {[0.25, 0.5, 0.75, 1].map((k) => (
          <polygon key={k} points={axes.map((_, i) => pt(i, R * k).join(",")).join(" ")} fill={k === 1 ? "rgba(231,238,255,0.45)" : "none"} stroke="#d5def0" strokeWidth={1} />
        ))}
        {axes.map((_, i) => {
          const [x, y] = pt(i, R);
          return <line key={i} x1={cx0} y1={cy0} x2={x} y2={y} stroke="#d5def0" strokeWidth={1} />;
        })}
        <polygon points={poly} fill="rgba(29,92,255,0.22)" stroke={NET_COLORS.primary} strokeWidth={2} strokeLinejoin="round" />
        {axes.map((a, i) => {
          const [x, y] = pt(i, clamp(a.value) * R);
          return <circle key={i} cx={x} cy={y} r={3} fill={NET_COLORS.primary} />;
        })}
        {axes.map((a, i) => {
          const [x, y0] = pt(i, R + 12);
          const side = Math.abs(x - cx0) < 6 ? 0 : x > cx0 ? 1 : -1;
          const anchor = side === 0 ? "middle" : side > 0 ? "start" : "end";
          // top label sits above the tip, bottom label below it, side labels centred on the tip
          const y = side === 0 ? (y0 < cy0 ? y0 - 16 : y0 + 4) : y0 - 7;
          return (
            <text key={i} x={x} y={y} textAnchor={anchor} fontSize={12} fill="#2b3a63" fontWeight={600} dominantBaseline="hanging">
              <title>{a.hint}</title>
              <tspan x={x}>{a.axis}</tspan>
              <tspan x={x} dy={14} fill="#4b5878" fontWeight={500}>
                {Math.round(a.value * 100)}%
              </tspan>
            </text>
          );
        })}
      </svg>
    </figure>
  );
}

/** PageRank percentile (0..1, 1 = most central) -> "eng yuqori 0,1% ichida". */
function centrality(pct: number | null | undefined): string {
  if (pct == null) return "—";
  const top = 1 - pct;
  return top < 0.001 ? tr("eng yuqori 0,1% ichida") : `${tr("eng yuqori")} ${fmtPct(top, top < 0.1 ? 1 : 0)} ${tr("ichida")}`;
}


/** Monthly activity of one node (real timeline rows): bar = lots, red cap = high-signal lots. */
function ActivityBars({ timeline, color }: { timeline: NetProfile["timeline"]; color: string }) {
  const rows = timeline ?? [];
  if (!rows.length) return <p className="mt-2 text-[12.5px] text-muted">{tr("Oylik faollik ma’lumoti yo‘q.")}</p>;
  const max = Math.max(1, ...rows.map((r) => r.lots));
  const W = 300;
  const H = 54;
  const bw = W / rows.length;
  const total = rows.reduce((s, r) => s + r.lots, 0);
  const red = rows.reduce((s, r) => s + r.red, 0);
  const fmtM = (m: string) => m.split("-").reverse().join(".");
  return (
    <figure className="mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[54px] w-full" role="img" aria-label={tr("Oylik faollik: {a} oy, {b} lot, shundan {c} tasi yuqori signalli", { a: rows.length, b: fmtInt(total), c: fmtInt(red) })}>
        {rows.map((r, i) => {
          const h = Math.max(1.5, (r.lots / max) * (H - 2));
          const rh = r.red ? Math.max(2, (r.red / max) * (H - 2)) : 0;
          return (
            <g key={r.month}>
              <title>{`${fmtM(r.month)}: ${fmtInt(r.lots)} ${tr("lot")}${r.red ? `, ${fmtInt(r.red)} ${tr("yuqori signalli")}` : ""}`}</title>
              <rect x={i * bw + bw * 0.18} y={H - h} width={Math.max(1, bw * 0.64)} height={h} rx={Math.min(2, bw * 0.3)} fill={withAlpha(color, 0.35)} />
              {rh > 0 && <rect x={i * bw + bw * 0.18} y={H - rh} width={Math.max(1, bw * 0.64)} height={rh} rx={Math.min(2, bw * 0.3)} fill={SIG3_COLOR.qizil} />}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex justify-between text-[11.5px] text-muted tabular">
        <span>{fmtM(rows[0].month)}</span>
        <span>{tr("oylik lotlar")}</span>
        <span>{fmtM(rows[rows.length - 1].month)}</span>
      </figcaption>
    </figure>
  );
}

/* ---------------- detail panel (right side) ---------------- */
function NodePanel({
  id,
  masked,
  inEgo,
  inTree,
  onClose,
  onSelect,
  onEgo,
  onTree,
}: {
  id: string;
  masked: boolean;
  inEgo: boolean;
  inTree: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onEgo: (id: string) => void;
  onTree: (id: string) => void;
}) {
  const { data: p, loading, error, reload } = useAsync<NetProfile>(() => getNetNode(id), [id]);
  if (error && !p)
    return error instanceof NotFoundError ? (
      <EmptyState title={tr("Tugun topilmadi")} hint={error.message} action={<Button variant="secondary" onClick={onClose}>{tr("Yopish")}</Button>} />
    ) : (
      <ErrorState message={error.message} onRetry={reload} />
    );
  if (!p)
    return (
      <div className="p-5">
        <SkeletonRows n={6} h={44} />
      </div>
    );
  const m = p.metrics ?? {};
  const name = show(p.type, p.label, masked);
  const hideStir = masked && p.type === "supplier";
  const facts = (p.explanations ?? []).map((t) => maskText(t));
  const ladder = (p as NetProfile & { ladder?: Ladder }).ladder;
  const partners = (p.partners ?? []) as unknown as PartnerX[];
  const regItem = ladder?.items.find((it) => it.key === "registry");
  const level = sig3({ risk_level: p.risk_level, red_lots: m.red_lots });
  const color = SIG3_COLOR[level];
  const lastMonth = p.timeline?.length ? p.timeline[p.timeline.length - 1].month : null;
  // registry: three explicit states
  const regStateKey: "mos" | "topilmadi" | "yetishmaydi" = regItem ? "mos" : p.type === "supplier" && !p.masked && p.stir ? "topilmadi" : "yetishmaydi";
  const checks = [
    regItem ? "Reestr yozuvini bugungi sana bilan qayta oching: rahbar va ta’sischi hali ham mosmi?" : "Reestrda rahbar, ta’sischi, manzil va telefon yozuvlarini solishtiring.",
    "Umumiy lotlarning bayonnomalarida takliflar va rad etish sabablarini o‘qing.",
    "Bir buyurtmachi takror chiqsa, shartnomalar tarixini “Buyurtmachilarni ko‘rsatish” bilan ko‘ring.",
    "Bu kuzatuv — signal, ayblov emas: yakuniy xulosani inson chiqaradi.",
  ];
  return (
    <div className={cx("flex flex-col gap-4 p-4 sm:p-5", loading && "opacity-70")}>
      {/* crumb + close */}
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-semibold text-muted">
          <ShapeIcon type={p.type} color={color} />
          <span className="truncate">{[TYPE_LABEL[p.type] ?? p.type, p.region].filter(Boolean).join(" · ")}</span>
        </span>
        <button type="button" onClick={onClose} aria-label={tr("Panelni yopish")} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-white hover:text-ink">
          <IconX size={20} />
        </button>
      </div>
      <div className="-mt-2">
        <h2 className="break-words font-display text-[21px] font-bold leading-snug text-ink">{name}</h2>
        <p className="mt-0.5 text-[13px] text-muted">{p.masked ? tr("yakka tadbirkor (taxallus)") : p.stir ? `STIR: ${hideStir ? maskStir(p.stir) : p.stir}` : null}</p>
      </div>

      {/* status row: signal + last activity + actions */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-white bg-white/70 p-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <SignalBadge level={level} />
          {lastMonth && (
            <span className="text-[12.5px] text-muted">
              {tr("Oxirgi faollik")}: <b className="font-semibold text-ink tabular">{lastMonth.split("-").reverse().join(".")}</b>
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {!inTree && (
            <Button variant="secondary" className="h-10 flex-1" onClick={() => onTree(p.id)}>
              <IconList size={16} /> {tr("Daraxtda ochish")}
            </Button>
          )}
          {!inEgo && (
            <Button variant="secondary" className="h-10 flex-1" onClick={() => onEgo(p.id)}>
              <IconNetwork size={16} /> {tr("Atrofini ochish")}
            </Button>
          )}
        </div>
      </div>

      {/* signal card: high-signal share + monthly activity */}
      <section className="rounded-2xl border p-3.5" style={{ borderColor: withAlpha(color, 0.35), background: `linear-gradient(180deg, ${withAlpha(color, 0.1)}, rgba(255,255,255,0.75))` }} aria-labelledby="sig-h">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p id="sig-h" className="text-[12.5px] font-semibold text-ink-2">
              {tr("Yuqori signalli lotlar ulushi")}
            </p>
            <p className="font-display text-[30px] font-extrabold leading-tight tabular" style={{ color: level === "yashil" ? "#067647" : level === "sariq" ? "#b54708" : "#b42318" }}>
              {(m.scored_lots ?? 0) > 0 ? fmtPct(m.red_share ?? 0, 1) : "—"}
            </p>
            <p className="text-[12px] text-muted tabular">
              {(m.scored_lots ?? 0) > 0 ? tr("{a} / {b} baholangan lot", { a: fmtInt(m.red_lots ?? 0), b: fmtInt(m.scored_lots ?? 0) }) : tr("baholangan lot yo‘q")}
            </p>
          </div>
          <span className="rounded-full border border-white bg-white/85 px-2.5 py-1 text-[12px] font-semibold text-ink-2">{tr(SIG3_HINT[level])}</span>
        </div>
        <ActivityBars timeline={p.timeline} color={color === SIG3_COLOR.qizil ? NET_COLORS.primary : color} />
      </section>

      {/* 2×2 stats */}
      <dl className="grid grid-cols-2 gap-2 text-[13px]">
        {[
          [tr("Lotlar"), fmtInt(m.lots ?? 0), IconChart],
          [tr("Shartnomalar summasi"), m.contract_amount != null ? fmtSom(m.contract_amount) : "—", IconBuilding],
          [tr("Bog‘lanishlar"), fmtInt(m.degree ?? 0), IconNetwork],
          [tr("Rad etish → 2-o‘rin"), fmtInt(m.handoffs ?? 0), IconArrowRight],
        ].map(([k, v, I]) => {
          const Ico = I as typeof IconChart;
          return (
            <div key={k as string} className="rounded-xl border border-white bg-white/70 px-3 py-2.5">
              <dd className="flex items-center gap-1.5 font-display text-[17px] font-bold text-ink tabular">
                <Ico size={16} className="shrink-0 text-muted" /> {v as string}
              </dd>
              <dt className="mt-0.5 text-[12.5px] text-muted">{k as string}</dt>
            </div>
          );
        })}
      </dl>

      {/* what the sources say (rule-based evidence ladder) */}
      <section aria-labelledby="src-h">
        <h3 id="src-h" className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <IconInfo size={17} className="text-primary" /> {tr("Manbada nima bor?")}
        </h3>
        <div className={cx("mt-2 rounded-xl border px-3 py-2 text-[13.5px]", regItem ? "border-[#ddd6fe] bg-[#f5f3ff]" : "border-white bg-white/70")}>
          <p className={cx("font-bold", regItem ? "text-[#4c1d95]" : "text-ink")}>
            {tr("Reestr")}: {tr(REG_STATE_LABEL[regStateKey])}
          </p>
          {regItem && <p className="mt-0.5 text-ink-2">{regLabel(regItem.fields?.length ? regFieldKeys(regItem.fields) : undefined)}</p>}
          {regItem && addressOnly(regItem.fields) && <p className="mt-0.5 text-[12px] italic leading-snug text-muted">{tr(ADDRESS_ONLY_NOTE)}</p>}
        </div>
        {(ladder?.items.length ?? 0) > 0 && (
          <ul className="mt-1 divide-y divide-[#e6ebf5]">
            {ladder!.items.map((it) => {
              const I = LADDER_ICON[it.key] ?? IconInfo;
              return (
                <li key={it.key} className="flex items-start gap-3 py-2.5">
                  <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", it.key === "registry" ? "bg-[#ede9fe] text-[#5b21b6]" : it.key === "handoff" ? "bg-primary-soft text-primary" : "bg-[#eef1f7] text-[#4b5878]")}>
                    <I size={20} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="rounded-full border border-[#dfe5f2] bg-white px-2 py-px text-[12px] font-bold text-ink">{tr(LADDER_TAG[it.key] ?? it.tag ?? it.label)}</span>
                    <span className="mt-1 block text-[13.5px] leading-snug text-ink-2" lang="uz">
                      {maskText(it.what ?? it.short ?? it.text)}
                    </span>
                    {(it.counterparts?.length ?? 0) > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1.5">
                        {it.counterparts!.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onSelect(c.id)}
                            className="inline-flex h-8 max-w-full items-center gap-1 rounded-full bg-primary-soft px-2.5 text-[12.5px] font-semibold text-primary hover:bg-[#dce7ff]"
                            title={tr("Shu tugunga o‘tish")}
                          >
                            {c.type === "customer" ? <IconShield size={13} className="shrink-0" /> : <IconBuilding size={13} className="shrink-0" />}
                            <span className="truncate">{show(c.type, c.label, masked)}</span>
                            <IconArrowRight size={13} className="shrink-0" />
                          </button>
                        ))}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {ladder?.weak_only && (
          <p className="mt-1 flex items-center gap-2 rounded-xl border border-[#e3e8f3] bg-[#f6f8fc] px-3 py-2 text-[13px] text-muted" role="note">
            <IconInfo size={16} className="shrink-0" />
            <span lang="uz">{tr("Faqat kontekst: reestr mosligi va hujjatdagi natija o‘zgarishi topilmadi.")}</span>
          </p>
        )}
      </section>

      <section aria-labelledby="check-h">
        <h3 id="check-h" className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <IconCheck size={17} className="text-primary" /> {tr("Yana nimani tekshirish kerak?")}
        </h3>
        <ul className="mt-2 flex flex-col gap-1.5 text-[13.5px] leading-snug text-ink-2" lang="uz">
          {checks.map((t) => (
            <li key={t} className="flex gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
              <span>{tr(t)}</span>
            </li>
          ))}
        </ul>
      </section>

      <details className="group rounded-xl border border-white bg-white/60 px-3 py-2 [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-bold text-ink">
          <span className="flex items-center gap-2">
            <IconChart size={18} className="text-muted" /> {tr("Batafsil")}
          </span>
          <IconArrowRight size={16} className="rotate-90 text-primary transition-transform group-open:-rotate-90" />
        </summary>
        <div className="mt-2 flex flex-col gap-4">
          {p.radar?.length > 0 && <Radar axes={p.radar} />}
          {partners.length > 0 && (
            <section>
              <h3 className="mb-1 text-[14.5px] font-bold text-ink">{tr("Kim bilan va nega bog‘liq")}</h3>
              <ul className="flex flex-col gap-1">
                {partners.slice(0, 8).map((x) => (
                  <li key={`${x.id}-${x.edge_type}`}>
                    <button
                      type="button"
                      onClick={() => onSelect(x.id)}
                      className={cx(
                        "flex min-h-11 w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-white/80",
                        x.edge_type === "registry" && "border-l-[4px] border-[#5b21b6] bg-[#f5f3ff]/80",
                      )}
                    >
                      <span className="mt-1">
                        <ShapeIcon type={x.type} color={x.risk_level === "qizil" ? SIG3_COLOR.qizil : NET_COLORS.muted} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-1 font-semibold text-ink">{show(x.type, x.label, masked)}</span>
                        <span className={cx("block text-[12.5px] leading-snug", x.edge_type === "registry" ? "font-semibold text-[#4c1d95]" : "text-muted")}>
                          {edgeWhy({ type: x.edge_type, count: x.count, weight: x.weight, amount: x.amount, fields: x.fields, direction: x.direction })}
                        </span>
                        {x.edge_type === "registry" && addressOnly(x.fields) && <span className="block text-[12px] italic leading-snug text-muted">{tr(ADDRESS_ONLY_NOTE)}</span>}
                      </span>
                      <IconArrowRight size={15} className="mt-1 shrink-0 text-primary" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            {tr("NeoTech bali")}: <span className="font-semibold text-ink tabular">{fmtDec(p.risk_score ?? 0, 1)}</span>
            <span aria-hidden>·</span>
            {tr("Markaziylik")}: <span className="font-semibold text-ink">{centrality(m.pagerank_pct)}</span>
          </div>

          {facts.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-[14.5px] font-bold text-ink">{tr("Boshqa signallar")}</h3>
              <ul className="flex flex-col gap-1.5 text-[13px] leading-snug text-ink-2">
                {facts.map((t, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {p.last_lots?.length > 0 && (
            <section>
              <h3 className="mb-1 text-[14.5px] font-bold text-ink">{tr("Oxirgi lotlar")}</h3>
              <ul className="flex flex-col gap-1">
                {p.last_lots.slice(0, 5).map((l) => (
                  <li key={l.lot_id}>
                    <Link to={`/lot/${encodeURIComponent(l.lot_id)}`} className="flex min-h-11 items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-[13px] hover:bg-white/70">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-ink">{maskText(clean(l.title)) || `Lot ${l.lot_id}`}</span>
                        <span className="block truncate text-muted">
                          {fmtDateDots(l.date)} · {l.amount_som != null ? fmtSom(l.amount_som) : "—"}
                        </span>
                      </span>
                      <IconArrowRight size={16} className="shrink-0 text-primary" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </details>

      <p className="flex items-center gap-2 border-t border-[#e6ebf5] pt-3 text-[13px] text-ink-2">
        <IconNetwork size={17} className="shrink-0 text-muted" />
        <span>
          {CREDIT} · <span className="text-muted">{tr("xavf signali, ayblov emas")}</span>
        </span>
      </p>
    </div>
  );
}


/* ================= dashboard pieces ================= */
type Rejim = "graf" | "daraxt" | "royxat";

function ToolBtn({ label, onClick, on = false, disabled = false, children, expanded }: { label: string; onClick: () => void; on?: boolean; disabled?: boolean; children: ReactNode; expanded?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={expanded === undefined ? on : undefined}
      aria-expanded={expanded}
      className={cx(
        "inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 text-[13.5px] font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40",
        on ? "pill-active" : "text-ink-2 hover:bg-white/80 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
const ToolSep = () => <span aria-hidden className="mx-0.5 h-6 w-px shrink-0 bg-[#d9e2f3]" />;

function TreeGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="5" cy="12" r="2.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="16" width="7" height="5" rx="1.5" />
      <path d="M7.5 12h3M10.5 5.5v13M10.5 5.5H14M10.5 18.5H14" />
    </svg>
  );
}
function FitGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
    </svg>
  );
}
function FilterGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 5h16l-6 7.5V19l-4 1.5v-8L4 5z" />
    </svg>
  );
}

/** Floating toolbar (top centre of the stage): view · zoom · filter · colour. */
function Toolbar({
  rejim,
  onRejim,
  controls,
  filterOpen,
  onFilter,
  filterCount,
  mode,
  onMode,
}: {
  rejim: Rejim;
  onRejim: (r: Rejim) => void;
  controls: MutableRefObject<NetControls | null>;
  filterOpen: boolean;
  onFilter: () => void;
  filterCount: number;
  mode: ColorMode;
  onMode: (m: ColorMode) => void;
}) {
  const graph = rejim === "graf";
  return (
    <div role="toolbar" aria-label={tr("Tarmoq asboblari")} className="no-scrollbar pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto glass-pill p-1">
      <ToolBtn label={tr("Graf")} on={rejim === "graf"} onClick={() => onRejim("graf")}>
        <IconNetwork size={18} /> <span className="hidden sm:inline">{tr("Graf")}</span>
      </ToolBtn>
      <ToolBtn label={tr("Daraxt")} on={rejim === "daraxt"} onClick={() => onRejim("daraxt")}>
        <TreeGlyph /> <span className="hidden sm:inline">{tr("Daraxt")}</span>
      </ToolBtn>
      <ToolBtn label={tr("Ro‘yxat")} on={rejim === "royxat"} onClick={() => onRejim("royxat")}>
        <IconList size={18} /> <span className="hidden sm:inline">{tr("Ro‘yxat")}</span>
      </ToolBtn>
      <ToolSep />
      <ToolBtn label={tr("Yaqinlashtirish")} disabled={!graph} onClick={() => controls.current?.zoomIn()}>
        <span aria-hidden className="text-[20px] leading-none">+</span>
      </ToolBtn>
      <ToolBtn label={tr("Uzoqlashtirish")} disabled={!graph} onClick={() => controls.current?.zoomOut()}>
        <span aria-hidden className="text-[20px] leading-none">−</span>
      </ToolBtn>
      <ToolBtn label={tr("Ekranga moslash")} disabled={!graph} onClick={() => controls.current?.fit()}>
        <FitGlyph />
      </ToolBtn>
      <ToolSep />
      <ToolBtn label={tr("Filtrlar")} expanded={filterOpen} on={filterOpen} onClick={onFilter} disabled={rejim === "royxat"}>
        <FilterGlyph /> <span className="hidden sm:inline">{tr("Filtr")}</span>
        {filterCount > 0 && <span className={cx("grid min-w-5 place-items-center rounded-full px-1 text-[11.5px] tabular", filterOpen ? "bg-white/25" : "bg-primary text-white")}>{filterCount}</span>}
      </ToolBtn>
      {graph && (
        <>
          <ToolSep />
          <div role="group" aria-label={tr("Rang")} className="flex shrink-0 rounded-full bg-white/55 p-0.5">
            {(
              [
                ["risk", tr("Signal")],
                ["cluster", tr("Jamoalar")],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={mode === v}
                onClick={() => onMode(v)}
                className={cx("h-9 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-colors", mode === v ? "pill-active" : "text-ink-2 hover:text-ink")}
              >
                {v === "risk" && (
                  <span aria-hidden className="mr-1.5 inline-flex gap-0.5 align-middle">
                    {SIG3_ORDER.map((s) => (
                      <span key={s} className="size-2 rounded-full" style={{ background: SIG3_COLOR[s] }} />
                    ))}
                  </span>
                )}
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Year rail (video: left timeline). Bars = real monthly lot counts; a year switches the overview to that year. */
function TimelineRail({ ov, year, onYear, vertical }: { ov: Overview; year: number | null; onYear: (y: number | null) => void; vertical: boolean }) {
  const byYear = useMemo(() => {
    const m = new Map<number, Overview["months"]>();
    for (const r of ov.months) {
      const y = Number(r.month.slice(0, 4));
      m.set(y, [...(m.get(y) ?? []), r]);
    }
    return m;
  }, [ov.months]);
  const max = Math.max(1, ...ov.months.map((r) => r.lots));
  const years = ov.years.map((y) => y.year);
  if (!years.length) return null;
  const btn = (on: boolean) =>
    cx(
      "rounded-full text-[13px] font-bold tabular transition-colors",
      on ? "pill-active" : "text-ink-2 hover:bg-white hover:text-ink",
    );
  if (!vertical)
    return (
      <div role="group" aria-label={tr("Yil bo‘yicha")} className="no-scrollbar flex items-center gap-1 overflow-x-auto">
        <button type="button" aria-pressed={year === null} onClick={() => onYear(null)} className={cx(btn(year === null), "h-10 shrink-0 px-3")}>
          {tr("Barcha yillar")}
        </button>
        {ov.years.map((y) => (
          <button key={y.year} type="button" aria-pressed={year === y.year} onClick={() => onYear(y.year)} className={cx(btn(year === y.year), "h-10 shrink-0 px-3")} title={tr("{a} lot, {b} yuqori signalli", { a: fmtInt(y.lots), b: fmtInt(y.red) })}>
            {y.year}
          </button>
        ))}
      </div>
    );
  return (
    <nav aria-label={tr("Yil bo‘yicha")} className="pointer-events-auto flex w-[92px] flex-col gap-1 glass-strong !rounded-2xl p-1.5">
      <button type="button" aria-pressed={year === null} onClick={() => onYear(null)} className={cx(btn(year === null), "h-9 px-1 text-[12px]")}>
        {tr("Hammasi")}
      </button>
      {years.map((y) => {
        const rows = byYear.get(y) ?? [];
        const info = ov.years.find((x) => x.year === y)!;
        return (
          <button
            key={y}
            type="button"
            aria-pressed={year === y}
            onClick={() => onYear(year === y ? null : y)}
            className={cx(btn(year === y), "flex h-[58px] items-center gap-1.5 px-1.5")}
            title={tr("{a} lot, {b} yuqori signalli", { a: fmtInt(info.lots), b: fmtInt(info.red) })}
          >
            <svg width={30} height={48} viewBox="0 0 30 48" aria-hidden className="shrink-0">
              {Array.from({ length: 12 }, (_, i) => {
                const r = rows.find((x) => Number(x.month.slice(5, 7)) === i + 1);
                const w = r ? Math.max(1.5, (r.lots / max) * 28) : 0;
                return (
                  <g key={i}>
                    {w > 0 && <rect x={0} y={i * 4} width={w} height={2.6} rx={1} fill={year === y ? "rgba(255,255,255,0.85)" : withAlpha(NET_COLORS.primary, 0.45)} />}
                    {r && r.red > 0 && <circle cx={Math.min(28.5, w + 2.5)} cy={i * 4 + 1.3} r={1.4} fill={SIG3_COLOR.qizil} />}
                  </g>
                );
              })}
            </svg>
            <span>{y}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** Legend that is also the red / amber / green filter (dims the other levels on the canvas). */
function LegendCard({
  counts,
  sigOn,
  onToggle,
  onAll,
  ov,
  showContract,
  presentEdges,
  ring,
  compact,
}: {
  counts: Record<Sig3, number>;
  sigOn: Set<Sig3>;
  onToggle: (s: Sig3) => void;
  onAll: () => void;
  ov: Overview | null;
  showContract: boolean;
  presentEdges: Set<string>;
  ring: boolean;
  compact: boolean;
}) {
  const [open, setOpen] = useState(!compact);
  const filtered = sigOn.size > 0 && sigOn.size < 3;
  return (
    <section aria-label={tr("Shartli belgilar")} className="pointer-events-auto glass-strong !rounded-2xl p-3 text-[12.5px] text-ink-2">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-bold uppercase tracking-wide text-muted">{tr("Signal (lot bo‘yicha)")}</h3>
        {filtered && (
          <button type="button" onClick={onAll} className="rounded-lg px-1.5 text-[12px] font-semibold text-primary hover:underline">
            {tr("Hammasi")}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1" role="group" aria-label={tr("Signal darajasi bo‘yicha ajratish")}>
        {SIG3_ORDER.map((s) => {
          const on = !filtered || sigOn.has(s);
          return (
            <button
              key={s}
              type="button"
              aria-pressed={filtered ? sigOn.has(s) : false}
              onClick={() => onToggle(s)}
              title={tr(SIG3_HINT[s])}
              className={cx("flex min-h-9 items-center gap-2 rounded-xl border px-2 text-left transition-colors", filtered && sigOn.has(s) ? "border-primary/40 bg-white" : "border-transparent hover:bg-white", !on && "opacity-45")}
            >
              <span aria-hidden className="size-3.5 shrink-0 rounded-full ring-2 ring-white" style={{ background: SIG3_COLOR[s] }} />
              <span className="min-w-0 flex-1 font-semibold text-ink">{tr(SIG3_LABEL[s])}</span>
              <span className="tabular text-muted">{fmtInt(counts[s])}</span>
            </button>
          );
        })}
      </div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 flex min-h-8 w-full items-center justify-between rounded-lg text-[11.5px] font-bold uppercase tracking-wide text-muted hover:text-ink">
        {tr("Belgilar")}
        <IconArrowRight size={14} className={cx("transition-transform", open ? "-rotate-90" : "rotate-90")} />
      </button>
      {open && (
        <div className="mt-1 flex flex-col gap-1">
          {TYPES.map((t) => (
            <span key={t} className="flex items-center gap-2">
              <ShapeIcon type={t} color={NET_COLORS.muted} size={12} />
              <span className="min-w-0 flex-1">{TYPE_LABEL[t]}</span>
              {ov?.node_types?.[t] != null && <span className="tabular text-muted">{fmtInt(ov.node_types[t]!)}</span>}
            </span>
          ))}
          <span aria-hidden className="my-1 h-px bg-[#e3e9f4]" />
          {LEGEND.map(({ type, text }) => (
            <span key={type} className={cx("flex items-center gap-2", type === "contract" && !showContract && "opacity-50")} title={tr(text)}>
              <EdgeIcon type={type} />
              <span className={cx("min-w-0 flex-1", type === "registry" && "font-semibold text-[#4c1d95]")}>{tr(EDGE_LABEL[type])}</span>
            </span>
          ))}
          {EDGES.filter((e) => (e === "sells" || e === "located") && presentEdges.has(e)).map((e) => (
            <span key={e} className="flex items-center gap-2">
              <EdgeIcon type={e} /> <span>{tr(EDGE_LABEL[e])}</span>
            </span>
          ))}
          {ring && (
            <span className="flex items-center gap-2">
              <span aria-hidden className="size-3.5 rounded-full border-[3px] border-amber bg-white" /> {tr("tanlangan to‘plam")}
            </span>
          )}
        </div>
      )}
    </section>
  );
}

/** Search (video: "Ask a question"): node name / STIR inside the view, 9-digit STIR → firm, long number → lot page. */
function SearchBox({ nodes, onPick, onStir, placeholder }: { nodes: NetNodeX[]; onPick: (id: string) => void; onStir: (id: string) => void; placeholder: string }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();
  const digits = /^\d+$/.test(needle);
  const sugg = needle.length >= 2 ? nodes.filter((n) => n.label.toLowerCase().includes(needle) || (digits && (n.stir ?? "").includes(needle))).slice(0, 7) : [];
  const pick = (id: string) => {
    onPick(id);
    setOpen(false);
    setQ("");
    setHint(null);
  };
  const submit = () => {
    const v = q.trim().replace(/\s+/g, "");
    if (/^\d{9}$/.test(v)) {
      setQ("");
      return onStir(`s:${v}`);
    }
    if (/^\d{10,}$/.test(v)) return navigate(`/lot/${v}`);
    if (sugg[0]) return pick(sugg[0].id);
    setHint(v ? tr("Bu ko‘rinishda topilmadi. STIR (9 raqam) yoki lot raqamini kiriting.") : tr("STIR (9 raqam) yoki lot raqamini kiriting."));
  };
  return (
    <div className="relative">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="glass-pill flex h-12 items-center gap-2 pl-4 pr-1.5 focus-within:ring-2 focus-within:ring-primary/40"
      >
        <IconSearch size={18} className="shrink-0 text-muted" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setHint(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-autocomplete="list"
          aria-controls="net-search-list"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
          inputMode="search"
        />
        <button type="submit" aria-label={tr("Qidirish")} className="pill-active grid size-9 shrink-0 place-items-center rounded-full">
          <IconArrowRight size={17} />
        </button>
      </form>
      {open && sugg.length > 0 && (
        <ul id="net-search-list" role="listbox" className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-[280px] overflow-y-auto rounded-2xl border border-white bg-white p-1 shadow-[0_18px_40px_-16px_rgba(25,45,110,0.55)]">
          {sugg.map((n) => (
            <li key={n.id} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(n.id)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2.5 text-left text-[13.5px] hover:bg-primary-soft">
                <ShapeIcon type={n.type} color={SIG3_COLOR[sig3(n)]} />
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{n.label}</span>
                <span className="shrink-0 text-[12px] text-muted">{TYPE_LABEL[n.type]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hint && (
        <p className="mt-1.5 text-[12.5px] text-muted" role="status">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Rule-based findings for the current view (video: "AI analysis" card). Counted from the loaded graph only. */
function Findings({ graph, onSelect, onClose }: { graph: NetGraphX; onSelect: (id: string) => void; onClose: () => void }) {
  const name = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const nm = (id: string | number) => name.get(String(id)) ?? String(id);
  const reg = graph.links.filter((l) => l.type === "registry");
  const hand = graph.links.filter((l) => l.type === "handoff").sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const cob = graph.links.filter((l) => l.type === "cobid" && (l.count ?? 0) >= 2).sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const core = graph.nodes.filter((n) => n.type === "supplier" || n.type === "customer");
  const red = core.filter((n) => sig3(n) === "qizil").sort((a, b) => (b.red_lots ?? 0) - (a.red_lots ?? 0));
  const amber = core.filter((n) => sig3(n) === "sariq").sort((a, b) => (b.red_lots ?? 0) - (a.red_lots ?? 0));
  const sections: { key: string; title: string; text: string; color: string; rows: { id: string; a: string; b?: string; meta: string; arrow?: boolean }[]; n: number }[] = [
    {
      key: "reg",
      title: "Reestr maydoni mos juftliklar",
      text: "G‘olib va 2-o‘rindagi firma reestrda bir xil yozuvga ega.",
      color: NET_COLORS.registry,
      n: reg.length,
      rows: reg.slice(0, 5).map((l) => ({ id: String(l.source), a: nm(l.source), b: nm(l.target), meta: regLabel(l.fields) })),
    },
    {
      key: "hand",
      title: "G‘olib o‘zgargan zanjirlar",
      text: "Lot hujjatida g‘olib rad etgan va lot boshqa firmaga o‘tgan.",
      color: NET_COLORS.handoff,
      n: hand.length,
      rows: hand.slice(0, 5).map((l) => ({ id: String(l.source), a: nm(l.source), b: nm(l.target), arrow: true, meta: `${fmtInt(l.count ?? 0)} ${tr("lot")}` })),
    },
    {
      key: "cob",
      title: "Takroriy birga qatnashish",
      text: "Bir lotlarda 2 va undan ko‘p marta birga qatnashgan firmalar (zaif signal).",
      color: NET_COLORS.cobid,
      n: cob.length,
      rows: cob.slice(0, 5).map((l) => ({ id: String(l.source), a: nm(l.source), b: nm(l.target), meta: `${fmtInt(l.count ?? 0)} ${tr("lot")}` })),
    },
    {
      key: "red",
      title: "Qizil va sariq signalli tugunlar",
      text: "Yuqori signalli lotlari bor yetkazib beruvchi va buyurtmachilar.",
      color: SIG3_COLOR.qizil,
      n: red.length + amber.length,
      rows: [...red.slice(0, 4), ...amber.slice(0, 2)].map((n) => ({ id: n.id, a: n.label, meta: `${fmtInt(n.red_lots ?? 0)} / ${fmtInt(n.lots ?? 0)} ${tr("lot")}` })),
    },
  ].filter((s) => s.n > 0);
  return (
    <section aria-labelledby="find-h" className="pointer-events-auto glass-strong !rounded-2xl p-3.5">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h3 id="find-h" className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
            <IconChart size={17} className="text-primary" /> {tr("Ko‘rinishdagi topilmalar")}
          </h3>
          <p className="text-[12px] text-muted">{tr("Qoidaga asoslangan hisob, AI emas. Xavf signali, ayblov emas.")}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-white hover:text-ink">
          <IconX size={17} />
        </button>
      </div>
      {sections.length === 0 ? (
        <p className="py-2 text-[13.5px] text-muted">{tr("Bu ko‘rinishda reestr mosligi, g‘olib o‘zgarishi yoki yuqori signalli tugun yo‘q.")}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {sections.map((s) => (
            <div key={s.key} className="rounded-xl border border-[#e6ebf5] bg-white/80 px-3 py-2" style={{ borderLeft: `4px solid ${s.color}` }}>
              <p className="flex items-baseline justify-between gap-2">
                <span className="text-[13.5px] font-bold text-ink">{tr(s.title)}</span>
                <span className="text-[12.5px] font-semibold text-muted tabular">{fmtInt(s.n)}</span>
              </p>
              <p className="text-[12px] leading-snug text-muted">{tr(s.text)}</p>
              <ul className="mt-1 flex flex-col">
                {s.rows.map((r, i) => (
                  <li key={`${r.id}-${i}`}>
                    <button type="button" onClick={() => onSelect(r.id)} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-1 text-left text-[13px] hover:bg-primary-soft/70">
                      <span className="min-w-0 flex-1 truncate font-semibold text-ink">
                        {r.a}
                        {r.b && <span className="font-normal text-muted"> {r.arrow ? "→" : "—"} </span>}
                        {r.b}
                      </span>
                      <span className="shrink-0 text-[12px] text-muted tabular">{r.meta}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** KPI strip of the current view (video: Compliance / Total / Engagement / Implementation). */
function KpiStrip({ graph }: { graph: NetGraphX }) {
  const reg = graph.links.filter((l) => l.type === "registry").length;
  const core = graph.nodes.filter((n) => n.type === "supplier" || n.type === "customer");
  const red = core.filter((n) => sig3(n) === "qizil").length;
  const amber = core.filter((n) => sig3(n) === "sariq").length;
  const tiles: [string, ReactNode][] = [
    [tr("Tugunlar"), fmtInt(graph.nodes.length)],
    [tr("Bog‘lanishlar"), fmtInt(graph.links.length)],
    [tr("Reestr mosligi"), <span key="r" className="text-[#5b21b6]">{fmtInt(reg)}</span>],
    [
      tr("Qizil · sariq"),
      <span key="s">
        <span style={{ color: "#b42318" }}>{fmtInt(red)}</span>
        <span className="text-muted"> · </span>
        <span style={{ color: "#b54708" }}>{fmtInt(amber)}</span>
      </span>,
    ],
  ];
  return (
    <dl className="grid grid-cols-4 divide-x divide-[#e3e9f4] glass-strong !rounded-2xl py-2">
      {tiles.map(([k, v]) => (
        <div key={k} className="min-w-0 px-2 text-center sm:px-3">
          <dt className="truncate text-[11px] font-semibold text-muted sm:text-[11.5px]">{k}</dt>
          <dd className="font-display text-[17px] font-bold text-ink tabular sm:text-[19px]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------------- Daraxt: node → relation groups → partners (video: drill-down fan-out) ---------------- */
function DrillTree({
  id,
  masked,
  wide,
  selected,
  onSelect,
  onRecenter,
}: {
  id: string;
  masked: boolean;
  wide: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
  onRecenter: (id: string) => void;
}) {
  const q = useAsync<Relations>(() => getRelations(id), [id]);
  const [active, setActive] = useState<NetEdgeKind | null>(null);
  useEffect(() => setActive(null), [id]);
  const groups = q.data?.groups ?? [];
  const act = groups.find((g) => g.type === active) ?? groups[0];
  const boxRef = useRef<HTMLDivElement>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const itemRefs = useRef(new Map<string, HTMLElement>());
  const [paths, setPaths] = useState<{ key: string; d: string; color: string; on: boolean }[]>([]);

  const recompute = useCallback(() => {
    const box = boxRef.current;
    if (!box || !wide) return setPaths([]);
    const b = box.getBoundingClientRect();
    const out: { key: string; d: string; color: string; on: boolean }[] = [];
    const curve = (x1: number, y1: number, x2: number, y2: number) => {
      const mx = (x1 + x2) / 2;
      return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
    };
    const o = orbRef.current?.getBoundingClientRect();
    if (o)
      for (const [k, el] of cardRefs.current) {
        const c = el.getBoundingClientRect();
        const on = k === act?.type;
        out.push({ key: `c-${k}`, d: curve(o.right - b.left, o.top + o.height / 2 - b.top, c.left - b.left, c.top + c.height / 2 - b.top), color: on ? REL_COLOR[k as NetEdgeKind] : "#b9c4dc", on });
      }
    const ac = act ? cardRefs.current.get(act.type)?.getBoundingClientRect() : undefined;
    const lr = listRef.current?.getBoundingClientRect();
    if (ac && lr && act)
      for (const [k, el] of itemRefs.current) {
        const r = el.getBoundingClientRect();
        const y = r.top + r.height / 2;
        if (y < lr.top || y > lr.bottom) continue;
        out.push({ key: `i-${k}`, d: curve(ac.right - b.left, ac.top + ac.height / 2 - b.top, r.left - b.left, y - b.top), color: REL_COLOR[act.type], on: k === selected });
      }
    setPaths(out);
  }, [wide, act, selected]);

  useLayoutEffect(() => {
    recompute();
  }, [recompute, q.data]);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => recompute());
    ro.observe(el);
    return () => ro.disconnect();
  }, [recompute]);

  if (q.error && !q.data)
    return (
      <div className="grid h-full place-items-center p-4">
        {q.error instanceof NotFoundError ? <EmptyState title={tr("Tugun topilmadi")} hint={q.error.message} /> : <ErrorState message={q.error.message} onRetry={q.reload} />}
      </div>
    );
  if (!q.data)
    return (
      <div className="grid h-full place-items-center" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3 text-[14px] text-muted">
          <div className="skeleton size-24 !rounded-full" />
          {tr("Aloqalar yuklanmoqda…")}
        </div>
      </div>
    );
  const c = q.data.center;
  const level = sig3(c);
  const color = SIG3_COLOR[level];
  const cName = show(c.type, c.label, masked);
  const n = act?.items.length ?? 0;
  // convex arc like the reference: middle items sit further right
  const arc = (i: number) => (wide && n > 2 ? Math.round(64 * Math.sqrt(Math.max(0, 1 - ((i / (n - 1)) * 2 - 1) ** 2))) : 0);
  const CenterIcon = c.type === "customer" ? IconShield : c.type === "region" ? IconPin : c.type === "category" ? IconChart : IconBuilding;

  return (
    <div ref={boxRef} className={cx("relative h-full", wide ? "overflow-hidden" : "overflow-y-auto")}>
      {wide && (
        <svg className="pointer-events-none absolute inset-0 z-0 h-full w-full" aria-hidden>
          {paths.map((p) => (
            <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeOpacity={p.on ? 0.95 : 0.55} strokeWidth={p.on ? 2.4 : 1.4} strokeLinecap="round" />
          ))}
        </svg>
      )}
      <div
        className={cx(
          "relative z-10",
          wide ? "grid h-full grid-cols-[minmax(170px,220px)_minmax(190px,236px)_minmax(0,1fr)] items-center gap-x-[clamp(32px,5vw,84px)] px-6 pb-24 pt-[72px]" : "flex flex-col gap-3 px-3 pb-4 pt-[64px]",
        )}
      >
        {/* centre node */}
        <div className={cx("flex items-center gap-3", wide && "flex-col text-center")}>
          <div ref={orbRef} className={cx("relative grid shrink-0 place-items-center", wide ? "size-[136px]" : "size-[76px]")}>
            <span aria-hidden className="absolute inset-0 rounded-full border-2 border-dashed motion-safe:animate-spin" style={{ borderColor: withAlpha(color, 0.5), animationDuration: "40s" }} />
            <span
              aria-hidden
              className="absolute inset-[14%] rounded-full"
              style={{ background: `radial-gradient(circle at 35% 30%, #ffffff, ${withAlpha(color, 0.38)} 72%)`, boxShadow: `0 14px 30px -12px ${withAlpha(color, 0.75)}` }}
            />
            <CenterIcon size={wide ? 34 : 24} className="relative text-ink" />
          </div>
          <div className="min-w-0">
            <p className={cx("break-words font-display font-bold leading-snug text-ink", wide ? "text-[17px]" : "text-[16px]")}>{cName}</p>
            <p className="mt-0.5 text-[12.5px] text-muted">{[TYPE_LABEL[c.type], c.region].filter(Boolean).join(" · ")}</p>
            <div className={cx("mt-1.5 flex flex-wrap items-center gap-1.5", wide && "justify-center")}>
              <SignalBadge level={level} />
            </div>
            <p className="mt-1 text-[12px] text-muted tabular">{tr("{a} lot · {b} yuqori signalli", { a: fmtInt(c.lots), b: fmtInt(c.red_lots) })}</p>
            <button type="button" onClick={() => onSelect(c.id)} className={cx("mt-1.5 inline-flex h-9 items-center gap-1 rounded-full bg-primary-soft px-3 text-[12.5px] font-semibold text-primary hover:bg-[#dce7ff]", selected === c.id && "ring-2 ring-primary/40")}>
              {tr("Tafsilotlar")} <IconArrowRight size={14} />
            </button>
          </div>
        </div>

        {/* relation groups */}
        {groups.length === 0 ? (
          <p className="text-[13.5px] text-muted">{tr("Bu tugunning bevosita aloqasi topilmadi.")}</p>
        ) : (
          <div role="tablist" aria-label={tr("Aloqa turlari")} className={cx(wide ? "flex max-h-full flex-col gap-2.5 overflow-y-auto py-1" : "grid grid-cols-2 gap-2")}>
            {groups.map((g) => {
              const on = g.type === act?.type;
              const I = REL_ICON[g.type];
              return (
                <button
                  key={g.type}
                  ref={(el) => {
                    if (el) cardRefs.current.set(g.type, el);
                    else cardRefs.current.delete(g.type);
                  }}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActive(g.type)}
                  className={cx(
                    "flex min-h-[64px] flex-col items-start justify-center rounded-2xl border px-3.5 py-2.5 text-left transition-colors",
                    on ? "bg-white shadow-[0_12px_26px_-14px_rgba(25,45,110,0.55)]" : "border-white bg-white/65 hover:bg-white",
                  )}
                  style={on ? { borderColor: REL_COLOR[g.type], boxShadow: `0 0 0 1.5px ${REL_COLOR[g.type]}, 0 12px 26px -14px rgba(25,45,110,0.55)` } : undefined}
                >
                  <span className="flex items-center gap-2">
                    <span className="grid size-7 place-items-center rounded-lg" style={{ background: withAlpha(REL_COLOR[g.type], 0.12), color: REL_COLOR[g.type] }}>
                      <I size={16} />
                    </span>
                    <span className="font-display text-[22px] font-extrabold leading-none text-ink tabular">
                      {q.data!.approx && g.truncated ? "≥" : ""}
                      {fmtInt(g.count)}
                    </span>
                  </span>
                  <span className="mt-1 text-[12.5px] font-semibold leading-tight text-ink-2">{tr(relTitle(g.type, c.type))}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* partners of the active group */}
        {act && (
          <div className={cx("flex min-h-0 flex-col", wide && "max-h-full")}>
            <p className="mb-1.5 flex items-baseline justify-between gap-2 px-1 text-[12px] text-muted">
              <span className="font-bold uppercase tracking-wide">{tr(relTitle(act.type, c.type))}</span>
              <span className="tabular">
                {act.items.length < act.count ? tr("eng ko‘p lotli {a} / {b}", { a: fmtInt(act.items.length), b: fmtInt(act.count) }) : fmtInt(act.count)}
              </span>
            </p>
            <div ref={listRef} onScroll={recompute} role="tabpanel" className={cx("flex flex-col gap-1.5", wide && "min-h-0 overflow-y-auto pr-1")}>
              {act.items.map((it, i) => {
                const lv = sig3(it);
                const on = it.id === selected;
                return (
                  <div
                    key={it.id}
                    ref={(el) => {
                      if (el) itemRefs.current.set(it.id, el);
                      else itemRefs.current.delete(it.id);
                    }}
                    style={{ marginLeft: arc(i) }}
                    className={cx("flex max-w-[420px] items-stretch rounded-xl border bg-white/80 transition-colors", on ? "border-primary bg-white shadow-[0_8px_20px_-12px_rgba(29,92,255,0.6)]" : "border-white hover:bg-white")}
                  >
                    <button type="button" onClick={() => onSelect(it.id)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left">
                      <ShapeIcon type={it.type} color={SIG3_COLOR[lv]} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">{show(it.type, it.label, masked)}</span>
                        <span className={cx("block truncate text-[11.5px]", act.type === "registry" ? "font-semibold text-[#4c1d95]" : "text-muted")}>{relLine(act.type, it)}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1" title={`${tr(SIG3_LABEL[lv])}: ${tr(SIG3_HINT[lv])}`}>
                        <span aria-hidden className="h-1.5 w-8 rounded-full" style={{ background: SIG3_COLOR[lv] }} />
                        <span className="text-[11px] text-muted tabular">
                          {fmtInt(it.red_lots)}/{fmtInt(it.lots)}
                        </span>
                        <span className="sr-only">{tr(SIG3_LABEL[lv])}</span>
                      </span>
                    </button>
                    <button type="button" onClick={() => onRecenter(it.id)} aria-label={tr("{x} — markazga olish", { x: show(it.type, it.label, masked) })} title={tr("Markazga olish")} className="grid w-10 shrink-0 place-items-center rounded-r-xl border-l border-[#eef1f7] text-primary hover:bg-primary-soft">
                      <TreeGlyph size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
            {q.data.approx && <p className="mt-1.5 px-1 text-[11.5px] text-muted">{tr("Taxminiy: eng kuchli 160 qo‘shni bo‘yicha (to‘liq son uchun API yangilanishi kerak).")}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- default view: STIR / lot search + pairs list ---------------- */
function PairsHome({
  pairs,
  loading,
  error,
  onRetry,
  masked,
  onPair,
  onFirm,
  onWhole,
  onSets,
}: {
  pairs: RegPair[];
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  masked: boolean;
  onPair: (x: RegPair) => void;
  onFirm: (id: string) => void;
  onWhole: () => void;
  onSets: () => void;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const rows = pairs.map((x, i) => ({ x, i, a: show(x.source_type, x.source_label, masked), b: show("supplier", x.target_label, masked) }));
  const needle = q.trim().toLowerCase();
  const digits = /^\d+$/.test(q.trim());
  const shown = needle && !digits ? rows.filter((r) => `${r.a} ${r.b}`.toLowerCase().includes(needle)) : rows;
  const submit = () => {
    const v = q.trim().replace(/\s+/g, "");
    if (/^\d{9}$/.test(v)) return onFirm(`s:${v}`);
    if (/^\d{10,}$/.test(v)) return navigate(`/lot/${v}`);
    setHint(v ? null : tr("STIR (9 raqam) yoki lot raqamini kiriting."));
  };
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-5">
        <GlassCard className="p-4 sm:p-5">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-2xl border border-white bg-white/85 px-3.5 shadow-[inset_0_1px_0_#fff]">
              <IconSearch size={18} className="shrink-0 text-muted" />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setHint(null);
                }}
                placeholder={tr("STIR, lot raqami yoki firma nomi")}
                aria-label={tr("STIR, lot raqami yoki firma nomi")}
                className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
                inputMode="search"
              />
              {q && (
                <button type="button" onClick={() => setQ("")} aria-label={tr("Tozalash")} className="grid size-8 place-items-center rounded-lg text-muted hover:text-ink">
                  <IconX size={16} />
                </button>
              )}
            </label>
            <Button type="submit" className="h-12 shrink-0 px-6">
              {tr("Qidirish")}
            </Button>
          </form>
          <p className="mt-2 text-[12.5px] text-muted">{hint ?? tr("STIR — firma atrofi ochiladi; lot raqami — lot sahifasi; nom — quyidagi ro‘yxat filtrlanadi.")}</p>
        </GlassCard>

        <GlassCard className="min-w-0 p-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/80 px-4 py-3 sm:px-5">
            <h2 className="font-display text-[17px] font-bold text-ink">
              {tr("Reestr maydoni mos juftliklar")} <span className="text-muted tabular">{fmtInt(pairs.length)}</span>
            </h2>
            <p className="text-[12.5px] text-muted">{tr("G‘olib va 2-o‘rindagi firma reestrda bir xil yozuvga ega")}</p>
          </div>
          {loading ? (
            <div className="p-4">
              <SkeletonRows n={5} h={52} />
            </div>
          ) : error ? (
            <ErrorState message={error.message} onRetry={onRetry} />
          ) : shown.length === 0 ? (
            <EmptyState title={needle ? tr("Mos juftlik topilmadi") : tr("Reestr mosligi bor juftlik hali yo‘q")} hint={needle ? tr("Boshqa nom yoki STIR kiriting.") : undefined} />
          ) : (
            <>
              <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_70px_20px] gap-3 px-5 py-2 text-[11.5px] font-bold uppercase tracking-wide text-muted md:grid">
                <span>{tr("Juftlik")}</span>
                <span>{tr("Reestr")}</span>
                <span>{tr("Lotlar")}</span>
                <span />
              </div>
              <ul className="divide-y divide-white/80">
                {shown.map(({ x, i, a, b }) => (
                  <li key={`${x.source}-${x.target}-${i}`}>
                    <button
                      type="button"
                      onClick={() => onPair(x)}
                      className="grid w-full grid-cols-[minmax(0,1fr)_20px] items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-white/60 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_70px_20px] md:px-5"
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[14px] font-bold text-ink">
                        <span className="min-w-0 truncate">{a}</span>
                        <span className="text-muted">↔</span>
                        <span className="min-w-0 truncate">{b}</span>
                      </span>
                      <IconArrowRight size={16} className="row-span-3 text-primary md:order-last md:row-span-1" />
                      <span className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-full bg-[#ede9fe] px-2.5 py-0.5 text-[12px] font-semibold text-[#4c1d95]">
                        <span aria-hidden className="size-2 shrink-0 rounded-full bg-[#5b21b6]" />
                        <span className="min-w-0">{regLabel(x.fields)}</span>
                      </span>
                      <span className="text-[13px] text-ink-2 tabular">
                        {fmtInt(x.lots)} {tr("lot")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </GlassCard>
      </div>

      <aside className="flex min-w-0 flex-col gap-4">
        <GlassCard className="flex flex-col gap-3 p-5">
          <h2 className="font-display text-[16px] font-bold text-ink">{tr("Boshqa ko‘rinishlar")}</h2>
          <Button variant="secondary" className="h-11 w-full" onClick={onSets}>
            <IconCycle size={17} /> {tr("Juftliklar to‘plamlari")}
          </Button>
          <Button variant="ghost" className="h-11 w-full" onClick={onWhole}>
            <IconNetwork size={17} /> {tr("Butun tarmoq")}
          </Button>
          <p className="text-[12.5px] leading-snug text-muted">{tr("Butun tarmoq — umumiy ko‘rinish, tekshirish uchun emas. Aniq juftlikdan boshlang.")}</p>
        </GlassCard>
        <p className="flex gap-2 px-1 text-[12px] leading-snug text-muted">
          <IconShield size={16} className="mt-px shrink-0 text-primary" />
          <span>
            {tr("Xavf signali, ayblov emas.")} {CREDIT}.
          </span>
        </p>
      </aside>
    </div>
  );
}

/* ---------------- /tarmoq?pair=a,b: the pair's shared lots first, then the small graph ---------------- */
type PairLotRow = { id: string; date: string | null; title: string | null; role: string };
function PairLots({
  pairIds,
  names,
  link,
  cobidN,
  ytt,
  facts,
  fromLot,
  loadingGraph,
}: {
  pairIds: [string, string];
  names: [string, string];
  link?: NetLinkX;
  cobidN: number | null;
  ytt: boolean;
  facts: string[];
  fromLot: string | null;
  loadingGraph: boolean;
}) {
  const [a, b] = pairIds;
  const linkSrc = link ? String(link.source) : "";
  const lots = useAsync<PairLotRow[]>(async () => {
    const node = await getNetNode(a).catch(() => null);
    const partner = ((node?.partners ?? []) as unknown as PartnerX[]).find((x) => x.id === b && x.edge_type === "registry");
    const regIds = partner?.lot_ids ?? [];
    const ids = Array.from(new Set([...(fromLot ? [fromLot] : []), ...regIds])).slice(0, 12);
    const winnerIsA = !linkSrc || linkSrc === a;
    return Promise.all(
      ids.map(async (id) => {
        const lot = await getLot("inspector", id).catch(() => null);
        const reg = regIds.includes(id);
        return {
          id,
          date: lot?.protocol_date ?? null,
          title: lot?.title ?? null,
          role: reg ? (winnerIsA ? "A g‘olib, B 2-o‘rinda" : "B g‘olib, A 2-o‘rinda") : "Ikkalasi shu lotda qatnashgan",
        };
      }),
    );
  }, [a, b, fromLot, linkSrc]);
  const state: "mos" | "topilmadi" | "yetishmaydi" = link ? "mos" : ytt ? "yetishmaydi" : "topilmadi";
  const n = cobidN ?? lots.data?.length ?? 0;
  return (
    <div className="flex flex-col gap-3">
      {fromLot && (
        <Link to={`/lot/${encodeURIComponent(fromLot)}`} className="inline-flex w-fit items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline">
          <IconArrowLeft size={16} /> {tr("Lotga qaytish")}
        </Link>
      )}
      <GlassCard className="min-w-0 p-4 sm:p-5" data-testid="pair-banner">
        <p className="text-[12.5px] font-bold uppercase tracking-wide text-muted">{tr("Bu ikki firmaning boshqa lotlari")}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
          {pairIds.map((id, i) => (
            <span key={id} className="inline-flex min-w-0 items-center gap-1.5">
              <b className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-[12.5px] text-primary">{i === 0 ? "A" : "B"}</b>
              <span className="min-w-0 truncate font-bold text-ink">{names[i] || (loadingGraph ? "…" : `Firma ${i === 0 ? "A" : "B"}`)}</span>
            </span>
          ))}
        </p>
        <div className={cx("mt-3 rounded-xl border px-3 py-2.5 text-[13.5px]", state === "mos" ? "border-[#ddd6fe] bg-[#f5f3ff]" : "border-white bg-white/70")}>
          <p className={cx("font-bold", state === "mos" ? "text-[#4c1d95]" : "text-ink")}>
            {tr("Reestr")}: {tr(REG_STATE_LABEL[state])}
          </p>
          {link ? (
            <>
              <p className="mt-0.5 text-ink-2">
                {regLabel(link.fields)}
                {facts.length > 0 && <>: {facts.join("; ")}</>}
              </p>
              <p className="mt-0.5 text-[12.5px] text-muted">
                {tr("Manba")}: {regSourceLine(link)}
              </p>
              {addressOnly(link.fields) && <p className="mt-0.5 text-[12.5px] italic text-muted">{tr(ADDRESS_ONLY_NOTE)}</p>}
            </>
          ) : (
            <p className="mt-0.5 text-ink-2">
              {n > 0 ? tr("Bu firmalar {n} lotda birga qatnashgan.", { n: fmtInt(n) }) : tr("Bu firmalarning umumiy loti shu ma’lumotda topilmadi.")} {tr("Reestr holati")}: {tr(REG_STATE_LABEL[state]).toLowerCase()}. {tr("Lotlar quyida keltirilgan.")}
            </p>
          )}
        </div>

        <h3 className="mt-4 text-[14.5px] font-bold text-ink">
          {tr("Umumiy lotlar")} {lots.data && <span className="text-muted tabular">({fmtInt(lots.data.length)})</span>}
        </h3>
        {lots.loading && !lots.data ? (
          <SkeletonRows n={2} h={40} />
        ) : lots.error && !lots.data ? (
          <ErrorState message={lots.error.message} onRetry={lots.reload} />
        ) : !lots.data?.length ? (
          <p className="py-3 text-[13.5px] text-muted">{tr("Umumiy lot ro‘yxati bu juftlik uchun mavjud emas.")}</p>
        ) : (
          <div className="mt-1 max-h-[360px] overflow-auto overscroll-x-contain">
            <table className="w-full min-w-[480px] text-left text-[13.5px]">
              <thead className="sticky top-0 z-10 bg-[#eef2fa]/95 text-[11.5px] uppercase tracking-wide text-muted backdrop-blur">
                <tr>
                  <th className="py-2 pr-2 font-bold">{tr("Sana")}</th>
                  <th className="px-2 py-2 font-bold">{tr("Lot")}</th>
                  <th className="px-2 py-2 font-bold">{tr("A va B ning roli")}</th>
                  <th className="py-2 pl-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/80">
                {lots.data.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap py-2 pr-2 tabular text-ink-2">{fmtDateDots(r.date)}</td>
                    <td className="max-w-[240px] px-2 py-2">
                      <span className="line-clamp-2 text-ink">{maskText(clean(r.title)) || `Lot ${r.id}`}</span>
                    </td>
                    <td className="px-2 py-2 text-ink-2">{tr(r.role)}</td>
                    <td className="whitespace-nowrap py-2 pl-2 text-right">
                      <Link to={`/lot/${encodeURIComponent(r.id)}`} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 font-semibold text-primary hover:bg-white hover:underline">
                        {tr("Lotni ochish")} <IconArrowRight size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-muted">{tr("Quyidagi sxema — shu ikki firma va ularning eng yaqin aloqalari. Tekshirishga arziydi, ayblov emas.")}</p>
      </GlassCard>
    </div>
  );
}


/* ---------------- page ---------------- */
export default function TarmoqPage() {
  const { apiRole: role } = useRole();
  if (role !== "inspector")
    return (
      <GlassCard className="mx-auto mt-2 max-w-xl">
        <EmptyState title={tr("Bu bo‘lim faqat Qo‘mita inspektori uchun")} hint={tr("Komissiya a’zosi faqat o‘z lotidagi ochiq faktlarni ko‘radi.")} action={<ButtonLink to="/navbat">{tr("Lotlarimga o‘tish")}</ButtonLink>} />
      </GlassCard>
    );
  return <TarmoqInspector />;
}

const EMPTY_GRAPH: NetGraphX = { nodes: [], links: [], metrics: { nodes: 0, edges: 0, clusters: 0, density: 0 }, available: true };

function TarmoqInspector() {
  const masked = useMask();
  const wide = useWide();
  const reduced = useReducedMotion();
  const [sp, setSp] = useSearchParams();
  const types = useMemo(() => {
    const raw = sp.get("turlar");
    return (raw ?? TYPES.join(",")).split(",").filter((t): t is NetNodeType => (TYPES as string[]).includes(t));
  }, [sp]);
  const risk = (["all", "qizil", "yashil"].includes(sp.get("signal") ?? "") ? sp.get("signal") : "all") as "all" | NetLevel;
  const minWeight = Math.min(10, Math.max(1, Number(sp.get("vazn") ?? 1) || 1));
  // default colouring = red / amber / green signal; "rang=jamoa" switches to descriptive communities
  const mode: ColorMode = sp.get("rang") === "jamoa" ? "cluster" : "risk";
  const egoId = sp.get("ego");
  const depth: 1 | 2 = sp.get("daraja") === "2" ? 2 : 1;
  const view: "graf" | "halqalar" = sp.get("view") === "halqalar" ? "halqalar" : "graf";
  const ringId = sp.get("halqa");
  const rawKor = sp.get("kor");
  // presentation: graf (force graph, default) | daraxt (drill-down) | royxat (STIR / lot search + registry pairs list)
  const rejim: Rejim = sp.get("rejim") === "daraxt" ? "daraxt" : sp.get("rejim") === "royxat" || rawKor === "royxat" ? "royxat" : "graf";
  // data: reestr (all registry matches + neighbours, default) | firma (one firm + neighbours) | butun (overview)
  const kor: "firma" | "reestr" | "butun" = rawKor === "butun" ? "butun" : rawKor === "firma" || sp.get("firma") || sp.get("pair") ? "firma" : "reestr";
  const whole = kor === "butun";
  const listMode = rejim === "royxat";
  const treeMode = rejim === "daraxt";
  const focusMode = kor === "firma" && !egoId;
  const yearRaw = Number(sp.get("yil"));
  const year = whole && yearRaw >= 2000 && yearRaw <= 2100 ? yearRaw : null;
  const fromLot = sp.get("from");
  const showCustomers = sp.get("buyurtma") === "1";
  // ?pair=<a>,<b> (from the lot page): the two firms in the centre, other edges grey "kontekst"
  const pairRaw = (sp.get("pair") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const pairIds: [string, string] | null = focusMode && pairRaw.length === 2 && pairRaw[0] !== pairRaw[1] ? [pairRaw[0], pairRaw[1]] : null;
  const pairsQ = useAsync(() => getRegPairs(), []);
  const pairs = pairsQ.data?.pairs ?? [];
  const focusId = focusMode ? pairIds?.[0] ?? sp.get("firma") ?? pairs[0]?.source ?? null : null;
  const pairKey = pairIds ? pairIds.join(",") : "";
  const [pickedLink, setPickedLink] = useState<{ source: string; target: string; link: NetLinkX } | null>(null);
  const groupsCount = useAsync(() => getGroups(), []).data?.length;
  const ov = useAsync(() => getOverview().catch(() => null), []).data ?? null;
  // highlighted ring: its firms' network ids (only on the graph view)
  const ring = useAsync(() => (ringId && view === "graf" ? getGroup(ringId) : Promise.resolve(null)), [ringId, view]);
  const ringIds = useMemo(() => (ring.data ? new Set(ring.data.firms.map((f) => f.net_id).filter((x): x is string => !!x)) : null), [ring.data]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [sigOn, setSigOn] = useState<Set<Sig3>>(() => new Set());
  const controls = useRef<NetControls | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;

  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v === null ? n.delete(k) : n.set(k, v));
    setSp(n, { replace: true });
  };
  const toggleType = (t: NetNodeType) => {
    const next = types.includes(t) ? types.filter((x) => x !== t) : TYPES.filter((x) => x === t || types.includes(x));
    set({ turlar: next.length === TYPES.length ? null : next.join(",") });
  };
  const filterCount = [kor !== "reestr", showCustomers && !whole, whole && types.length !== TYPES.length, whole && risk !== "all", whole && minWeight > 1].filter(Boolean).length;
  const filtersDirty = filterCount > 0 || !!pairIds || !!sp.get("firma") || !!year;

  const typesKey = types.join(",");
  const { data, loading, error, reload } = useAsync<NetGraphX>(
    (): Promise<NetGraphX> =>
      egoId
        ? (getNetEgo(egoId, depth) as unknown as Promise<NetGraphX>)
        : listMode
          ? Promise.resolve(EMPTY_GRAPH)
          : pairIds
            ? getPair(pairIds[0], pairIds[1])
            : focusMode
              ? focusId
                ? getFocus(focusId)
                : pairsQ.error
                  ? Promise.reject(pairsQ.error)
                  : new Promise<NetGraphX>(() => {})
              : !whole
                ? getNetRegistry()
                : types.length === 0
                  ? Promise.resolve(EMPTY_GRAPH)
                  : year
                    ? getWholeYear(types, risk, minWeight, year)
                    : (getNetwork({ types, risk, min_weight: minWeight }) as unknown as Promise<NetGraphX>),
    [egoId, depth, kor, listMode, focusId, pairKey, pairsQ.error, typesKey, risk, minWeight, year],
  );
  useEffect(() => setPickedLink(null), [data]);
  const yearIgnored = !!year && !!data && (data as WholeGraph).filters?.year !== year;

  // Demo niqobi: rename supplier labels before they reach the canvas. Contracts (and customers only reachable through
  // them) stay hidden until "Buyurtmachilarni ko‘rsatish" is on; the overview keeps its own type filters.
  const graph = useMemo<NetGraphX | null>(() => {
    if (!data) return null;
    let d = data;
    if (!whole && !showCustomers) {
      const links = d.links.filter((l) => l.type !== "contract");
      const keep = new Set<string>(links.flatMap((l) => [String(l.source), String(l.target)]));
      if (d.center) keep.add(d.center);
      (pairIds ?? []).forEach((x) => keep.add(x));
      d = { ...d, links, nodes: d.nodes.filter((n) => n.type !== "customer" || keep.has(n.id)) };
    }
    if (!masked) return d;
    // the pair keeps A / B from the URL order (same letters as the lot page)
    if (pairIds) {
      const lab = (id: string) => clean(d.nodes.find((n) => n.id === id)?.label ?? "");
      registerFirms(
        [
          [lab(pairIds[0]), "Firma A"],
          [lab(pairIds[1]), "Firma B"],
        ],
        true,
      );
    }
    return { ...d, nodes: d.nodes.map((n) => ({ ...n, label: show(n.type, n.label, true) })) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, masked, whole, showCustomers, pairKey]);

  const egoNode = egoId && data ? data.nodes.find((n) => n.id === data.center || n.is_center) : undefined;
  const presentEdges = useMemo(() => new Set<string>((data?.links ?? []).map((l) => l.type)), [data]);
  const nameOf = useMemo(() => new Map((graph?.nodes ?? []).map((n) => [n.id, n.label])), [graph]);
  const regPairs = useMemo(() => (graph?.links ?? []).filter((l) => l.type === "registry"), [graph]);
  const sigCounts = useMemo(() => {
    const c: Record<Sig3, number> = { qizil: 0, sariq: 0, yashil: 0 };
    for (const n of graph?.nodes ?? []) c[sig3(n)]++;
    return c;
  }, [graph]);
  const dimExcept = useMemo(() => (!graph || sigOn.size === 0 || sigOn.size === 3 ? null : new Set(graph.nodes.filter((n) => sigOn.has(sig3(n))).map((n) => n.id))), [graph, sigOn]);
  const toggleSig = (s: Sig3) =>
    setSigOn((prev) => {
      const next = new Set(prev.size === 0 ? [] : prev);
      if (prev.size === 0) next.add(s);
      else if (next.has(s)) next.delete(s);
      else next.add(s);
      return next.size === 3 ? new Set() : next;
    });

  const markaz = sp.get("markaz");
  const treeFallback = egoId ?? focusId ?? pairIds?.[0] ?? data?.registry_firms?.[0] ?? pairs[0]?.source ?? null;
  const treeRoot = markaz ?? treeFallback;
  const panelId = treeMode ? selected : selected ?? focusId;
  const panelOpen = !listMode && !!panelId;

  // on phones the panel sits under the stage: bring it into view on selection
  useEffect(() => {
    if (selected && !wide) panelRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [selected, wide, reduced]);
  useEffect(() => {
    if (!filterOpen) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setFilterOpen(false);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [filterOpen]);

  const openEgo = (id: string) => {
    set({ ego: id, daraja: null, rejim: null, markaz: null });
    setSelected(id);
  };
  const closeEgo = () => {
    set({ ego: null, daraja: null, halqa: null });
    setSelected(null);
  };
  const setKor = (v: "firma" | "reestr" | "butun") => {
    set({ kor: v === "reestr" ? null : v, firma: null, pair: null, from: null, ego: null, daraja: null, halqa: null, yil: null, markaz: null, rejim: treeMode ? "daraxt" : null });
    setSelected(null);
  };
  const setRejim = (r: Rejim) => {
    const kor0 = rawKor === "royxat" ? null : rawKor;
    if (r === "graf") set({ rejim: null, markaz: null, kor: kor0 });
    else if (r === "daraxt") set({ rejim: "daraxt", markaz: selected ?? treeRoot, kor: kor0 });
    else {
      set({ rejim: "royxat", ego: null, daraja: null, markaz: null, kor: kor0 });
      setSelected(null);
    }
    setFilterOpen(false);
  };
  const setYear = (y: number | null) => {
    if (y === null) set({ yil: null });
    else {
      set({ kor: "butun", yil: String(y), firma: null, pair: null, from: null, ego: null, daraja: null, rejim: null, markaz: null });
      setSelected(null);
    }
  };
  const openTree = (id: string) => {
    set({ rejim: "daraxt", markaz: id });
    setSelected(id);
  };
  const pickNode = (id: string) => {
    if (treeMode) set({ markaz: id });
    setSelected(id);
  };
  const pickStir = (id: string) => {
    if (treeMode) set({ markaz: id });
    else set({ kor: "firma", firma: id, pair: null, from: null, ego: null, daraja: null, yil: null });
    setSelected(treeMode ? id : null);
  };
  const focusPair = focusId ? pairs.find((x) => x.source === focusId || x.target === focusId) : undefined;
  // pair view: the registry edge between the two firms -> concrete sentence with source and date
  const pairLink = pairIds && graph ? graph.links.find((l) => l.type === "registry" && ((l.source === pairIds[0] && l.target === pairIds[1]) || (l.source === pairIds[1] && l.target === pairIds[0]))) : undefined;
  const pairName = (id: string) => clean(nameOf.get(id) ?? id);
  const letterOf = (id: string) => (pairIds && id === pairIds[1] ? "B" : "A");
  const pairFacts = pairLink ? regFacts(pairLink, letterOf(String(pairLink.source)), letterOf(String(pairLink.target))) : [];
  const showRing = (groupId: string, center: string) => {
    set({ view: null, ego: center, daraja: null, halqa: groupId, rejim: null, markaz: null });
    setSelected(null);
  };

  const unavailable = data && data.available === false;
  const m = data?.metrics;
  const ringShown = ringIds && view === "graf" ? (data?.nodes ?? []).filter((n) => ringIds.has(n.id)).length : 0;

  /* ---- pieces placed either over the stage (wide) or under it (phones) ---- */
  const toolbar = (
    <Toolbar
      rejim={rejim}
      onRejim={setRejim}
      controls={controls}
      filterOpen={filterOpen}
      onFilter={() => setFilterOpen((v) => !v)}
      filterCount={filterCount + (egoId ? 1 : 0)}
      mode={mode}
      onMode={(v) => set({ rang: v === "cluster" ? "jamoa" : null })}
    />
  );

  const filterPanel = (
    <div role="dialog" aria-label={tr("Filtrlar")} className="pointer-events-auto flex max-h-[470px] w-[min(620px,calc(100vw-32px))] flex-col gap-3 overflow-y-auto overscroll-contain glass-strong !rounded-2xl p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[15px] font-bold text-ink">{tr("Filtrlar")}</h2>
        <button type="button" onClick={() => setFilterOpen(false)} aria-label={tr("Yopish")} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-white hover:text-ink">
          <IconX size={17} />
        </button>
      </div>
      {egoId ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" className="h-11 shrink-0" onClick={closeEgo}>
            <IconArrowLeft size={17} /> {whole ? tr("Butun tarmoq") : tr("Reestr ko‘rinishi")}
          </Button>
          <Segmented
            label={tr("Ego-tarmoq chuqurligi")}
            value={String(depth) as "1" | "2"}
            options={[
              { v: "1", label: tr("1-daraja") },
              { v: "2", label: tr("2-daraja") },
            ]}
            onChange={(v) => set({ daraja: v === "1" ? null : v })}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-[11.5px] font-bold uppercase tracking-wide text-muted">{tr("Qaysi tarmoq?")}</p>
          <div className="no-scrollbar overflow-x-auto">
            <Segmented
              label={tr("Ko‘rinish")}
              value={kor}
              options={[
                { v: "reestr", label: tr("Reestr mosliklari") },
                { v: "firma", label: tr("Firma atrofi") },
                { v: "butun", label: tr("Butun tarmoq") },
              ]}
              onChange={(v) => setKor(v)}
            />
          </div>
          <p className="text-[12.5px] leading-snug text-muted">
            {kor === "reestr"
              ? tr("Reestrda bog‘liq g‘olib va 2-o‘rindagi firmalar hamda ularning eng yaqin aloqalari.")
              : kor === "firma"
                ? tr("Bitta firma va uning eng yaqin qo‘shnilari.")
                : tr("Butun tarmoq — umumiy ko‘rinish, tekshirish uchun emas. Aniq juftlikdan boshlang.")}
          </p>
          {focusMode && pairs.length > 0 && (
            <label className="flex h-11 min-w-0 items-center gap-2 rounded-2xl border border-white bg-white/75 pl-3 pr-1 text-[13.5px] text-ink-2 shadow-[inset_0_1px_0_#fff]">
              <IconLink size={17} className="shrink-0 text-[#5b21b6]" />
              <span className="hidden sm:inline">{tr("Reestr juftligi")}:</span>
              <select
                value={focusId ?? ""}
                onChange={(e) => {
                  set({ firma: e.target.value, pair: null });
                  setSelected(null);
                }}
                className="h-9 min-w-0 flex-1 cursor-pointer truncate rounded-xl bg-transparent pr-1 font-semibold text-ink outline-none"
                aria-label={tr("Reestr juftligi")}
              >
                {focusId && !pairs.some((x) => x.source === focusId) && <option value={focusId}>{pairIds ? tr("Lotdagi juftlik") : tr("Tanlangan firma (reestr juftligi emas)")}</option>}
                {pairs.map((x) => (
                  <option key={`${x.source}-${x.target}`} value={x.source}>
                    {show(x.source_type, x.source_label, masked)} — {show("supplier", x.target_label, masked)} · {regFields(x.fields)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!whole && (
          <Pill on={showCustomers} onClick={() => set({ buyurtma: showCustomers ? null : "1" })}>
            <ShapeIcon type="customer" color={showCustomers ? "#ffffff" : NET_COLORS.muted} /> {tr("Buyurtmachilarni ko‘rsatish")}
          </Pill>
        )}
        {!egoId && whole && (
          <>
            {TYPES.map((t) => (
              <Pill key={t} on={types.includes(t)} onClick={() => toggleType(t)}>
                <ShapeIcon type={t} color={types.includes(t) ? "#ffffff" : NET_COLORS.muted} /> {TYPE_LABEL[t]}
              </Pill>
            ))}
            <Segmented label={tr("Signal darajasi")} value={risk} options={RISKS.map((r) => ({ v: r.v, label: tr(r.label) }))} onChange={(v) => set({ signal: v === "all" ? null : v })} />
            <label className="flex h-11 shrink-0 items-center gap-2 rounded-2xl border border-white bg-white/60 px-3 text-[13.5px] font-semibold text-ink-2">
              {tr("Min. vazn")}
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={minWeight}
                onChange={(e) => set({ vazn: e.target.value === "1" ? null : e.target.value })}
                className="w-24 accent-[#1d5cff]"
                aria-valuetext={`${minWeight}`}
              />
              <span className="w-5 text-right tabular text-ink">{minWeight}</span>
            </label>
          </>
        )}
      </div>
      {!egoId && filtersDirty && (
        <Button
          variant="secondary"
          className="h-11 w-fit"
          onClick={() => {
            setSp(new URLSearchParams(treeMode ? { rejim: "daraxt" } : {}), { replace: true });
            setSelected(null);
            setSigOn(new Set());
          }}
        >
          <IconRefresh size={16} /> {tr("Filtrlarni tozalash")}
        </Button>
      )}
    </div>
  );

  const titleBlock = (
    <div className="min-w-0">
      <h2 className="font-display text-[15px] font-bold leading-snug text-ink">
        {egoId ? (
          <>
            {tr("Ego-tarmoq")}: {egoNode ? clean(show(egoNode.type, egoNode.label, masked)) : egoId}
          </>
        ) : whole ? (
          year ? (
            tr("Butun tarmoq · {y} yil", { y: year })
          ) : (
            tr("Butun tarmoq: eng muhim tugunlar va ularning hamkorlari")
          )
        ) : pairIds ? (
          tr("Juftlik: ikki firma markazda")
        ) : focusMode ? (
          <>
            {tr("Firma atrofi")}
            {focusPair && (
              <span className="font-semibold text-[#5b21b6]">
                {" "}
                · {tr("reestr")}: {regFields(focusPair.fields)}
              </span>
            )}
          </>
        ) : (
          tr("Reestrda bog‘liq firmalar va qo‘shnilari")
        )}
      </h2>
      {m && !unavailable && !focusMode && (
        <p className="text-[12px] text-muted tabular">
          {fmtInt(m.nodes)} {tr("tugun")} · {fmtInt(m.edges)} {tr("bog‘lanish")} · {fmtInt(m.clusters)} {tr("jamoa (tavsifiy)")}
          {m.total_nodes ? (
            <>
              {" "}
              · {tr("jami")} {fmtInt(m.total_nodes)}
            </>
          ) : null}
        </p>
      )}
      {!whole && !egoId && <p className="mt-0.5 text-[12px] font-semibold leading-snug text-[#4c1d95]">{tr(REG_HINT)}</p>}
      {year && !yearIgnored && <p className="mt-0.5 text-[12px] leading-snug text-ink-2">{tr("Faqat sanasi bor aloqalar: shartnoma va g‘olib o‘zgarishi. Signal ranglari butun davr bo‘yicha.")}</p>}
      {yearIgnored && (
        <p className="mt-0.5 text-[12px] font-semibold leading-snug text-[#b54708]" role="status">
          {tr("Yil filtri serverda hali yoqilmagan — umumiy ko‘rinish ko‘rsatilmoqda.")}
        </p>
      )}
    </div>
  );

  const legend = graph && !treeMode && (
    <LegendCard
      counts={sigCounts}
      sigOn={sigOn}
      onToggle={toggleSig}
      onAll={() => setSigOn(new Set())}
      ov={ov}
      showContract={showCustomers || whole}
      presentEdges={presentEdges}
      ring={!!ringIds}
      compact={true}
    />
  );

  const findButton = (
    <Button variant={findOpen ? "primary" : "secondary"} className="h-12 shrink-0 rounded-full px-4" aria-expanded={findOpen} onClick={() => setFindOpen((v) => !v)} disabled={!graph || treeMode}>
      <IconChart size={17} /> <span className="hidden sm:inline">{tr("Topilmalar")}</span>
    </Button>
  );
  const search = (
    <SearchBox nodes={graph?.nodes ?? []} onPick={pickNode} onStir={pickStir} placeholder={treeMode ? tr("Firma nomi yoki STIR — markazga olish") : tr("Firma nomi, STIR yoki lot raqami")} />
  );
  const findings = findOpen && graph && !treeMode && (
    <Findings
      graph={graph}
      onSelect={(id) => {
        setSelected(id);
        setPickedLink(null);
      }}
      onClose={() => setFindOpen(false)}
    />
  );

  const linkCard = pickedLink && graph && (
    <div className="rounded-2xl border border-white bg-white/95 p-3 shadow-[0_12px_30px_-12px_rgba(25,45,110,0.5)]" role="status" aria-live="polite">
      <div className="flex items-start gap-2">
        <span aria-hidden className={cx("mt-2 h-[5px] w-6 shrink-0 rounded-full", pickedLink.link.type === "registry" ? "bg-[#5b21b6]" : pickedLink.link.type === "handoff" ? "bg-[#1d5cff]" : "bg-[#75819f]")} />
        <div className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-[#dfe5f2] bg-white px-2 py-px text-[12px] font-bold text-ink">{tr(EDGE_KIND[pickedLink.link.type].tag)}</span>
            <span className="rounded-full bg-[#eef1f7] px-2 py-px text-[12px] font-bold text-[#4b5878]">{tr(EDGE_KIND[pickedLink.link.type].strength)}</span>
          </span>
          <p className={cx("mt-1 text-[14px] font-bold leading-snug", pickedLink.link.type === "registry" ? "text-[#4c1d95]" : "text-ink")}>
            {pickedLink.link.type === "registry"
              ? `${regLabel(pickedLink.link.fields)}${regFacts(pickedLink.link, pairName(pickedLink.source), pairName(pickedLink.target)).length ? `: ${regFacts(pickedLink.link, pairName(pickedLink.source), pairName(pickedLink.target)).join("; ")}` : ""} · ${regSourceLine(pickedLink.link)}`
              : pickedLink.link.type === "handoff"
                ? `G‘olib ${pairName(pickedLink.source)} dan ${pairName(pickedLink.target)} ga o‘zgargan · ${fmtInt(pickedLink.link.count ?? Math.round(pickedLink.link.weight ?? 0))} lot`
                : edgeWhy(pickedLink.link)}
          </p>
          {pickedLink.link.type === "registry" && addressOnly(pickedLink.link.fields) && <p className="mt-0.5 text-[12.5px] italic leading-snug text-muted">{tr(ADDRESS_ONLY_NOTE)}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[pickedLink.source, pickedLink.target].map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSelected(id);
                  setPickedLink(null);
                }}
                className="inline-flex h-9 max-w-full items-center gap-1 rounded-full bg-primary-soft px-3 text-[12.5px] font-semibold text-primary hover:bg-[#dce7ff]"
              >
                <span className="truncate">{nameOf.get(id) ?? id}</span> <IconArrowRight size={14} className="shrink-0" />
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => setPickedLink(null)} aria-label={tr("Yopish")} className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-white hover:text-ink">
          <IconX size={18} />
        </button>
      </div>
    </div>
  );

  const canvas =
    error && !data ? (
      <div className="absolute inset-0 grid place-items-center">
        {error instanceof NotFoundError ? (
          <EmptyState title={tr("Tugun topilmadi")} hint={error.message} action={<Button variant="secondary" onClick={closeEgo}>{tr("Umumiy ko‘rinish")}</Button>} />
        ) : (
          <ErrorState message={error.message} onRetry={reload} />
        )}
      </div>
    ) : !graph ? (
      <div className="absolute inset-0 grid place-items-center" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3 text-[14px] text-muted">
          <div className="skeleton size-24 !rounded-full" />
          {tr("Graf yuklanmoqda…")}
        </div>
      </div>
    ) : unavailable ? (
      <div className="absolute inset-0 grid place-items-center">
        <EmptyState
          title={tr("Tarmoq ma’lumoti hali yuklanmagan")}
          hint={tr("Serverda graph_*.parquet fayllari yo‘q yoki API ulanmagan. Qolgan bo‘limlar odatdagidek ishlaydi.")}
          action={
            <Button variant="secondary" onClick={reload}>
              {tr("Qayta urinish")}
            </Button>
          }
        />
      </div>
    ) : graph.nodes.length === 0 && !egoId && !whole ? (
      <div className="absolute inset-0 grid place-items-center">
        <EmptyState
          title={tr("Reestr bog‘lanishi hali topilmadi")}
          hint={tr("Tekshirilgan lotlarda g‘olib va 2-o‘rindagi firma reestrda bog‘liq chiqmadi. Butun tarmoqni ko‘rishingiz mumkin.")}
          action={
            <Button variant="secondary" onClick={() => setKor("butun")}>
              {tr("Butun tarmoq")}
            </Button>
          }
        />
      </div>
    ) : graph.nodes.length === 0 ? (
      <div className="absolute inset-0 grid place-items-center">
        <EmptyState
          title={tr("Bu filtrlar bo‘yicha tugun topilmadi")}
          hint={tr("Kamida bitta tugun turini tanlang yoki minimal vaznni kamaytiring.")}
          action={
            <Button variant="secondary" onClick={() => setSp(new URLSearchParams({ kor: "butun" }), { replace: true })}>
              {tr("Filtrlarni tozalash")}
            </Button>
          }
        />
      </div>
    ) : (
      <div className={cx("absolute inset-0 transition-opacity", loading && "opacity-60")}>
        <NetCanvas
          data={graph}
          colorMode={mode}
          selected={pairIds ? selected : focusMode ? panelId : selected}
          rich={focusMode}
          pair={pairIds}
          onSelect={(id) => {
            setSelected(id);
            if (id) setPickedLink(null);
          }}
          onLinkSelect={setPickedLink}
          centerId={egoId ? data?.center : focusMode ? data?.center ?? focusId ?? undefined : undefined}
          labelTop={narrow ? 6 : egoId ? 12 : whole ? 15 : 22}
          highlight={ringIds}
          controls={controls}
          dimExcept={dimExcept}
          fitPad={wide ? 28 : 20}
          fitInsets={wide ? { top: 140, right: 16, bottom: 150, left: ov?.available ? 118 : 20 } : { top: 58, right: 0, bottom: 0, left: 0 }}
          ariaLabel={tr("Tarmoq grafi: {a} ta tugun, {b} ta bog‘lanish, shundan {c} tasi reestr bog‘lanishi", { a: graph.nodes.length, b: graph.links.length, c: regPairs.length })}
        />
      </div>
    );

  const tree = treeRoot ? (
    <DrillTree id={treeRoot} masked={masked} wide={wide} selected={selected} onSelect={setSelected} onRecenter={(id) => pickNode(id)} />
  ) : (
    <div className="grid h-full place-items-center p-4">
      <EmptyState title={tr("Tugunni tanlang")} hint={tr("Grafda firmani bosing yoki qidiruvdan toping — daraxt shu tugundan boshlanadi.")} />
    </div>
  );

  const panel = panelId && (
    <NodePanel
      key={panelId}
      id={panelId}
      masked={masked}
      inEgo={(!!egoId && (panelId === egoId || panelId === data?.center)) || (focusMode && panelId === focusId)}
      inTree={treeMode && panelId === treeRoot}
      onClose={() => setSelected(null)}
      onSelect={(id) => (treeMode ? pickNode(id) : setSelected(id))}
      onEgo={(id) => (focusMode && !treeMode ? (set({ firma: id }), setSelected(null)) : openEgo(id))}
      onTree={openTree}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <h1 className="flex items-center gap-3 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[34px]">
          <IconNetwork size={32} className="text-primary" /> {tr("Tarmoq")}
        </h1>
        {/* Tarmoq | Halqalar (the former Guruhlar page) */}
        <div role="tablist" aria-label={tr("Tarmoq ko‘rinishi")} className="no-scrollbar flex min-w-0 max-w-full gap-1.5 overflow-x-auto">
          {(
            [
              ["graf", tr("Tarmoq tahlili"), null],
              ["halqalar", tr("Juftliklar to‘plamlari"), groupsCount ?? null],
            ] as const
          ).map(([v, label, n]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => set(v === "halqalar" ? { view: "halqalar" } : { view: null, ...(egoId ? {} : { halqa: null }) })}
              className={cx(
                "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition-colors sm:px-5",
                view === v ? "pill-active" : "glass-pill text-ink-2 hover:bg-white/90 hover:text-ink",
              )}
            >
              {v === "halqalar" && <IconCycle size={17} />}
              {label}
              {n != null && <span className={cx("rounded-full px-2 text-[12.5px] tabular", view === v ? "bg-white/25" : "bg-white text-muted")}>{fmtInt(n)}</span>}
            </button>
          ))}
        </div>
        <p className="ml-auto hidden items-center gap-2 text-[12.5px] text-muted xl:flex">
          <IconShield size={15} className="text-primary" /> {tr("Xavf signali, ayblov emas.")} {CREDIT}
        </p>
      </header>

      {view === "halqalar" ? (
        <RingsView selected={ringId} onSelect={(id) => set({ halqa: id })} onShowInGraph={showRing} />
      ) : (
        <>
          {ringId && (
            <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 !rounded-[18px] border-l-4 !border-l-amber px-4 py-3" role="status">
              <span className="size-3.5 shrink-0 rounded-full border-[3px] border-amber bg-white" aria-hidden />
              <p className="min-w-0 flex-1 text-[14px] text-ink-2">
                <b className="text-ink">
                  {tr(SET_NAME)} {ringId}
                </b>
                {ring.data && <> · {KIND_LABEL[ring.data.kind] ?? ring.data.kind}</>}
                {ring.data && data && <> · {tr("grafda {a} / {b} firma ajratilgan", { a: ringShown, b: ring.data.firms.length })}</>}
              </p>
              <Link to={`/guruh/${encodeURIComponent(ringId)}`} className="inline-flex h-10 items-center gap-1 rounded-full bg-white/80 px-3.5 text-[13.5px] font-semibold text-primary hover:bg-white">
                {tr("Batafsil")} <IconArrowRight size={15} />
              </Link>
              <Button variant="ghost" className="h-10" onClick={() => set({ view: "halqalar" })}>
                <IconArrowLeft size={15} /> {tr("To‘plamlarga qaytish")}
              </Button>
            </div>
          )}

          {listMode ? (
            <>
              <div className="flex justify-center">{toolbar}</div>
              <PairsHome
                pairs={pairs}
                loading={pairsQ.loading && !pairsQ.data}
                error={pairsQ.error}
                onRetry={pairsQ.reload}
                masked={masked}
                onPair={(x) => {
                  set({ rejim: null, kor: null, firma: null, pair: `${x.source},${x.target}`, from: null });
                  setSelected(null);
                }}
                onFirm={(id) => {
                  set({ rejim: null, kor: "firma", firma: id, pair: null, from: null });
                  setSelected(null);
                }}
                onWhole={() => {
                  set({ rejim: null, kor: "butun", firma: null, pair: null, from: null });
                  setSelected(null);
                }}
                onSets={() => set({ view: "halqalar" })}
              />
            </>
          ) : (
            <>
              {pairIds && !treeMode && (
                <PairLots
                  key={pairKey}
                  pairIds={pairIds}
                  names={[graph ? pairName(pairIds[0]) : "", graph ? pairName(pairIds[1]) : ""]}
                  link={pairLink}
                  cobidN={data?.links.find((l) => l.type === "cobid" && [String(l.source), String(l.target)].sort().join("|") === [...pairIds].sort().join("|"))?.count ?? null}
                  ytt={(data?.nodes ?? []).filter((n) => pairIds.includes(n.id)).some((n) => n.masked || /YTT-/i.test(n.label))}
                  facts={pairFacts}
                  fromLot={fromLot}
                  loadingGraph={!graph}
                />
              )}

              {/* ---- stage ---- */}
              <GlassCard className="relative min-w-0 overflow-hidden p-0">
                <div className="relative h-[560px] sm:h-[620px] lg:h-[max(660px,calc(100dvh_-_190px))]">
                  <div className={cx("absolute inset-y-0 left-0 right-0", wide && panelOpen && "right-[412px]")}>
                    <div className="absolute inset-0" style={{ background: NET_COLORS.bg }}>
                      {treeMode ? tree : canvas}
                    </div>
                    <div className="pointer-events-none absolute inset-x-2 top-2.5 z-30 flex justify-center">{toolbar}</div>
                    {filterOpen && <div className="pointer-events-none absolute inset-x-2 top-[62px] z-40 flex justify-center">{filterPanel}</div>}
                    {wide && !treeMode && <div className="pointer-events-auto absolute left-3 top-[62px] z-10 max-w-[min(440px,48%)] glass-strong !rounded-2xl px-3.5 py-2.5">{titleBlock}</div>}
                    {wide && !treeMode && ov?.available && (
                      <div className="absolute left-3 top-[150px] z-10">
                        <TimelineRail ov={ov} year={year} onYear={setYear} vertical />
                      </div>
                    )}
                    {wide && legend && <div className="absolute bottom-3 left-3 z-20 w-[252px]">{legend}</div>}
                    {wide && (
                      <div className={cx("pointer-events-none absolute bottom-3 right-3 z-20", treeMode ? "left-3" : "left-[276px]")}>
                        <div className="pointer-events-auto mx-auto flex max-w-[660px] flex-col gap-2">
                          {findings && <div className="max-h-[46vh] overflow-y-auto rounded-2xl">{findings}</div>}
                          {graph && !treeMode && <KpiStrip graph={graph} />}
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">{search}</div>
                            {!treeMode && findButton}
                          </div>
                        </div>
                      </div>
                    )}
                    {linkCard && <div className={cx("absolute z-30", wide ? "right-3 top-[62px] w-[min(440px,60%)]" : "inset-x-2 bottom-2")}>{linkCard}</div>}
                  </div>
                  {wide && panelOpen && (
                    <aside aria-label={tr("Tugun ma’lumoti")} className="absolute bottom-3 right-3 top-3 z-30 w-[396px] overflow-y-auto overscroll-contain glass-strong !rounded-[22px]">
                      {panel}
                    </aside>
                  )}
                </div>

                {!wide && (
                  <div className="flex flex-col gap-3 border-t border-white/80 p-3">
                    {!treeMode && titleBlock}
                    {!treeMode && ov?.available && <TimelineRail ov={ov} year={year} onYear={setYear} vertical={false} />}
                    {graph && !treeMode && <KpiStrip graph={graph} />}
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">{search}</div>
                      {!treeMode && findButton}
                    </div>
                    {findings}
                    {legend}
                  </div>
                )}
              </GlassCard>

              {!wide && panelOpen && (
                <aside ref={panelRef} className="scroll-mt-4" aria-label={tr("Tugun ma’lumoti")}>
                  <GlassCard className="p-0">{panel}</GlassCard>
                </aside>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
