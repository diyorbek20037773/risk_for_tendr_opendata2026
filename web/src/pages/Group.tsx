import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { getGroup, NotFoundError } from "../api";
import { useAsync } from "../lib/useAsync";
import type { GroupDetail, GroupEdge } from "../types";
import { clean, fmtDateDots, fmtInt, fmtSom } from "../lib/format";
import { regionShort } from "../lib/regions";
import { ButtonLink, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { GroupRing, RingLegend, type RingFirm, type RingLink } from "../components/GroupRing";
import { IconArrowLeft, IconArrowRight, IconInfo, IconNetwork, IconUsers, IconX } from "../components/Icons";
import { netGet, regFacts, regLabel, regSourceLine, type NetGraphX } from "../components/NetCanvas";
import { tr } from "../lib/i18n";
import { firmLetter, maskText, registerFirms, useMask } from "../lib/mask";

/** Plain type names (never "doim"); keyed by the API kind. */
export const KIND_LABEL: Record<string, string> = {
  get refusal() {
    return tr("G‘olib o‘zgargan lotlar");
  },
  get always_loser() {
    return tr("Kuzatilgan lotlarda natija takrorlangan");
  },
  get rotation() {
    return tr("Navbat bilan yutish");
  },
  get community() {
    return tr("Birga qatnashgan juftliklar");
  },
};

/** Group type letter (R / C / P) from the id prefix, falling back to the kind. */
export function groupType(g: { group_id: string; kind: string }): "R" | "C" | "P" {
  const p = g.group_id.trim().charAt(0).toUpperCase();
  if (p === "R" || p === "C" || p === "P") return p;
  return g.kind === "always_loser" ? "P" : g.kind === "community" ? "C" : "R";
}
/** One muted line per type. */
export const TYPE_LINE: Record<"R" | "C" | "P", string> = {
  R: "G‘olib o‘zgargan lotlar",
  C: "Birga qatnashgan juftliklar",
  P: "Kuzatilgan lotlarda natija takrorlangan",
};
export const DESCRIPTIVE = "Tavsifiy kuzatuv — sinovdan o‘tmagan";
export const UNTESTED_NOTE = "Bu guruh qoidasi jurnalist holatlarida sinalmagan — faqat kontekst";
export const SET_NAME = "Juftliklar to‘plami";

const isYtt = (name: string) => /^YTT-/i.test(name.trim());

/** Short display name for public company names; YTT aliases become "Firma A". */
export function firmLabel(name: string, letter: string) {
  if (isYtt(name)) return `Firma ${letter}`;
  return (
    clean(name)
      .replace(/^["“«]+|["”»]+$/g, "")
      .replace(/\s+(MCHJ|MChJ|МЧЖ|XK|QK|ICHK|AJ|DUK)$/i, "")
      .replace(/^(OOO|ООО)\s+/i, "")
      .replace(/["«»“”]/g, "") || name
  );
}

export default function GroupPage() {
  const { groupId = "" } = useParams();
  const { apiRole: role } = useRole();
  if (role !== "inspector")
    return (
      <GlassCard className="mx-auto mt-2 max-w-xl">
        <EmptyState
          title={tr("Bu bo‘lim faqat Qo‘mita inspektori uchun")}
          hint={tr("Komissiya a’zosi faqat o‘z lotidagi ishtirokchilar haqidagi ochiq faktlarni ko‘radi.")}
          action={<ButtonLink to="/navbat">{tr("Lotlarimga o‘tish")}</ButtonLink>}
        />
      </GlassCard>
    );
  return <GroupLoader key={groupId} id={groupId} />;
}

function GroupLoader({ id }: { id: string }) {
  const { data, loading, error, reload } = useAsync(() => getGroup(id), [id]);
  if (loading && !data)
    return (
      <div className="flex flex-col gap-5">
        <SkeletonRows n={1} h={150} />
        <div className="skeleton h-[420px] !rounded-[22px]" />
      </div>
    );
  if (error && !data)
    return error instanceof NotFoundError ? (
      <GlassCard className="mx-auto max-w-lg">
        <EmptyState title={tr("To‘plam topilmadi")} action={<ButtonLink to="/tarmoq?view=halqalar">{tr("Juftliklar to‘plamlariga qaytish")}</ButtonLink>} />
      </GlassCard>
    ) : (
      <GlassCard>
        <ErrorState message={error.message} onRetry={reload} />
      </GlassCard>
    );
  return data ? <GroupView g={data} /> : null;
}

type Pair = { key: string; a: string; b: string; lots: number; lotIds: string[]; dirs: Map<string, number>; edges: GroupEdge[] };

/** Unordered firm pairs, most unique shared lots first (a = the firm that won / kept the lot most often). */
function rankPairs(edges: GroupEdge[]): Pair[] {
  const m = new Map<string, Pair>();
  for (const e of edges) {
    if (e.from === e.to) continue;
    const key = [e.from, e.to].sort().join("|");
    const p: Pair = m.get(key) ?? { key, a: e.from, b: e.to, lots: 0, lotIds: [], dirs: new Map<string, number>(), edges: [] };
    p.lotIds = Array.from(new Set([...p.lotIds, ...e.lot_ids]));
    p.lots = p.lotIds.length;
    p.dirs.set(e.from, (p.dirs.get(e.from) ?? 0) + e.lots);
    p.edges.push(e);
    m.set(key, p);
  }
  return [...m.values()]
    .map((p) => {
      const [a, b] = [p.a, p.b].sort((x, y) => (p.dirs.get(y) ?? 0) - (p.dirs.get(x) ?? 0));
      return { ...p, a, b };
    })
    .sort((x, y) => y.lots - x.lots || (y.dirs.get(y.a) ?? 0) - (x.dirs.get(x.a) ?? 0));
}

/** Insert each firm next to its strongest neighbours so lines stay short. */
function ringOrder(ids: string[], w: (a: string, b: string) => number): string[] {
  const order: string[] = [];
  for (const id of ids) {
    if (order.length < 2) {
      order.push(id);
      continue;
    }
    let best = order.length;
    let bestW = -1;
    for (let i = 0; i < order.length; i++) {
      const sc = w(id, order[i]) + w(id, order[(i + 1) % order.length]);
      if (sc > bestW) {
        bestW = sc;
        best = i + 1;
      }
    }
    order.splice(best, 0, id);
  }
  return order;
}

type RegPair = { source: string; target: string; fields: string[] };
type RegState = { state: "mos" | "topilmadi" | "yetishmaydi"; fields: string[] };
let regCache: Promise<RegPair[]> | null = null;
const getRegPairs = () => {
  regCache ??= netGet<{ pairs: RegPair[] }>("/api/network/registry-pairs?role=inspector&mask=1")
    .then((d) => d.pairs ?? [])
    .catch(() => {
      regCache = null;
      return [];
    });
  return regCache;
};
export const REG_STATE_LABEL: Record<RegState["state"], string> = {
  mos: "Maydon mos",
  topilmadi: "Reestr bo‘yicha moslik qayd etilmagan (reestr faqat bizdagi firmalarni qamraydi)",
  yetishmaydi: "Tekshirish uchun ma’lumot yetishmaydi",
};

type Tab = "juft" | "lot" | "reestr";

/** Letter order shared by every screen: the pair ranking (top pair = A ↔ B), then the remaining firms by activity. */
export function groupFirmOrder(g: Pick<GroupDetail, "firms" | "edges">): GroupDetail["firms"] {
  const act = [...g.firms].sort((a, b) => b.lots_out + b.lots_in - (a.lots_out + a.lots_in) || a.name.localeCompare(b.name));
  const order: string[] = [];
  rankPairs(g.edges).forEach((p) => [p.a, p.b].forEach((id) => order.includes(id) || order.push(id)));
  act.forEach((f) => order.includes(f.id) || order.push(f.id));
  const by = new Map(g.firms.map((f) => [f.id, f]));
  return order.map((id) => by.get(id)).filter((f): f is GroupDetail["firms"][number] => !!f);
}

function GroupView({ g }: { g: GroupDetail }) {
  const masked = useMask();
  const years = useMemo(() => {
    const ys = g.lots.map((l) => Number(l.date?.slice(0, 4))).filter((y) => y > 2000);
    return ys.length ? [Math.min(...ys), Math.max(...ys)] : [2024, 2026];
  }, [g.lots]);
  const [range, setRange] = useState<[number, number]>([years[0], years[1]]);
  const [selected, setSelected] = useState<string | null>(null); // firm filter
  const [pairKey, setPairKey] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("juft");
  const type = groupType(g);
  const cobid = g.kind === "always_loser";
  const reg = useAsync(() => getRegPairs(), []);

  // letters follow the pair ranking (top pair = A ↔ B), then the remaining firms by activity; A1, A2… after Z
  const ranked = useMemo(() => groupFirmOrder(g), [g]); // eslint-disable-line react-hooks/exhaustive-deps
  const letterOf = useMemo(() => new Map(ranked.map((f, i) => [f.id, firmLetter(i)])), [ranked]);
  // Demo niqobi: the page owns the letters; every spelling of every member maps to its "Firma X"
  registerFirms(
    [
      ...ranked.map((f) => [f.name, `Firma ${letterOf.get(f.id)}`] as [string, string]),
      ...g.edges.flatMap((e) => [
        [e.from_name, `Firma ${letterOf.get(e.from) ?? "?"}`] as [string, string],
        [e.to_name, `Firma ${letterOf.get(e.to) ?? "?"}`] as [string, string],
      ]),
    ].filter(([n]) => !!n),
    true,
  );
  const firms: RingFirm[] = useMemo(
    () =>
      ranked.map((f) => {
        const letter = letterOf.get(f.id)!;
        const label = masked ? `Firma ${letter}` : firmLabel(f.name, letter);
        return { id: f.id, name: masked || isYtt(f.name) ? `Firma ${letter}` : clean(f.name), letter, label };
      }),
    [ranked, letterOf, masked],
  );
  const byName = useMemo(() => new Map(g.firms.map((f) => [f.name, f.id])), [g.firms]);
  const byId = useMemo(() => new Map(firms.map((f) => [f.id, f])), [firms]);
  const rawById = useMemo(() => new Map(g.firms.map((f) => [f.id, f])), [g.firms]);
  const L = (id: string) => byId.get(id)?.letter ?? "?";

  const inRange = (date: string | null | undefined) => {
    const y = Number(date?.slice(0, 4));
    return !y || (y >= range[0] && y <= range[1]);
  };
  const full = range[0] === years[0] && range[1] === years[1];
  const lotInfo = useMemo(() => {
    const m = new Map<string, GroupDetail["lots"][number]>();
    g.lots.forEach((l) => m.has(l.lot_id) || m.set(l.lot_id, l));
    return m;
  }, [g.lots]);

  const edges: GroupEdge[] = useMemo(
    () =>
      g.edges
        .map((e) => {
          if (full) return e;
          const ids = e.lot_ids.filter((id) => inRange(lotInfo.get(id)?.date));
          return { ...e, lot_ids: ids, lots: ids.length };
        })
        .filter((e) => e.lots > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g, range, full],
  );

  // registry state per pair (only WHICH field matches)
  const regState = (p: Pair): RegState => {
    const na = rawById.get(p.a)?.net_id;
    const nb = rawById.get(p.b)?.net_id;
    if (!na || !nb) return { state: "yetishmaydi", fields: [] };
    const hit = (reg.data ?? []).find((r) => (r.source === na && r.target === nb) || (r.source === nb && r.target === na));
    return hit ? { state: "mos", fields: hit.fields } : { state: "topilmadi", fields: [] };
  };

  const pairs = useMemo(() => rankPairs(edges), [edges]);
  const shownPairs = useMemo(() => {
    const list = selected ? pairs.filter((p) => p.a === selected || p.b === selected) : pairs;
    return tab === "reestr" ? list.filter((p) => regState(p).state === "mos") : list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairs, selected, tab, reg.data]);
  const [more, setMore] = useState(false);
  const visiblePairs = more ? shownPairs : shownPairs.slice(0, 15);
  const pair = pairKey ? pairs.find((p) => p.key === pairKey) ?? null : null;
  const regCount = useMemo(() => pairs.filter((p) => regState(p).state === "mos").length, [pairs, reg.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // unique lots in range (sums and counts are over unique lot ids)
  const rows = useMemo(() => g.lots.filter((l) => inRange(l.date)), [g.lots, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const uniq = useMemo(() => {
    const m = new Map<string, { lot: GroupDetail["lots"][number]; roles: { from: string; to: string }[] }>();
    for (const l of rows) {
      const from = byName.get(l.from_name ?? "") ?? "";
      const to = byName.get(l.to_name ?? "") ?? "";
      const cur = m.get(l.lot_id) ?? { lot: l, roles: [] };
      if (from && to && !cur.roles.some((r) => r.from === from && r.to === to)) cur.roles.push({ from, to });
      m.set(l.lot_id, cur);
    }
    return [...m.values()].sort((a, b) => (a.lot.date ?? "").localeCompare(b.lot.date ?? ""));
  }, [rows, byName]);
  const lotRows = selected ? uniq.filter((u) => u.roles.some((r) => r.from === selected || r.to === selected)) : uniq;
  const nLots = uniq.length;
  const total = uniq.reduce((s, u) => s + (u.lot.amount_som ?? 0), 0);
  const regionNames = Array.from(new Set(uniq.map((u) => u.lot.region).filter((r): r is string => !!r))).map((r) => regionShort(r));

  const txt = (s: string | null | undefined) => (masked ? maskText(s ?? "") : s ?? "");
  const roleText = (from: string, to: string) => (cobid ? `${L(from)} yutgan, ${L(to)} yutqazgan` : `G‘olib ${L(from)} dan ${L(to)} ga o‘zgargan`);
  const resultText = (p: Pair) => {
    const x = p.dirs.get(p.a) ?? 0;
    const y = p.dirs.get(p.b) ?? 0;
    if (cobid) return y > 0 ? `${p.lots} lotdan ${x} tasida ${L(p.a)}, ${y} tasida ${L(p.b)} yutgan` : `${p.lots} lotdan ${x} tasida ${L(p.a)} yutgan`;
    return y > 0 ? `${x} lotda g‘olib ${L(p.a)} dan ${L(p.b)} ga, ${y} lotda ${L(p.b)} dan ${L(p.a)} ga o‘zgargan` : `${x} lotda g‘olib ${L(p.a)} dan ${L(p.b)} ga o‘zgargan`;
  };

  // small graph: only the top pairs, at most 8 firms
  const mini = useMemo(() => {
    const ids = new Set<string>();
    const chosen: Pair[] = [];
    for (const p of pairs) {
      if (chosen.length >= 10) break;
      const add = [p.a, p.b].filter((id) => !ids.has(id)).length;
      if (ids.size + add > 8) continue;
      ids.add(p.a);
      ids.add(p.b);
      chosen.push(p);
    }
    const links: RingLink[] = [];
    for (const p of chosen) {
      if (cobid) links.push({ key: `c${p.key}`, from: p.a, to: p.b, kind: "cobid", count: p.lots, label: `Birga qatnashgan · ${p.lots} lot`, sub: resultText(p) });
      else
        p.edges.forEach((e) =>
          links.push({ key: `h${e.from}>${e.to}`, from: e.from, to: e.to, kind: "handoff", count: e.lots, label: `G‘olib ${L(e.from)} dan ${L(e.to)} ga o‘zgargan`, sub: `${e.lots} lot` }),
        );
    }
    // registry matches between any two firms shown
    const shown = [...ids];
    for (let i = 0; i < shown.length; i++)
      for (let j = i + 1; j < shown.length; j++) {
        const fake: Pair = { key: "", a: shown[i], b: shown[j], lots: 0, lotIds: [], dirs: new Map(), edges: [] };
        const st = regState(fake);
        if (st.state === "mos") links.push({ key: `r${shown[i]}|${shown[j]}`, from: shown[i], to: shown[j], kind: "registry", label: regLabel(st.fields), sub: `${L(shown[i])} va ${L(shown[j])} · reestr` });
      }
    const w = (a: string, b: string) => chosen.filter((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a)).reduce((t, p) => t + p.lots, 0);
    return { firms: ringOrder(shown, w).map((id) => byId.get(id)!).filter(Boolean), links, n: chosen.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairs, byId, reg.data, cobid]);

  const tabs: [Tab, string, number][] = [
    ["juft", tr("Juftliklar"), pairs.length],
    ["lot", tr("Lotlar"), nLots],
    ["reestr", tr("Reestr mosligi bor juftliklar"), regCount],
  ];

  return (
    <div className="flex flex-col gap-5">
      <Link to="/tarmoq?view=halqalar" className="inline-flex w-fit items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline">
        <IconArrowLeft size={16} /> {tr("Tarmoq · Juftliklar to‘plamlari")}
      </Link>

      {/* header */}
      <GlassCard className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-primary shadow-[0_4px_12px_-6px_rgba(25,45,110,0.35)]">
            <IconUsers size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-muted">
              {tr(SET_NAME)} {g.group_id}
            </p>
            <h1 className="font-display text-[22px] font-extrabold leading-tight tracking-[-0.01em] text-ink sm:text-[26px]">{tr("Takror qatnashgan juftliklar")}</h1>
            <p className="mt-1 text-[15px] font-semibold text-ink-2" title={regionNames.join(", ")}>
              {fmtInt(g.firms.length)} firma · {fmtInt(nLots)} noyob lot · {fmtInt(regionNames.length)} viloyat <span className="font-normal text-muted">(buyurtmachi hududi)</span>
            </p>
            <p className="mt-1 text-[13.5px] text-ink-2">{tr("Firmalar ro‘yxatga kamida bitta boshqa firma bilan takror qatnashgani uchun kirgan")}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <span>{tr(TYPE_LINE[type])}</span>
              <span className="rounded-full border border-[#dfe5f2] bg-white/80 px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">{tr(DESCRIPTIVE)}</span>
            </p>
            <p className="mt-1 flex gap-1.5 text-[12.5px] text-muted">
              <IconInfo size={14} className="mt-px shrink-0" /> {tr(UNTESTED_NOTE)}
            </p>
          </div>
          {years[1] > years[0] && (
            <div className="w-full sm:w-[280px]">
              <p className="text-[12.5px] font-semibold text-muted">{tr("Davrni tanlash")}</p>
              <YearRange min={years[0]} max={years[1]} value={range} onChange={setRange} />
            </div>
          )}
        </div>
      </GlassCard>

      {/* tabs */}
      <div role="tablist" aria-label={tr("Ko‘rinish")} className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
        {tabs.map(([v, label, n]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={cx(
              "inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-2xl border px-4 text-[14px] font-semibold transition-colors",
              tab === v ? "border-primary bg-primary text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.7)]" : "border-white bg-white/75 text-ink-2 hover:bg-white",
            )}
          >
            {label} <span className={cx("tabular", tab === v ? "text-white/80" : "text-muted")}>{fmtInt(n)}</span>
          </button>
        ))}
        {selected && (
          <button type="button" onClick={() => setSelected(null)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-primary-soft px-3.5 text-[13.5px] font-semibold text-primary">
            {tr("Filtr")}: {byId.get(selected)?.label} <IconX size={14} />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <div className="flex min-w-0 flex-col gap-5">
          {tab !== "lot" ? (
            <GlassCard className="min-w-0 p-0">
              {shownPairs.length === 0 ? (
                <EmptyState
                  title={tab === "reestr" ? tr("Reestr mosligi bor juftlik yo‘q") : tr("Tanlangan davrda juftlik yo‘q")}
                  hint={tab === "reestr" ? tr("Bu to‘plamdagi juftliklar uchun reestrda mos maydon topilmadi yoki ma’lumot yetishmaydi.") : tr("Davrni kengaytiring.")}
                />
              ) : (
                <>
                  <div className="hidden grid-cols-[minmax(0,1.5fr)_110px_minmax(0,1.6fr)_minmax(0,1fr)_20px] gap-3 border-b border-white/80 px-5 py-2.5 text-[11.5px] font-bold uppercase tracking-wide text-muted md:grid">
                    <span>{tr("Juftlik")}</span>
                    <span>{tr("Birga qatnashgan")}</span>
                    <span>{tr("Kuzatilgan natija")}</span>
                    <span>{tr("Reestr")}</span>
                    <span />
                  </div>
                  <ul className="divide-y divide-white/80">
                    {visiblePairs.map((p) => {
                      const st = regState(p);
                      const on = pairKey === p.key;
                      return (
                        <li key={p.key}>
                          <button
                            type="button"
                            aria-expanded={on}
                            onClick={() => setPairKey(on ? null : p.key)}
                            className={cx(
                              "grid w-full grid-cols-[minmax(0,1fr)_20px] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors md:grid-cols-[minmax(0,1.5fr)_110px_minmax(0,1.6fr)_minmax(0,1fr)_20px] md:px-5",
                              on ? "bg-primary-soft/70" : "hover:bg-white/60",
                            )}
                          >
                            <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-[14px] font-bold text-ink">
                              <FirmTag f={byId.get(p.a)} />
                              <span className="text-muted">↔</span>
                              <FirmTag f={byId.get(p.b)} />
                            </span>
                            <IconArrowRight size={16} className={cx("row-span-4 self-center text-primary transition-transform md:order-last md:row-span-1", on && "rotate-90")} />
                            <span className="text-[13.5px] text-ink-2 md:text-ink">
                              <b className="font-display text-[15px] font-extrabold text-ink tabular">{p.lots}</b> {tr("noyob lot")}
                            </span>
                            <span className="text-[13px] text-ink-2">{resultText(p)}</span>
                            <RegChip st={st} />
                          </button>
                          {on && pair && (
                            <div className="px-2 pb-3 md:px-4">
                  <PairPanel
                    key={pair.key}
                    pair={pair}
                    a={byId.get(pair.a)}
                    b={byId.get(pair.b)}
                    st={regState(pair)}
                    netA={rawById.get(pair.a)?.net_id ?? null}
                    netB={rawById.get(pair.b)?.net_id ?? null}
                    rows={uniq.filter((u) => pair.lotIds.includes(u.lot.lot_id))}
                    roleText={(from, to) => roleText(from, to)}
                    pairOf={(r) => (r.from === pair.a && r.to === pair.b) || (r.from === pair.b && r.to === pair.a)}
                    txt={txt}
                    onClose={() => setPairKey(null)}
                  />

                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {shownPairs.length > 15 && (
                    <div className="border-t border-white/80 p-3 text-center">
                      <button type="button" onClick={() => setMore((v) => !v)} className="inline-flex h-11 items-center rounded-full px-5 text-[14px] font-semibold text-primary hover:bg-white/70">
                        {more ? tr("Kamroq ko‘rsatish") : `${tr("Barchasini ko‘rsatish")} (${fmtInt(shownPairs.length)})`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </GlassCard>
          ) : (
            <LotsTable rows={lotRows} roleText={roleText} txt={txt} />
          )}

        </div>

        <div className="flex min-w-0 flex-col gap-5">
          {mini.firms.length > 1 && (
            <GlassCard className="min-w-0 p-3 sm:p-5">
              <div className="px-2 pb-1">
                <h2 className="font-display text-[16px] font-bold text-ink">{tr("Eng ko‘p takrorlangan juftliklar sxemasi")}</h2>
                <p className="text-[12.5px] text-muted">
                  {pairs.length > mini.n ? tr("Faqat yuqoridagi {k} ta juftlik ({f} ta firma).", { k: mini.n, f: mini.firms.length }) : tr("Barcha juftliklar ({f} ta firma).", { f: mini.firms.length })} {tr("Firmani bosing — ro‘yxat filtrlanadi.")}
                </p>
              </div>
              <GroupRing firms={mini.firms} links={mini.links} selected={selected} onSelect={setSelected} />
              <RingLegend kinds={mini.links.map((l) => l.kind)} />
            </GlassCard>
          )}

          <GlassCard className="min-w-0 p-0">
            <details className="group [&_summary::-webkit-details-marker]:hidden" open={g.firms.length <= 8 || undefined}>
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 font-display text-[16px] font-bold text-ink">
                {tr("Barcha firmalar")} ({fmtInt(firms.length)})
                <IconArrowRight size={16} className="shrink-0 text-primary transition-transform group-open:rotate-90" />
              </summary>
              <FirmList firms={firms} raw={rawById} cobid={cobid} masked={masked} onSelect={setSelected} selected={selected} className="px-4 pb-4" />
            </details>
          </GlassCard>

          {total > 0 && (
            <p className="px-1 text-[12.5px] text-muted">
              {tr("{n} noyob lot bo‘yicha lot summasi", { n: fmtInt(nLots) })}: <b className="text-ink-2">{fmtSom(total)}</b>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function FirmTag({ f }: { f?: RingFirm }) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5" title={f?.name}>
      <LetterBadge l={f?.letter} />
      <span className="min-w-0 truncate">{f?.label ?? "—"}</span>
    </span>
  );
}

function RegChip({ st }: { st: RegState }) {
  return (
    <span
      className={cx(
        "inline-flex w-fit max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold leading-snug",
        st.state === "mos" ? "bg-[#ede9fe] text-[#4c1d95]" : st.state === "topilmadi" ? "bg-white/80 text-ink-2" : "bg-[#f3f5fa] text-muted",
      )}
    >
      {st.state === "mos" && <span aria-hidden className="size-2 shrink-0 rounded-full bg-[#5b21b6]" />}
      <span className="min-w-0">{st.state === "mos" ? regLabel(st.fields) : tr(REG_STATE_LABEL[st.state])}</span>
    </span>
  );
}

type URow = { lot: GroupDetail["lots"][number]; roles: { from: string; to: string }[] };

function PairPanel({
  pair,
  a,
  b,
  st,
  netA,
  netB,
  rows,
  roleText,
  pairOf,
  txt,
  onClose,
}: {
  pair: Pair;
  a?: RingFirm;
  b?: RingFirm;
  st: RegState;
  netA: string | null;
  netB: string | null;
  rows: URow[];
  roleText: (from: string, to: string) => string;
  pairOf: (r: { from: string; to: string }) => boolean;
  txt: (s: string | null | undefined) => string;
  onClose: () => void;
}) {
  // registry source + date: read from the pair graph only when there is a match
  const src = useAsync(
    () =>
      st.state === "mos" && netA && netB
        ? netGet<NetGraphX>(`/api/network/pair?a=${encodeURIComponent(netA)}&b=${encodeURIComponent(netB)}&role=inspector&mask=1&per_node=1`)
            .then((d) => d.links.find((l) => l.type === "registry" && [String(l.source), String(l.target)].sort().join("|") === [netA, netB].sort().join("|")) ?? null)
            .catch(() => null)
        : Promise.resolve(null),
    [st.state, netA, netB],
  );
  const link = src.data;
  const sourceIsB = !!link && String(link.source) === netB;
  const facts = st.state === "mos" && link ? regFacts({ fields: st.fields, cross_dir: link.cross_dir ?? null }, sourceIsB ? (b?.letter ?? "B") : (a?.letter ?? "A"), sourceIsB ? (a?.letter ?? "A") : (b?.letter ?? "B")) : [];
  return (
    <GlassCard className="min-w-0 p-5" aria-label={tr("Tanlangan juftlik")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12.5px] font-bold uppercase tracking-wide text-muted">{tr("Tanlangan juftlik")}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[16px] font-bold text-ink">
            <FirmTag f={a} /> <span className="text-muted">↔</span> <FirmTag f={b} />
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-white hover:text-ink">
          <IconX size={20} />
        </button>
      </div>

      <div className={cx("mt-3 rounded-xl border px-3 py-2.5 text-[13.5px]", st.state === "mos" ? "border-[#ddd6fe] bg-[#f5f3ff]" : "border-white bg-white/70")}>
        <p className={cx("font-bold", st.state === "mos" ? "text-[#4c1d95]" : "text-ink")}>
          {tr("Reestr")}: {tr(REG_STATE_LABEL[st.state])}
        </p>
        {st.state === "mos" ? (
          <>
            <p className="mt-0.5 text-ink-2">{facts.length ? facts.join("; ") : regLabel(st.fields)}</p>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {tr("Manba")}: {link ? regSourceLine(link) : src.loading ? "…" : "orginfo"}
            </p>
          </>
        ) : (
          <p className="mt-0.5 text-[12.5px] text-muted">
            {st.state === "topilmadi" ? tr("Rahbar, ta’sischi, manzil va telefon yozuvlari solishtirildi.") : tr("Firmalardan biri yakka tadbirkor yoki STIR ma’lum emas.")}
          </p>
        )}
      </div>

      <h3 className="mt-4 text-[14.5px] font-bold text-ink">
        {tr("Birga qatnashgan lotlar")} ({fmtInt(rows.length)})
      </h3>
      <div className="relative mt-1">
        <div className="max-h-[420px] overflow-auto overscroll-x-contain">
          <table className="w-full min-w-[480px] text-left text-[13.5px]">
            <thead className="sticky top-0 z-10 bg-[#eef2fa]/95 text-[11.5px] uppercase tracking-wide text-muted backdrop-blur">
              <tr>
                <th className="py-2 pr-2 font-bold">{tr("Sana")}</th>
                <th className="px-2 py-2 font-bold">{tr("Lot")}</th>
                <th className="px-2 py-2 font-bold">
                  {a?.letter ?? "A"} {tr("va")} {b?.letter ?? "B"} {tr("ning roli")}
                </th>
                <th className="py-2 pl-2 font-bold" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/80">
              {rows.map((u) => {
                const r = u.roles.find(pairOf);
                return (
                  <tr key={u.lot.lot_id}>
                    <td className="whitespace-nowrap py-2 pr-2 tabular text-ink-2">{fmtDateDots(u.lot.date)}</td>
                    <td className="max-w-[200px] px-2 py-2">
                      <span className="line-clamp-2 text-ink" title={txt(clean(u.lot.title))}>
                        {txt(clean(u.lot.title)) || `Lot ${u.lot.lot_id}`}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-ink-2">{r ? roleText(r.from, r.to) : "—"}</td>
                    <td className="whitespace-nowrap py-2 pl-2 text-right">
                      <Link to={`/lot/${u.lot.lot_id}`} className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 font-semibold text-primary hover:bg-white hover:underline">
                        {tr("Lotni ochish")} <IconArrowRight size={14} />
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-muted">
                    {tr("Tanlangan davrda lot yo‘q.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {netA && netB && (
        <Link
          to={`/tarmoq?pair=${encodeURIComponent(netA)},${encodeURIComponent(netB)}`}
          className="mt-3 inline-flex h-11 items-center gap-1.5 rounded-full border border-white bg-white/80 px-4 text-[14px] font-semibold text-primary hover:bg-white"
        >
          <IconNetwork size={16} /> {tr("Tarmoqda ochish")}
        </Link>
      )}
      <span className="sr-only">{pair.key}</span>
    </GlassCard>
  );
}

function LotsTable({ rows, roleText, txt }: { rows: URow[]; roleText: (from: string, to: string) => string; txt: (s: string | null | undefined) => string }) {
  return (
    <GlassCard className="min-w-0 overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-2 px-5 pb-2 pt-4">
        <h2 className="font-display text-[17px] font-bold text-ink">
          {tr("Noyob lotlar")} ({fmtInt(rows.length)})
        </h2>
        <span className="ml-auto rounded-full bg-white/80 px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">{tr("Signal, ayblov emas")}</span>
      </div>
      <p className="px-5 pb-1 text-[12.5px] text-muted md:hidden">{tr("← jadvalni suring →")}</p>
      <div className="max-h-[560px] overflow-auto overscroll-x-contain">
        <table className="w-full min-w-[560px] text-left text-[13.5px]">
          <thead className="sticky top-0 z-10 bg-[#eef2fa]/95 text-[11.5px] uppercase tracking-wide text-muted backdrop-blur">
            <tr>
              <th className="py-2 pl-5 pr-2 font-bold">{tr("Sana")}</th>
              <th className="px-2 py-2 font-bold">{tr("Lot")}</th>
              <th className="px-2 py-2 font-bold">{tr("Juftliklar va rollar")}</th>
              <th className="py-2 pl-2 pr-5 text-right font-bold">{tr("Lot summasi")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/80">
            {rows.map((u) => (
              <tr key={u.lot.lot_id} className="hover:bg-white/60">
                <td className="whitespace-nowrap py-2 pl-5 pr-2 tabular text-ink-2">{fmtDateDots(u.lot.date)}</td>
                <td className="max-w-[220px] px-2 py-2">
                  <Link to={`/lot/${u.lot.lot_id}`} className="line-clamp-2 font-semibold text-ink hover:text-primary" title={txt(clean(u.lot.title))}>
                    {txt(clean(u.lot.title)) || `Lot ${u.lot.lot_id}`}
                  </Link>
                </td>
                <td className="px-2 py-2 text-[13px] text-ink-2">
                  {u.roles.slice(0, 3).map((r) => (
                    <span key={`${r.from}>${r.to}`} className="block">
                      {roleText(r.from, r.to)}
                    </span>
                  ))}
                  {u.roles.length > 3 && <span className="block text-muted">+{u.roles.length - 3}</span>}
                </td>
                <td className="whitespace-nowrap py-2 pl-2 pr-5 text-right font-semibold tabular text-ink">{u.lot.amount_som != null ? fmtSom(u.lot.amount_som) : "—"}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-6 py-8 text-center text-muted">
                  {tr("Tanlangan davrda lot yo‘q.")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </GlassCard>
  );
}

function FirmList({
  firms,
  raw,
  cobid,
  masked,
  selected,
  onSelect,
  className,
}: {
  firms: RingFirm[];
  raw: Map<string, { name: string; lots_out: number; lots_in: number }>;
  cobid: boolean;
  masked: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  className?: string;
}) {
  return (
    <ul className={cx("grid grid-cols-1 gap-x-4 gap-y-0.5 text-[13px] text-ink-2", className)}>
      {firms.map((f) => {
        const r = raw.get(f.id);
        const on = selected === f.id;
        return (
          <li key={f.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(on ? null : f.id)}
              className={cx("flex min-h-10 w-full min-w-0 items-center gap-2 rounded-lg px-1.5 text-left hover:bg-white/70", on && "bg-primary-soft")}
              title={masked ? f.name : r ? clean(r.name) : f.name}
            >
              <LetterBadge l={f.letter} />
              <span className="min-w-0 flex-1 truncate" lang="uz">
                {f.name}
              </span>
              {r && (
                <span className="shrink-0 text-[12px] text-muted tabular">
                  {cobid ? `yutgan ${r.lots_out} · yutqazgan ${r.lots_in}` : `berdi ${r.lots_out} · oldi ${r.lots_in}`}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function LetterBadge({ l }: { l?: string }) {
  return <span className="inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary-soft px-1 text-[11px] font-bold text-primary">{l ?? "—"}</span>;
}

function YearRange({ min, max, value, onChange }: { min: number; max: number; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const pct = (v: number) => ((v - min) / (max - min || 1)) * 100;
  return (
    <div className="mt-1 flex items-center gap-3" role="group" aria-label={tr("Davrni tanlash")}>
      <span className="w-10 text-[14px] font-semibold text-ink tabular">{value[0]}</span>
      <div className="dual-range relative h-8 flex-1">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#dfe6f3]" />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-primary" style={{ left: `${pct(value[0])}%`, right: `${100 - pct(value[1])}%` }} />
        <input type="range" min={min} max={max} step={1} value={value[0]} aria-label={tr("Boshlanish yili")} onChange={(e) => onChange([Math.min(Number(e.target.value), value[1]), value[1]])} />
        <input type="range" min={min} max={max} step={1} value={value[1]} aria-label={tr("Tugash yili")} onChange={(e) => onChange([value[0], Math.max(Number(e.target.value), value[0])])} />
      </div>
      <span className="w-10 text-right text-[14px] font-semibold text-ink tabular">{value[1]}</span>
    </div>
  );
}
