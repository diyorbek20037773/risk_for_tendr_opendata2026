// /tarmoq — procurement network (inspector only). Tarmoq tahlili: NeoTech (Risk).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { getGroup, getGroups, getLot, getNetEgo, getNetNode, getNetwork, NotFoundError, type NetLevel, type NetNodeType, type NetPartner, type NetProfile } from "../api";
import { useAsync } from "../lib/useAsync";
import { clean, fmtDateDots, fmtDec, fmtInt, fmtPct, fmtSom } from "../lib/format";
import { maskName, maskText, registerFirms, useMask } from "../lib/mask";
import { tr } from "../lib/i18n";
import { Button, ButtonLink, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { IconArrowLeft, IconArrowRight, IconBuilding, IconChart, IconCycle, IconInfo, IconLink, IconNetwork, IconRefresh, IconSearch, IconShield, IconUsers, IconX } from "../components/Icons";
import { RingsView } from "../components/RingsView";
import { KIND_LABEL, REG_STATE_LABEL, SET_NAME } from "./Group";
import NetCanvas, { addressOnly, ADDRESS_ONLY_NOTE, EDGE_DASH, EDGE_KIND, EDGE_LABEL, edgeColor, edgeWhy, NET_COLORS, netGet, regFacts, regFields, regLabel, regSourceLine, TYPE_LABEL, type ColorMode, type NetEdgeKind, type NetGraphX, type NetLinkX } from "../components/NetCanvas";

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
  const ladder = (p as NetProfile & { ladder?: Ladder }).ladder;
  const partners = (p.partners ?? []) as unknown as PartnerX[];
  const regItem = ladder?.items.find((it) => it.key === "registry");
  // registry: three explicit states
  const regStateKey: "mos" | "topilmadi" | "yetishmaydi" = regItem ? "mos" : p.type === "supplier" && !p.masked && p.stir ? "topilmadi" : "yetishmaydi";
  const checks = [
    regItem ? "Reestr yozuvini bugungi sana bilan qayta oching: rahbar va ta’sischi hali ham mosmi?" : "Reestrda rahbar, ta’sischi, manzil va telefon yozuvlarini solishtiring.",
    "Umumiy lotlarning bayonnomalarida takliflar va rad etish sabablarini o‘qing.",
    "Bir buyurtmachi takror chiqsa, shartnomalar tarixini “Buyurtmachilarni ko‘rsatish” bilan ko‘ring.",
    "Bu kuzatuv — signal, ayblov emas: yakuniy xulosani inson chiqaradi.",
  ];
  return (
    <div className={cx("flex flex-col gap-4 p-5", loading && "opacity-70")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-full border border-white bg-[radial-gradient(circle_at_35%_30%,#fff,#dfe8ff)] text-primary shadow-[0_8px_20px_-10px_rgba(31,91,240,0.55)]">
            {p.type === "customer" ? <IconShield size={24} /> : <IconBuilding size={24} />}
          </span>
          <div className="min-w-0">
            <h2 className="break-words font-display text-[20px] font-bold leading-snug text-ink">{name}</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {[
                TYPE_LABEL[p.type] ?? p.type,
                p.region,
                p.masked ? tr("yakka tadbirkor (taxallus)") : p.stir ? `STIR: ${hideStir ? maskStir(p.stir) : p.stir}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Panelni yopish")} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-white hover:text-ink">
          <IconX size={20} />
        </button>
      </div>

      {/* what the sources say + what is left to check (no strong / weak grading) */}
      <section aria-labelledby="src-h">
        <h3 id="src-h" className="rounded-xl bg-[#e9effc] px-3 py-2 text-[16px] font-bold text-ink">
          {tr("Manbada nima bor?")}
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
        <h3 id="check-h" className="rounded-xl bg-[#f1f3f9] px-3 py-2 text-[16px] font-bold text-ink">
          {tr("Yana nimani tekshirish kerak?")}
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

      {!inEgo && (
        <Button onClick={() => onEgo(p.id)} variant="secondary" className="h-11 w-full">
          <IconNetwork size={18} /> {tr("Atrofini ochish")}
        </Button>
      )}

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
                    <ShapeIcon type={x.type} color={x.risk_level === "qizil" ? NET_COLORS.red : NET_COLORS.muted} />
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


          {ladder && ladder.items.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-[13px] leading-snug text-ink-2" lang="uz">
              {ladder.items.map((it) => (
                <li key={it.key} className="flex gap-2">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                  <span>{it.text}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <SignalBadge level={p.risk_level} />
            <span className="text-[13px] text-muted">
              {tr("NeoTech bali")}: <span className="font-semibold text-ink tabular">{fmtDec(p.risk_score ?? 0, 1)}</span>
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-2 text-[13px]">
            {[
              [tr("Lotlar"), fmtInt(m.lots ?? 0)],
              [tr("Shartnomalar summasi"), m.contract_amount != null ? fmtSom(m.contract_amount) : "—"],
              [tr("Yuqori signalli lotlar"), `${fmtInt(m.red_lots ?? 0)}${m.red_share ? ` (${fmtPct(m.red_share, 1)})` : ""}`],
              [tr("Bog‘lanishlar"), fmtInt(m.degree ?? 0)],
              [tr("Markaziylik"), centrality(m.pagerank_pct)],
              [tr("Rad etish → 2-o‘rin"), fmtInt(m.handoffs ?? 0)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-white bg-white/70 px-3 py-2">
                <dt className="text-muted">{k}</dt>
                <dd className="mt-0.5 font-display text-[16px] font-bold text-ink tabular">{v}</dd>
              </div>
            ))}
          </dl>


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
        </div>
      </details>

      <p className="flex items-center gap-2 border-t border-[#e6ebf5] pt-3 text-[13.5px] text-ink-2">
        <IconNetwork size={17} className="shrink-0 text-muted" />
        <span>
          {CREDIT} · <span className="text-muted">{tr("xavf signali, ayblov emas")}</span>
        </span>
      </p>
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
  // graph mode: firma (default: one registry-linked firm + neighbours) | reestr (all registry links) | butun (overview)
  // royxat (default from the menu): STIR / lot search + pairs list; firma: one firm + neighbours; reestr; butun (overview)
  const kor: "royxat" | "firma" | "reestr" | "butun" =
    sp.get("kor") === "butun" ? "butun" : sp.get("kor") === "reestr" ? "reestr" : sp.get("kor") === "firma" || sp.get("firma") || sp.get("pair") ? "firma" : "royxat";
  const whole = kor === "butun";
  const listMode = kor === "royxat" && !egoId;
  const focusMode = kor === "firma" && !egoId;
  const fromLot = sp.get("from");
  const showCustomers = sp.get("buyurtma") === "1";
  // ?pair=<a>,<b> (from the lot page): the two firms in the centre, other edges grey "kontekst"
  const pairRaw = (sp.get("pair") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const pairIds: [string, string] | null = focusMode && pairRaw.length === 2 && pairRaw[0] !== pairRaw[1] ? [pairRaw[0], pairRaw[1]] : null;
  const pairsQ = useAsync(() => (kor === "firma" || kor === "royxat" ? getRegPairs() : Promise.resolve(null)), [kor]);
  const pairs = pairsQ.data?.pairs ?? [];
  const focusId = focusMode ? pairIds?.[0] ?? sp.get("firma") ?? pairs[0]?.source ?? null : null;
  const pairKey = pairIds ? pairIds.join(",") : "";
  const [pickedLink, setPickedLink] = useState<{ source: string; target: string; link: NetLinkX } | null>(null);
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
  const filtersDirty = (whole && (types.length !== TYPES.length || risk !== "all" || minWeight !== 1)) || kor !== "royxat" || !!sp.get("firma") || !!pairIds;

  const typesKey = types.join(",");
  const { data, loading, error, reload } = useAsync<NetGraphX>(
    (): Promise<NetGraphX> =>
      egoId
        ? getNetEgo(egoId, depth)
        : listMode
          ? Promise.resolve({ nodes: [], links: [], metrics: { nodes: 0, edges: 0, clusters: 0, density: 0 }, available: true })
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
            ? Promise.resolve({ nodes: [], links: [], metrics: { nodes: 0, edges: 0, clusters: 0, density: 0 }, available: true })
            : getNetwork({ types, risk, min_weight: minWeight }),
    [egoId, depth, kor, focusId, pairKey, pairsQ.error, typesKey, risk, minWeight],
  );
  useEffect(() => setPickedLink(null), [data]);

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
  const presentEdges = useMemo(() => new Set((data?.links ?? []).map((l) => l.type)), [data]);
  const nameOf = useMemo(() => new Map((graph?.nodes ?? []).map((n) => [n.id, n.label])), [graph]);
  const regPairs = useMemo(() => (graph?.links ?? []).filter((l) => l.type === "registry"), [graph]);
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
  const setKor = (v: "royxat" | "firma" | "reestr" | "butun") => {
    set({ kor: v === "royxat" ? null : v, firma: null, pair: null, from: null, ego: null, daraja: null, halqa: null });
    setSelected(null);
  };
  const setWhole = (v: boolean) => setKor(v ? "butun" : "royxat");
  const panelId = selected ?? focusId;
  const focusPair = focusId ? pairs.find((x) => x.source === focusId || x.target === focusId) : undefined;
  // pair view: the registry edge between the two firms -> concrete sentence with source and date
  const pairLink = pairIds && graph ? graph.links.find((l) => l.type === "registry" && ((l.source === pairIds[0] && l.target === pairIds[1]) || (l.source === pairIds[1] && l.target === pairIds[0]))) : undefined;
  const pairName = (id: string) => clean(nameOf.get(id) ?? id);
  const letterOf = (id: string) => (pairIds && id === pairIds[1] ? "B" : "A");
  const pairFacts = pairLink ? regFacts(pairLink, letterOf(String(pairLink.source)), letterOf(String(pairLink.target))) : [];
  const showRing = (groupId: string, center: string) => {
    set({ view: null, ego: center, daraja: null, halqa: groupId });
    setSelected(null);
  };

  const unavailable = data && data.available === false;
  const m = data?.metrics;
  const ringShown = ringIds && view === "graf" ? (data?.nodes ?? []).filter((n) => ringIds.has(n.id)).length : 0;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <h1 className="flex items-center gap-3 font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[36px]">
          <IconNetwork size={34} className="text-primary" /> {tr("Tarmoq")}
        </h1>
        {/* Tarmoq | Halqalar (the former Guruhlar page) */}
        <div role="tablist" aria-label={tr("Tarmoq ko‘rinishi")} className="flex gap-1.5">
          {(
            [
              ["graf", tr("Tarmoq"), null],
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
                "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border px-5 text-[15px] font-semibold transition-colors",
                view === v ? "border-transparent bg-gradient-to-b from-[#2a66ff] to-[#1846d1] text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.75)]" : "border-white bg-white/70 text-ink-2 hover:bg-white hover:text-ink",
              )}
            >
              {v === "halqalar" && <IconCycle size={17} />}
              {label}
              {n != null && <span className={cx("rounded-full px-2 text-[12.5px] tabular", view === v ? "bg-white/25" : "bg-white text-muted")}>{fmtInt(n)}</span>}
            </button>
          ))}
        </div>
        {view === "graf" && !listMode && (
          <p className="flex min-w-0 items-center gap-2 rounded-full border border-[#ddd6fe] bg-[#f5f3ff]/90 px-4 py-2 text-[13.5px] font-semibold leading-snug text-[#4c1d95]" role="note">
            <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-[#5b21b6] text-[12px] font-extrabold text-white">i</span>
            <span>{tr(REG_HINT)}</span>
          </p>
        )}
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

      {/* filters */}
      <GlassCard className="no-scrollbar flex items-center gap-2 overflow-x-auto p-3 sm:flex-wrap sm:p-4">
        {egoId ? (
          <>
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
          </>
        ) : (
          <>
            <Segmented
              label={tr("Ko‘rinish")}
              value={kor}
              options={[
                { v: "royxat", label: tr("Juftliklar ro‘yxati") },
                { v: "firma", label: tr("Firma atrofi") },
                { v: "reestr", label: tr("Barcha reestr mosliklari") },
                { v: "butun", label: tr("Butun tarmoq") },
              ]}
              onChange={(v) => setKor(v)}
            />
            {focusMode && pairs.length > 0 && (
              <label className="flex h-11 min-w-0 shrink-0 items-center gap-2 rounded-2xl border border-white bg-white/75 pl-3 pr-1 text-[13.5px] text-ink-2 shadow-[inset_0_1px_0_#fff]">
                <IconLink size={17} className="shrink-0 text-[#5b21b6]" />
                <span className="hidden sm:inline">{tr("Reestr juftligi")}:</span>
                <select
                  value={focusId ?? ""}
                  onChange={(e) => {
                    set({ firma: e.target.value, pair: null });
                    setSelected(null);
                  }}
                  className="h-9 max-w-[min(62vw,340px)] cursor-pointer truncate rounded-xl bg-transparent pr-1 font-semibold text-ink outline-none"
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
          </>
        )}
        {!listMode && !whole && (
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
        {!focusMode && !listMode && (
        <Segmented
          label={tr("Rang")}
          value={mode}
          options={[
            { v: "cluster", label: tr("Jamoalar") },
            { v: "risk", label: tr("Signal") },
          ]}
          onChange={(v) => set({ rang: v === "risk" ? "signal" : null })}
        />
        )}
        {!egoId && filtersDirty && (
          <Button
            variant="secondary"
            className="h-11 shrink-0 sm:ml-auto"
            onClick={() => {
              setSp(new URLSearchParams(), { replace: true });
              setSelected(null);
            }}
          >
            <IconRefresh size={16} /> {tr("Filtrlarni tozalash")}
          </Button>
        )}
      </GlassCard>

      {listMode ? (
        <PairsHome
          pairs={pairs}
          loading={pairsQ.loading && !pairsQ.data}
          error={pairsQ.error}
          onRetry={pairsQ.reload}
          masked={masked}
          onPair={(x) => {
            set({ kor: null, firma: null, pair: `${x.source},${x.target}`, from: null });
            setSelected(null);
          }}
          onFirm={(id) => {
            set({ kor: "firma", firma: id, pair: null, from: null });
            setSelected(null);
          }}
          onWhole={() => setWhole(true)}
          onSets={() => set({ view: "halqalar" })}
        />
      ) : (
      <>
      {pairIds && (
        <PairLots
          key={pairKey}
          pairIds={pairIds}
          names={[graph ? pairName(pairIds[0]) : "", graph ? pairName(pairIds[1]) : ""]}
          link={pairLink}
          cobidN={
            data?.links.find((l) => l.type === "cobid" && [String(l.source), String(l.target)].sort().join("|") === [...pairIds].sort().join("|"))?.count ?? null
          }
          ytt={(data?.nodes ?? []).filter((n) => pairIds.includes(n.id)).some((n) => n.masked || /YTT-/i.test(n.label))}
          facts={pairFacts}
          fromLot={fromLot}
          loadingGraph={!graph}
        />
      )}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* graph */}
        <GlassCard className="flex min-w-0 flex-col self-start overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-white/80 px-4 py-3 sm:px-5">
            <h2 className="min-w-0 truncate font-display text-[16px] font-bold text-ink">
              {egoId ? (
                <>
                  {tr("Ego-tarmoq")}: {egoNode ? clean(show(egoNode.type, egoNode.label, masked)) : egoId}
                </>
              ) : whole ? (
                tr("Butun tarmoq: eng muhim tugunlar va ularning hamkorlari")
              ) : pairIds ? (
                <>{tr("Juftlik: ikki firma markazda")}</>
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

          <div className={cx("relative", focusMode ? "h-[460px] sm:h-[560px] lg:h-[640px]" : "h-[440px] sm:h-[520px] lg:h-[600px]")}>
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
            ) : graph.nodes.length === 0 && !egoId && !whole ? (
              <div className="absolute inset-0 grid place-items-center">
                <EmptyState
                  title={tr("Reestr bog‘lanishi hali topilmadi")}
                  hint={tr("Tekshirilgan lotlarda g‘olib va 2-o‘rindagi firma reestrda bog‘liq chiqmadi. Butun tarmoqni ko‘rishingiz mumkin.")}
                  action={
                    <Button variant="secondary" onClick={() => setWhole(true)}>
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
                  ariaLabel={tr("Tarmoq grafi: {a} ta tugun, {b} ta bog‘lanish, shundan {c} tasi reestr bog‘lanishi", { a: graph.nodes.length, b: graph.links.length, c: regPairs.length })}
                />
              </div>
            )}
            {pickedLink && graph && (
              <div className="absolute inset-x-2 bottom-2 z-10 rounded-2xl border border-white bg-white/95 p-3 shadow-[0_12px_30px_-12px_rgba(25,45,110,0.5)] sm:inset-x-auto sm:left-3 sm:max-w-[440px]" role="status" aria-live="polite">
                <div className="flex items-start gap-2">
                  <span aria-hidden className={cx("mt-2 h-[5px] w-6 shrink-0 rounded-full", pickedLink.link.type === "registry" ? "bg-[#5b21b6]" : pickedLink.link.type === "handoff" ? "bg-[#1f5bf0]" : "bg-[#75819f]")} />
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
            )}
          </div>

          {/* legend */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-white/80 px-4 py-3 text-[12.5px] text-ink-2 sm:px-5" aria-label={tr("Shartli belgilar")}>
            <span className="text-[13.5px] font-bold text-ink">{tr("Aloqa turlari")}:</span>
            {LEGEND.map(({ type, text }) => (
              <span key={type} className={cx("inline-flex items-center gap-2", type === "contract" && !showCustomers && !whole && "opacity-60")}>
                <EdgeIcon type={type} />
                <span className={cx("font-semibold", type === "registry" ? "text-[#4c1d95]" : "text-ink")}>{tr(text)}</span>
              </span>
            ))}
            {EDGES.filter((e) => (e === "sells" || e === "located") && presentEdges.has(e)).map((e) => (
              <span key={e} className="inline-flex items-center gap-1.5">
                <EdgeIcon type={e} /> {EDGE_LABEL[e]}
              </span>
            ))}
            <span className="hidden h-6 w-px bg-[#d9e2f3] sm:block" aria-hidden />
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-4 rounded-full border-2 border-primary bg-white" /> {tr("Firma")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-4 rounded-[5px] border-2 border-primary bg-white" /> {tr("Buyurtmachi")}
            </span>
            {!focusMode &&
              (mode === "cluster" ? (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-3.5 rounded-full border-[3px] border-coral bg-white" /> {tr("tekshirishga arziydi")}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-3 rounded-full bg-coral" /> {tr("tekshirishga arziydi")}
                </span>
              ))}
            {ringIds && (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-3.5 rounded-full border-[3px] border-amber bg-white" /> {tr("tanlangan to‘plam")}
              </span>
            )}
          </div>
        </GlassCard>

        {/* side panel */}
        <aside ref={panelRef} className="scroll-mt-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto" aria-label={tr("Tugun ma’lumoti")}>
          <GlassCard className="p-0">
            {panelId ? (
              <NodePanel
                key={panelId}
                id={panelId}
                masked={masked}
                inEgo={(!!egoId && (panelId === egoId || panelId === data?.center)) || (focusMode && panelId === focusId)}
                onClose={() => setSelected(null)}
                onSelect={setSelected}
                onEgo={(id) => (focusMode ? (set({ firma: id }), setSelected(null)) : openEgo(id))}
              />
            ) : (
              <div className="flex flex-col gap-4 p-5">
                <div className="flex gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                    <IconInfo size={20} />
                  </span>
                  <div>
                    <h2 className="font-display text-[16px] font-bold text-ink">{tr("Firmani bosing")}</h2>
                    <p className="text-[13.5px] leading-snug text-muted">{tr("Manbada nima borligi shu yerda chiqadi.")}</p>
                  </div>
                </div>
                {!graph ? (
                  <SkeletonRows n={4} h={40} />
                ) : regPairs.length > 0 ? (
                  <section>
                    <h3 className="mb-1 flex items-center gap-2 text-[14px] font-bold text-ink">
                      <span aria-hidden className="h-[5px] w-6 rounded-full bg-[#5b21b6]" />
                      {tr("Reestr maydoni mos juftliklar")} <span className="text-muted tabular">{fmtInt(regPairs.length)}</span>
                    </h3>
                    <ul className="flex flex-col">
                      {regPairs.slice(0, 12).map((l) => (
                        <li key={`${l.source}-${l.target}`}>
                          <button type="button" onClick={() => setSelected(String(l.source))} className="flex min-h-11 w-full flex-col rounded-lg px-1 py-1.5 text-left text-[13.5px] hover:bg-white/70">
                            <span className="line-clamp-2 font-semibold text-ink">
                              {nameOf.get(String(l.source)) ?? String(l.source)} — {nameOf.get(String(l.target)) ?? String(l.target)}
                            </span>
                            <span className="text-[12.5px] font-semibold text-[#4c1d95]">{regLabel(l.fields)}</span>
                            {addressOnly(l.fields) && <span className="text-[12px] italic text-muted">{tr(ADDRESS_ONLY_NOTE)}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                    {regPairs.length > 12 && <p className="text-[12.5px] text-muted">+{fmtInt(regPairs.length - 12)} {tr("ta juftlik grafda")}</p>}
                  </section>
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
                    {tr("Xavf signali, ayblov emas.")} {CREDIT}.
                  </span>
                </p>
              </div>
            )}
          </GlassCard>
        </aside>
      </div>
      </>
      )}
      </>
      )}
    </div>
  );
}
