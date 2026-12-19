// /tarmoq — procurement network (inspector only). Tarmoq tahlili: NeoTech (Risk).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { getGroup, getGroups, getNetEgo, getNetNode, getNetwork, NotFoundError, type NetEdgeType, type NetGraph, type NetLevel, type NetNodeType, type NetProfile } from "../api";
import { useAsync } from "../lib/useAsync";
import { clean, fmtDateDots, fmtDec, fmtInt, fmtPct, fmtSom } from "../lib/format";
import { maskName, maskText, useMask } from "../lib/mask";
import { tr } from "../lib/i18n";
import { Button, ButtonLink, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { IconArrowLeft, IconArrowRight, IconInfo, IconNetwork, IconShield, IconX } from "../components/Icons";
import { RingsView } from "../components/RingsView";
import { KIND_LABEL } from "./Group";
import NetCanvas, { clusterColor, EDGE_DASH, EDGE_LABEL, edgeColor, NET_COLORS, TYPE_LABEL, type ColorMode } from "../components/NetCanvas";

export const CREDIT = "Tarmoq tahlili: NeoTech (Risk)";
const TYPES: NetNodeType[] = ["supplier", "customer", "category", "region"];
const EDGES: NetEdgeType[] = ["contract", "cobid", "handoff", "sells", "located"];
const RISKS: { v: "all" | NetLevel; label: string }[] = [
  { v: "all", label: "Hammasi" },
  { v: "qizil", label: "Tekshirishga arziydi" },
  { v: "yashil", label: "Signal past" },
];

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

function EdgeIcon({ type }: { type: NetEdgeType }) {
  const dash = EDGE_DASH[type];
  return (
    <svg width={28} height={10} viewBox="0 0 28 10" aria-hidden className="shrink-0">
      <line x1={1} y1={5} x2={type === "handoff" ? 21 : 27} y2={5} stroke={edgeColor(type, true)} strokeWidth={2} strokeDasharray={dash ? dash.join(" ") : undefined} />
      {type === "handoff" && <polygon points="20,1 27,5 20,9" fill={NET_COLORS.ink} />}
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
        "inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-2xl border px-3.5 text-[14px] font-semibold transition-colors",
        on ? "border-primary bg-primary text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.7)]" : "border-white bg-white/75 text-ink-2 hover:bg-white",
      )}
    >
      {children}
    </button>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 rounded-2xl border border-white bg-white/60 p-0.5">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cx(
            "h-10 whitespace-nowrap rounded-[14px] px-3 text-[13.5px] font-semibold transition-colors",
            value === o.v ? "bg-white text-ink shadow-[0_4px_12px_-6px_rgba(25,45,110,0.45)]" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SignalBadge({ level }: { level: NetLevel }) {
  return level === "qizil" ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-coral/30 bg-[#fdeceb] px-2.5 py-1 text-[12.5px] font-semibold text-[#a2372b]">
      <span className="size-2 rounded-full bg-coral" aria-hidden />
      {tr("Tekshirishga arziydi")}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-teal/30 bg-[#e6f6f4] px-2.5 py-1 text-[12.5px] font-semibold text-[#17675f]">
      <span className="size-2 rounded-full bg-teal" aria-hidden />
      {tr("Signal past")}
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
        <polygon points={poly} fill="rgba(31,91,240,0.22)" stroke={NET_COLORS.primary} strokeWidth={2} strokeLinejoin="round" />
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

/* ---------------- side panel ---------------- */
function NodePanel({
  id,
  masked,
  inEgo,
  onClose,
  onSelect,
  onEgo,
}: {
  id: string;
  masked: boolean;
  inEgo: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onEgo: (id: string) => void;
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
  return (
    <div className={cx("flex flex-col gap-4 p-5", loading && "opacity-70")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-muted">
            <ShapeIcon type={p.type} color={clusterColor(p.cluster)} /> {TYPE_LABEL[p.type] ?? p.type}
            <span aria-hidden>·</span> {tr("Jamoa")} {p.cluster}
          </p>
          <h2 className="mt-1 break-words font-display text-[19px] font-bold leading-snug text-ink">{name}</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            {[p.stir && !hideStir && !p.masked ? `STIR ${p.stir}` : null, p.masked ? tr("yakka tadbirkor (taxallus)") : null, p.region].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Panelni yopish")} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-white hover:text-ink">
          <IconX size={20} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SignalBadge level={p.risk_level} />
        <span className="text-[13px] text-muted">
          {tr("NeoTech bali")}: <span className="font-semibold text-ink tabular">{fmtDec(p.risk_score ?? 0, 1)}</span>
        </span>
      </div>

      {!inEgo && (
        <Button onClick={() => onEgo(p.id)} className="h-11 w-full">
          <IconNetwork size={18} /> {tr("Ego-tarmoqni ochish")}
        </Button>
      )}

      <dl className="grid grid-cols-2 gap-2 text-[13px]">
        {[
          [tr("Lotlar"), fmtInt(m.lots ?? 0)],
          [tr("Shartnomalar summasi"), m.contract_amount != null ? fmtSom(m.contract_amount) : "—"],
          [tr("Yuqori signalli lotlar"), `${fmtInt(m.red_lots ?? 0)}${m.red_share ? ` (${fmtPct(m.red_share, 1)})` : ""}`],
          [tr("Bog‘lanishlar"), fmtInt(m.degree ?? 0)],
          [tr("Markaziylik (PageRank)"), centrality(m.pagerank_pct)],
          [tr("Rad etish → zaxira"), fmtInt(m.handoffs ?? 0)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-white bg-white/70 px-3 py-2">
            <dt className="text-muted">{k}</dt>
            <dd className="mt-0.5 font-display text-[16px] font-bold text-ink tabular">{v}</dd>
          </div>
        ))}
      </dl>

      {p.radar?.length > 0 && (
        <section>
          <h3 className="text-[14.5px] font-bold text-ink">{tr("Xavf profili")}</h3>
          <p className="text-[12.5px] text-muted">{tr("Har bir o‘q 0–100%: lotlar ulushi yoki o‘xshashlik. Ayblov emas.")}</p>
          <Radar axes={p.radar} />
        </section>
      )}

      {facts.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-[14.5px] font-bold text-ink">{tr("Signallar")}</h3>
          <ul className="flex flex-col gap-1.5 text-[13.5px] leading-snug text-ink-2">
            {facts.map((t, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.partners?.length > 0 && (
        <section>
          <h3 className="mb-1 text-[14.5px] font-bold text-ink">{tr("Asosiy hamkorlar")}</h3>
          <ul className="divide-y divide-[#e6ebf5]">
            {p.partners.slice(0, 8).map((x) => (
              <li key={`${x.id}-${x.edge_type}`}>
                <button type="button" onClick={() => onSelect(x.id)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-1 py-2 text-left text-[13.5px] hover:bg-white/70">
                  <span className="flex min-w-0 items-center gap-2">
                    <ShapeIcon type={x.type} color={x.risk_level === "qizil" ? NET_COLORS.red : NET_COLORS.muted} />
                    <span className="line-clamp-2 text-ink">{show(x.type, x.label, masked)}</span>
                  </span>
                  <span className="shrink-0 text-right text-[12.5px] text-muted">
                    {EDGE_LABEL[x.edge_type]?.split(" (")[0] ?? x.edge_type}
                    {x.direction ? (x.direction === "out" ? " →" : " ←") : ""}: <span className="font-semibold text-ink tabular">{fmtInt(x.weight)}</span>
                  </span>
                </button>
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
                    <span className="block truncate font-semibold text-ink">{clean(l.title) || `Lot ${l.lot_id}`}</span>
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

      {p.nearest_clusters?.length > 0 && (
        <section>
          <h3 className="mb-1 text-[14.5px] font-bold text-ink">{tr("Qo‘shni jamoalar (tavsifiy)")}</h3>
          <ul className="flex flex-col gap-1 text-[13px] text-ink-2">
            {p.nearest_clusters.map((c) => (
              <li key={c.cluster} className="flex items-center gap-2">
                <span aria-hidden className="size-3 rounded-full" style={{ background: clusterColor(c.cluster) }} />
                {tr("Jamoa")} {c.cluster} <span className="text-muted">· {fmtInt(c.size)} {tr("tugun")} · {fmtInt(c.shared_links)} {tr("umumiy bog‘lanish")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="flex gap-2 border-t border-[#e6ebf5] pt-3 text-[12px] leading-snug text-muted">
        <IconShield size={16} className="mt-px shrink-0 text-primary" />
        <span>
          {p.disclaimer ?? tr("Bu xavf signali, ayblov emas.")} {CREDIT}.
        </span>
      </p>
    </div>
  );
}

/* ---------------- page ---------------- */
export default function TarmoqPage() {
  const { role } = useRole();
  if (role !== "inspector")
    return (
      <GlassCard className="mx-auto mt-2 max-w-xl">
        <EmptyState title={tr("Bu bo‘lim faqat Qo‘mita inspektori uchun")} hint={tr("Komissiya a’zosi faqat o‘z lotidagi ochiq faktlarni ko‘radi.")} action={<ButtonLink to="/navbat">{tr("Lotlarimga o‘tish")}</ButtonLink>} />
      </GlassCard>
    );
  return <TarmoqInspector />;
}

function TarmoqInspector() {
  const masked = useMask();
  const [sp, setSp] = useSearchParams();
  const types = useMemo(() => {
    const raw = sp.get("turlar");
    const list = (raw ?? TYPES.join(",")).split(",").filter((t): t is NetNodeType => (TYPES as string[]).includes(t));
    return list;
  }, [sp]);
  const risk = (["all", "qizil", "yashil"].includes(sp.get("signal") ?? "") ? sp.get("signal") : "all") as "all" | NetLevel;
  const minWeight = Math.min(10, Math.max(1, Number(sp.get("vazn") ?? 1) || 1));
  const mode: ColorMode = sp.get("rang") === "signal" ? "risk" : "cluster";
  const egoId = sp.get("ego");
  const depth: 1 | 2 = sp.get("daraja") === "2" ? 2 : 1;
  const view: "graf" | "halqalar" = sp.get("view") === "halqalar" ? "halqalar" : "graf";
  const ringId = sp.get("halqa");
  const groupsCount = useAsync(() => getGroups(), []).data?.length;
  // highlighted ring: its firms' network ids (only on the graph view)
  const ring = useAsync(() => (ringId && view === "graf" ? getGroup(ringId) : Promise.resolve(null)), [ringId, view]);
  const ringIds = useMemo(() => (ring.data ? new Set(ring.data.firms.map((f) => f.net_id).filter((x): x is string => !!x)) : null), [ring.data]);
  const [selected, setSelected] = useState<string | null>(null);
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
  const filtersDirty = types.length !== TYPES.length || risk !== "all" || minWeight !== 1;

  const typesKey = types.join(",");
  const { data, loading, error, reload } = useAsync<NetGraph>(
    () =>
      egoId
        ? getNetEgo(egoId, depth)
        : types.length === 0
          ? Promise.resolve({ nodes: [], links: [], metrics: { nodes: 0, edges: 0, clusters: 0, density: 0 }, available: true })
          : getNetwork({ types, risk, min_weight: minWeight }),
    [egoId, depth, typesKey, risk, minWeight],
  );

  // Demo niqobi: rename supplier labels before they reach the canvas.
  const graph = useMemo<NetGraph | null>(() => {
    if (!data) return null;
    if (!masked) return data;
    return { ...data, nodes: data.nodes.map((n) => ({ ...n, label: show(n.type, n.label, true) })) };
  }, [data, masked]);

  const egoNode = egoId && data ? data.nodes.find((n) => n.id === data.center || n.is_center) : undefined;
  const presentEdges = useMemo(() => new Set((data?.links ?? []).map((l) => l.type)), [data]);
  const presentTypes = useMemo(() => new Set((data?.nodes ?? []).map((n) => n.type)), [data]);
  const topSignals = useMemo(
    () =>
      (graph?.nodes ?? [])
        .filter((n) => n.risk_level === "qizil" && (n.type === "supplier" || n.type === "customer"))
        .sort((a, b) => (b.red_lots ?? 0) - (a.red_lots ?? 0) || b.risk_score - a.risk_score)
        .slice(0, 6),
    [graph],
  );

  // on phones the panel sits under the graph: bring it into view on selection
  useEffect(() => {
    if (selected && window.innerWidth < 1024) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selected]);

  const openEgo = (id: string) => {
    set({ ego: id, daraja: null });
    setSelected(id);
  };
  const closeEgo = () => {
    set({ ego: null, daraja: null, halqa: null });
    setSelected(null);
  };
  const showRing = (groupId: string, center: string) => {
    set({ view: null, ego: center, daraja: null, halqa: groupId });
    setSelected(null);
  };

  const unavailable = data && data.available === false;
  const m = data?.metrics;
  const ringShown = ringIds && view === "graf" ? (data?.nodes ?? []).filter((n) => ringIds.has(n.id)).length : 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-start gap-4">
        <span className="hidden size-14 shrink-0 place-items-center rounded-2xl bg-white/90 text-primary shadow-[0_8px_20px_-10px_rgba(25,45,110,0.4)] sm:grid">
          <IconNetwork size={28} />
        </span>
        <div className="min-w-[min(100%,18rem)] flex-1">
          <h1 className="font-display text-[26px] font-extrabold tracking-[-0.02em] text-ink sm:text-[32px]">{tr("Tarmoq tahlili")}</h1>
          <p className="text-[15px] text-ink-2">
            {tr("Kim kim bilan shartnoma tuzadi, birga qatnashadi va lotni uzatadi. Rang — jamoalar (tavsifiy), qizil halqa — tekshirishga arziydi.")}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 self-center rounded-full border border-white bg-white/80 px-3 py-1.5 text-[12.5px] font-semibold text-ink-2 shadow-[0_4px_14px_-8px_rgba(25,45,110,0.35)]">
          <IconNetwork size={15} className="text-primary" />
          {CREDIT}
        </span>
      </header>

      {/* Graf | Halqalar (the former Guruhlar page) */}
      <div role="tablist" aria-label={tr("Tarmoq ko‘rinishi")} className="flex w-full gap-1 rounded-2xl border border-white bg-white/60 p-1 sm:w-fit">
        {(
          [
            ["graf", tr("Graf"), null],
            ["halqalar", tr("Halqalar"), groupsCount ?? null],
          ] as const
        ).map(([v, label, n]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => set(v === "halqalar" ? { view: "halqalar" } : { view: null, ...(egoId ? {} : { halqa: null }) })}
            className={cx(
              "inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[14px] px-5 text-[15px] font-semibold transition-colors sm:flex-none",
              view === v ? "bg-gradient-to-b from-[#2a66ff] to-[#1846d1] text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.75)]" : "text-ink-2 hover:bg-white/70 hover:text-ink",
            )}
          >
            {label}
            {n != null && <span className={cx("rounded-full px-2 text-[12.5px] tabular", view === v ? "bg-white/25" : "bg-white text-muted")}>{fmtInt(n)}</span>}
          </button>
        ))}
      </div>

      {view === "halqalar" ? (
        <RingsView selected={ringId} onSelect={(id) => set({ halqa: id })} onShowInGraph={showRing} />
      ) : (
      <>
      {ringId && (
        <div className="glass flex flex-wrap items-center gap-x-3 gap-y-2 !rounded-[18px] border-l-4 !border-l-amber px-4 py-3" role="status">
          <span className="size-3.5 shrink-0 rounded-full border-[3px] border-amber bg-white" aria-hidden />
          <p className="min-w-0 flex-1 text-[14px] text-ink-2">
            <b className="text-ink">Guruh {ringId}</b>
            {ring.data && <> · {KIND_LABEL[ring.data.kind] ?? ring.data.kind}</>}
            {ring.data && data && <> · {tr("grafda {a} / {b} firma ajratilgan", { a: ringShown, b: ring.data.firms.length })}</>}
          </p>
          <Link to={`/guruh/${encodeURIComponent(ringId)}`} className="inline-flex h-10 items-center gap-1 rounded-full bg-white/80 px-3.5 text-[13.5px] font-semibold text-primary hover:bg-white">
            {tr("Batafsil")} <IconArrowRight size={15} />
          </Link>
          <Button variant="ghost" className="h-10" onClick={() => set({ view: "halqalar" })}>
            <IconArrowLeft size={15} /> {tr("Halqalarga qaytish")}
          </Button>
        </div>
      )}

      {/* filters */}
      <GlassCard className="no-scrollbar flex items-center gap-2 overflow-x-auto p-3 sm:flex-wrap sm:p-4">
        {egoId ? (
          <>
            <Button variant="secondary" className="h-11 shrink-0" onClick={closeEgo}>
              <IconArrowLeft size={17} /> {tr("Umumiy ko‘rinish")}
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
          </>
        ) : (
          <>
            {TYPES.map((t) => (
              <Pill key={t} on={types.includes(t)} onClick={() => toggleType(t)}>
                <ShapeIcon type={t} color={types.includes(t) ? "#ffffff" : NET_COLORS.muted} /> {TYPE_LABEL[t]}
              </Pill>
            ))}
            <span className="mx-1 hidden h-8 w-px bg-[#d9e2f3] sm:block" aria-hidden />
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
                className="w-24 accent-[#1f5bf0]"
                aria-valuetext={`${minWeight}`}
              />
              <span className="w-5 text-right tabular text-ink">{minWeight}</span>
            </label>
          </>
        )}
        <Segmented
          label={tr("Rang")}
          value={mode}
          options={[
            { v: "cluster", label: tr("Jamoalar") },
            { v: "risk", label: tr("Signal") },
          ]}
          onChange={(v) => set({ rang: v === "risk" ? "signal" : null })}
        />
        {!egoId && filtersDirty && (
          <Button variant="ghost" className="h-11 shrink-0" onClick={() => setSp(new URLSearchParams(mode === "risk" ? { rang: "signal" } : {}), { replace: true })}>
            {tr("Filtrlarni tozalash")}
          </Button>
        )}
      </GlassCard>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* graph */}
        <GlassCard className="flex min-w-0 flex-col self-start overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-white/80 px-4 py-3 sm:px-5">
            <h2 className="min-w-0 truncate font-display text-[16px] font-bold text-ink">
              {egoId ? (
                <>
                  {tr("Ego-tarmoq")}: {egoNode ? clean(show(egoNode.type, egoNode.label, masked)) : egoId}
                </>
              ) : (
                tr("Eng muhim tugunlar va ularning hamkorlari")
              )}
            </h2>
            {m && !unavailable && (
              <p className="text-[12.5px] text-muted tabular">
                {fmtInt(m.nodes)} {tr("tugun")} · {fmtInt(m.edges)} {tr("bog‘lanish")} · {fmtInt(m.clusters)} {tr("jamoa (tavsifiy)")}
                {m.total_nodes ? (
                  <>
                    {" "}
                    · {tr("jami")} {fmtInt(m.total_nodes)}
                  </>
                ) : null}
              </p>
            )}
          </div>

          <div className="relative h-[440px] sm:h-[520px] lg:h-[600px]">
            {error && !data ? (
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
            ) : graph.nodes.length === 0 ? (
              <div className="absolute inset-0 grid place-items-center">
                <EmptyState
                  title={tr("Bu filtrlar bo‘yicha tugun topilmadi")}
                  hint={tr("Kamida bitta tugun turini tanlang yoki minimal vaznni kamaytiring.")}
                  action={
                    <Button variant="secondary" onClick={() => setSp(new URLSearchParams(), { replace: true })}>
                      {tr("Filtrlarni tozalash")}
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className={cx("absolute inset-0 transition-opacity", loading && "opacity-60")}>
                <NetCanvas data={graph} colorMode={mode} selected={selected} onSelect={setSelected} centerId={egoId ? data?.center : undefined} labelTop={narrow ? 5 : egoId ? 12 : 15} highlight={ringIds} />
              </div>
            )}
          </div>

          {/* legend */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/80 px-4 py-3 text-[12.5px] text-ink-2 sm:px-5" aria-label={tr("Shartli belgilar")}>
            {TYPES.filter((t) => presentTypes.has(t) || types.includes(t)).map((t) => (
              <span key={t} className="inline-flex items-center gap-1.5">
                <ShapeIcon type={t} /> {TYPE_LABEL[t]}
              </span>
            ))}
            <span className="hidden h-4 w-px bg-[#d9e2f3] sm:block" aria-hidden />
            {EDGES.filter((e) => presentEdges.has(e)).map((e) => (
              <span key={e} className="inline-flex items-center gap-1.5">
                <EdgeIcon type={e} /> {EDGE_LABEL[e]}
              </span>
            ))}
            <span className="hidden h-4 w-px bg-[#d9e2f3] sm:block" aria-hidden />
            {mode === "cluster" ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="flex" aria-hidden>
                    {NET_COLORS.clusters.slice(0, 4).map((c) => (
                      <span key={c} className="-mr-1 size-3 rounded-full border border-white" style={{ background: c }} />
                    ))}
                  </span>
                  <span className="ml-1">{tr("rang — jamoa (tavsifiy)")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-3.5 rounded-full border-[3px] border-coral bg-white" /> {tr("tekshirishga arziydi")}
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-3 rounded-full bg-coral" /> {tr("tekshirishga arziydi")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-3 rounded-full bg-teal" /> {tr("signal past")}
                </span>
              </>
            )}
            {ringIds && (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-3.5 rounded-full border-[3px] border-amber bg-white" /> {tr("tanlangan halqa")}
              </span>
            )}
            <span className="text-muted">{tr("Kattalik — lotlar soni")}</span>
          </div>
        </GlassCard>

        {/* side panel */}
        <aside ref={panelRef} className="scroll-mt-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto" aria-label={tr("Tugun ma’lumoti")}>
          <GlassCard className="p-0">
            {selected ? (
              <NodePanel key={selected} id={selected} masked={masked} inEgo={!!egoId && (selected === egoId || selected === data?.center)} onClose={() => setSelected(null)} onSelect={setSelected} onEgo={openEgo} />
            ) : (
              <div className="flex flex-col gap-4 p-5">
                <div className="flex gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <IconInfo size={20} />
                  </span>
                  <div>
                    <h2 className="font-display text-[16px] font-bold text-ink">{tr("Tugunni tanlang")}</h2>
                    <p className="text-[13.5px] leading-snug text-muted">
                      {tr("Grafdagi tugunni bosing: metrikalar, xavf profili va asosiy hamkorlar shu yerda chiqadi. Ego-tarmoq tugmasi uning atrofini ochadi.")}
                    </p>
                  </div>
                </div>
                {!graph ? (
                  <SkeletonRows n={4} h={40} />
                ) : topSignals.length > 0 ? (
                  <section>
                    <h3 className="mb-1 text-[14px] font-bold text-ink">{tr("Ko‘rinishdagi tekshirishga arziydigan tugunlar")}</h3>
                    <ul className="flex flex-col">
                      {topSignals.map((n) => (
                        <li key={n.id}>
                          <button type="button" onClick={() => setSelected(n.id)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-1 py-1.5 text-left text-[13.5px] hover:bg-white/70">
                            <span className="flex min-w-0 items-center gap-2">
                              <ShapeIcon type={n.type} color={NET_COLORS.red} />
                              <span className="line-clamp-2 text-ink">{n.label}</span>
                            </span>
                            <span className="shrink-0 text-[12.5px] text-muted tabular">
                              {fmtInt(n.red_lots ?? 0)} / {fmtInt(n.lots ?? 0)} {tr("lot")}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                <p className="flex gap-2 border-t border-[#e6ebf5] pt-3 text-[12px] leading-snug text-muted">
                  <IconShield size={16} className="mt-px shrink-0 text-primary" />
                  <span>
                    {data?.disclaimer ?? tr("Bu xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi.")} {CREDIT}.
                  </span>
                </p>
              </div>
            )}
          </GlassCard>
        </aside>
      </div>
      </>
      )}
    </div>
  );
}
