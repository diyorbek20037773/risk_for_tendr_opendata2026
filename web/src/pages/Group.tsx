import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { getGroup, NotFoundError } from "../api";
import { useAsync } from "../lib/useAsync";
import type { GroupDetail, GroupEdge } from "../types";
import { clean, fmtDateDots, fmtInt, fmtSom, uz } from "../lib/format";
import { regionShort } from "../lib/regions";
import { ButtonLink, cx, EmptyState, ErrorState, FamilyGlyph, GlassCard, SkeletonRows } from "../components/ui";
import { GroupRing, type RingFirm } from "../components/GroupRing";
import { IconArrowLeft, IconArrowRight, IconChart, IconCoins, IconCycle, IconDoc, IconUsers, IconX } from "../components/Icons";
import { FAMILY } from "../lib/risk";
import { tr } from "../lib/i18n";
import { getMask, maskName, registerFirms } from "../lib/mask";

export const KIND_LABEL: Record<string, string> = {
  get refusal() {
    return tr("Rad etish zanjiri");
  },
  get always_loser() {
    return tr("Doim yutqazadigan juftlik");
  },
  get rotation() {
    return tr("Navbat bilan yutish");
  },
  get community() {
    return tr("Jamoa");
  },
};

const isMasked = (name: string) => /^YTT-/i.test(name.trim());

/** Short display name for public company names; masked YTT names become "Firma A". */
export function firmLabel(name: string, letter: string) {
  if (isMasked(name)) return `Firma ${letter}`;
  return clean(name).replace(/^["“«]+|["”»]+$/g, "").replace(/\s+(MCHJ|XK|QK|ICHK|AJ|DUK)$/i, "").replace(/"/g, "") || name;
}

export default function GroupPage() {
  const { groupId = "" } = useParams();
  const { role } = useRole();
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
      <div className="grid gap-5 lg:grid-cols-[420px_1fr]">
        <SkeletonRows n={2} h={260} />
        <div className="skeleton h-[520px] !rounded-[22px]" />
      </div>
    );
  if (error && !data)
    return error instanceof NotFoundError ? (
      <GlassCard className="mx-auto max-w-lg">
        <EmptyState title={tr("Guruh topilmadi")} action={<ButtonLink to="/tarmoq?view=halqalar">{tr("Halqalarga qaytish")}</ButtonLink>} />
      </GlassCard>
    ) : (
      <GlassCard>
        <ErrorState message={error.message} onRetry={reload} />
      </GlassCard>
    );
  return data ? <GroupView g={data} /> : null;
}

function GroupView({ g }: { g: GroupDetail }) {
  const years = useMemo(() => {
    const ys = g.lots.map((l) => Number(l.date?.slice(0, 4))).filter((y) => y > 2000);
    return ys.length ? [Math.min(...ys), Math.max(...ys)] : [2024, 2026];
  }, [g.lots]);
  const [range, setRange] = useState<[number, number]>([years[0], years[1]]);
  const [selected, setSelected] = useState<string | null>(null);

  // letters by activity (most lots handled first)
  const firms: RingFirm[] = useMemo(() => {
    // ring order: follow the longest closed cycle, then attach the rest next to their strongest neighbour
    const idOf = new Map(g.firms.map((f) => [f.name, f.id]));
    const longest = [...g.cycles].sort((a, b) => b.length - a.length)[0] ?? [];
    const order: string[] = longest.map((n) => idOf.get(n)).filter((x): x is string => !!x);
    const w = (a: string, b: string) => g.edges.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a)).reduce((t, e) => t + e.lots, 0);
    const rest = g.firms.map((f) => f.id).filter((id) => !order.includes(id));
    for (const id of rest) {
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
    const sorted = order.map((id) => g.firms.find((f) => f.id === id)!).filter(Boolean);
    return sorted.map((f, i) => {
      const letter = String.fromCharCode(65 + (i % 26));
      const label = getMask() ? `Firma ${letter}` : firmLabel(f.name, letter);
      return { id: f.id, name: getMask() ? label : f.name, letter, label, short: getMask() ? label : isMasked(f.name) ? f.name : label };
    });
  }, [g.firms]);
  registerFirms(firms.map((f) => [g.firms.find((x) => x.id === f.id)?.name ?? "", `Firma ${f.letter}`] as [string, string]));
  const byName = useMemo(() => new Map(g.firms.map((f) => [f.name, f.id])), [g.firms]);
  const byId = useMemo(() => new Map(firms.map((f) => [f.id, f])), [firms]);

  const lotDate = useMemo(() => new Map(g.lots.map((l) => [l.lot_id, l.date])), [g.lots]);
  const inRange = (date: string | null | undefined) => {
    const y = Number(date?.slice(0, 4));
    return !y || (y >= range[0] && y <= range[1]);
  };
  const full = range[0] === years[0] && range[1] === years[1];

  const edges: GroupEdge[] = useMemo(
    () =>
      g.edges
        .map((e) => {
          if (full) return e;
          const ids = e.lot_ids.filter((id) => inRange(lotDate.get(id)));
          const amt = g.lots.filter((l) => ids.includes(l.lot_id)).reduce((s, l) => s + (l.amount_som ?? 0), 0);
          return { ...e, lot_ids: ids, lots: ids.length, amount_som: amt };
        })
        .filter((e) => e.lots > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g, range, full],
  );
  const cycles = useMemo(() => g.cycles.map((c) => c.map((n) => byName.get(n) ?? "")).filter((c) => c.every(Boolean)), [g.cycles, byName]);

  const lots = useMemo(
    () =>
      g.lots
        .filter((l) => inRange(l.date))
        .filter((l) => !selected || byName.get(l.from_name ?? "") === selected || byName.get(l.to_name ?? "") === selected)
        .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [g.lots, range, selected, byName],
  );
  const rangeLots = g.lots.filter((l) => inRange(l.date));
  const total = full ? g.total_amount_som : rangeLots.reduce((s, l) => s + (l.amount_som ?? 0), 0);
  const nLots = full ? g.n_lots : rangeLots.length;
  const reciprocalPairs = new Set(g.edges.filter((e) => e.reciprocal).map((e) => [e.from, e.to].sort().join("|"))).size;
  const customers = Array.from(new Set(g.lots.map((l) => clean(l.customer)).filter(Boolean)));
  const place = [g.regions.map((r) => regionShort(r)).join(", "), customers.length === 1 ? customers[0] : null].filter(Boolean).join(", ");
  const shortName = (name: string | null) => {
    if (!name) return "—";
    const f = byId.get(byName.get(name) ?? "");
    const base = f ? f.label : getMask() ? maskName(name) : firmLabel(name, "?");
    return base.length > 10 ? `${base.slice(0, 9)}…` : base;
  };
  /** Full name for tooltips; respects Demo niqobi. */
  const fullName = (name: string | null) => {
    if (!name) return "—";
    if (!getMask()) return name;
    return byId.get(byName.get(name) ?? "")?.name ?? maskName(name);
  };

  return (
    <div className="flex flex-col gap-5">
      <Link to="/tarmoq?view=halqalar" className="inline-flex w-fit items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline">
        <IconArrowLeft size={16} /> {tr("Tarmoq · Halqalar")}
      </Link>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,430px)_minmax(0,1fr)]">
        {/* left column */}
        <div className="flex min-w-0 flex-col gap-5 lg:order-1">
          <GlassCard className="p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-primary shadow-[0_4px_12px_-6px_rgba(25,45,110,0.35)]">
                <IconUsers size={22} />
              </span>
              <div className="min-w-0">
                <h1 className="font-display text-[22px] font-extrabold leading-tight tracking-[-0.01em] text-ink">
                  Guruh {g.group_id}
                  {place && (
                    <span className="line-clamp-2 text-[17px] font-semibold text-ink-2" title={place}>
                      {place}
                    </span>
                  )}
                </h1>
                <span className="mt-1.5 inline-flex rounded-full bg-primary-soft px-2.5 py-0.5 text-[12.5px] font-semibold text-primary">{KIND_LABEL[g.kind] ?? g.kind}</span>
              </div>
            </div>
            <ul className="mt-4 divide-y divide-white/80 border-t border-white/80">
              <Stat icon={<IconArrowRight size={18} />} big={fmtInt(nLots)} text={g.kind === "always_loser" ? "ta lotda birga qatnashgan" : "ta lot bir-biriga uzatilgan"} />
              <Stat icon={<IconCycle size={18} />} big={fmtInt(g.cycles.length)} text={`ta yopiq halqa · ${reciprocalPairs} ta ikki tomonlama`} />
              <Stat icon={<IconCoins size={18} />} big={fmtSom(total)} text="jami" prefix />
            </ul>
            {years[1] > years[0] && <YearRange min={years[0]} max={years[1]} value={range} onChange={setRange} />}
            <p className="mt-4 text-[13.5px] leading-relaxed text-ink-2">{uz(g.explanation)}</p>
            <p className="mt-1 text-[13px] text-muted">{uz(g.note)}</p>
          </GlassCard>

          <GlassCard className="min-w-0 overflow-hidden p-0">
            <div className="flex flex-wrap items-center gap-2 px-5 pb-2 pt-4 sm:px-6">
              <IconDoc size={20} className="text-primary" />
              <h2 className="font-display text-[17px] font-bold text-ink">Halqadagi lotlar ({fmtInt(lots.length)} ta)</h2>
              <span className="ml-auto rounded-full bg-white/80 px-2.5 py-0.5 text-[12px] font-semibold text-ink-2">{tr("Signal, ayblov emas")}</span>
            </div>
            {selected && (
              <div className="px-5 pb-2 sm:px-6">
                <button type="button" onClick={() => setSelected(null)} className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-2.5 py-1 text-[12.5px] font-semibold text-primary">
                  {byId.get(selected)?.letter} · {byId.get(selected)?.label} <IconX size={13} />
                </button>
              </div>
            )}
            <div className="relative">
            <p className="px-5 pb-1 text-[12.5px] text-muted sm:hidden">{tr("← jadvalni suring →")}</p>
            <div className="pointer-events-none absolute inset-y-0 right-0 z-20 w-8 bg-gradient-to-l from-white/90 to-transparent sm:hidden" aria-hidden />
            <div className="max-h-[520px] overflow-auto overscroll-x-contain">
              <table className="w-full min-w-[520px] text-left text-[13.5px]">
                <thead className="sticky top-0 z-10 bg-[#eef2fa]/95 text-[12px] text-muted backdrop-blur">
                  <tr>
                    <th className="py-2 pl-5 pr-2 font-semibold sm:pl-6">#</th>
                    <th className="px-2 py-2 font-semibold">{tr("Sana")}</th>
                    <th className="px-2 py-2 font-semibold">{tr("Lot nomi")}</th>
                    <th className="px-2 py-2 font-semibold">{tr("Uzatish")}</th>
                    <th className="py-2 pl-2 pr-5 text-right font-semibold sm:pr-6">{tr("Summa")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/80">
                  {lots.map((l, i) => (
                    <tr key={`${l.lot_id}-${i}`} className="hover:bg-white/60">
                      <td className="py-2 pl-5 pr-2 text-muted tabular sm:pl-6">{i + 1}</td>
                      <td className="whitespace-nowrap px-2 py-2 tabular text-ink-2">{fmtDateDots(l.date)}</td>
                      <td className="max-w-[140px] px-2 py-2">
                        <Link to={`/lot/${l.lot_id}`} className="line-clamp-2 font-semibold text-ink hover:text-primary" title={clean(l.title)}>
                          {clean(l.title) || `Lot ${l.lot_id}`}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-ink-2" title={`${fullName(l.from_name)} → ${fullName(l.to_name)}`}>
                        {shortName(l.from_name)} → {shortName(l.to_name)}
                      </td>
                      <td className="whitespace-nowrap py-2 pl-2 pr-5 text-right font-semibold tabular text-ink sm:pr-6">{l.amount_som !== null ? fmtSom(l.amount_som) : "—"}</td>
                    </tr>
                  ))}
                  {lots.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-8 text-center text-muted">
                        {tr("Tanlangan oraliqda lot yo‘q.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            </div>
          </GlassCard>
        </div>

        {/* right: ring */}
        <div className="flex min-w-0 flex-col gap-5 lg:order-2">
          <GlassCard className="p-3 sm:p-5">
            <GroupRing firms={firms} edges={edges} cycles={cycles} kind={g.kind} selected={selected} onSelect={setSelected} />
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 px-2 text-[12px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-[3px] w-6 rounded-full bg-[#2f6bff]" /> {g.kind === "always_loser" ? "yutgan → yutqazgan" : "rad etdi → zahira g‘olibga o‘tdi"}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-[3px] w-6 rounded-full bg-coral" /> {tr("ikki tomonlama")}
              </span>
              <span>chiziq qalinligi = lotlar soni · firmani bosing: lotlar filtrlanadi</span>
            </div>
            <ul className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 border-t border-white/80 px-2 pt-3 text-[12.5px] text-ink-2 sm:grid-cols-2">
              {firms.map((f) => {
                const raw = g.firms.find((x) => x.id === f.id)!;
                return (
                  <li key={f.id} className="flex min-w-0 items-center gap-2">
                    <LetterBadge l={f.letter} />
                    <span className="truncate" title={f.name}>
                      {isMasked(f.name) ? f.name : <span lang="uz">{clean(f.name)}</span>}
                    </span>
                    <span className="ml-auto shrink-0 text-muted tabular">
                      ↑{raw.lots_out} ↓{raw.lots_in}
                    </span>
                  </li>
                );
              })}
            </ul>
          </GlassCard>

          <GlassCard className="grid grid-cols-2 items-center gap-3 p-4 sm:p-5 lg:grid-cols-[auto_repeat(4,minmax(0,1fr))]">
            <div className="col-span-2 flex items-center gap-2 lg:col-span-1 lg:pr-3">
              <IconChart size={20} className="text-primary" />
              <span className="font-display text-[14.5px] font-bold leading-tight text-ink">
                {tr("Signal oilalari")}
                <br className="hidden lg:block" /> <span className="font-medium text-ink-2">{tr("(guruh bo‘yicha)")}</span>
              </span>
            </div>
            <FamTile f="ishtirok" value={`${fmtInt(g.edges.length)} ta yo‘nalish`} on />
            <FamTile f="narx" value="lot sahifasida" />
            <FamTile f="vaqt" value="lot sahifasida" />
            <FamTile f="boglanish" value="ulanish kerak" dashed />
          </GlassCard>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, big, text, prefix }: { icon: React.ReactNode; big: string; text: string; prefix?: boolean }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-primary shadow-sm">{icon}</span>
      <span className="text-[15.5px] text-ink">
        {prefix ? (
          <>
            {tr("Jami:")} <b className="font-display text-[19px] font-extrabold">{big}</b>
          </>
        ) : (
          <>
            <b className="font-display text-[19px] font-extrabold">{big}</b> {text}
          </>
        )}
      </span>
    </li>
  );
}

function LetterBadge({ l }: { l?: string }) {
  return <span className="inline-grid size-5 place-items-center rounded-full bg-primary-soft text-[11px] font-bold text-primary">{l ?? "—"}</span>;
}

function FamTile({ f, value, on, dashed }: { f: "narx" | "ishtirok" | "vaqt" | "boglanish"; value: string; on?: boolean; dashed?: boolean }) {
  return (
    <div className={cx("flex min-w-0 items-center gap-2.5 rounded-2xl px-2 py-1.5", dashed && "border border-dashed border-[#c3cfe6]")}>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white shadow-sm" style={{ color: dashed ? "#8a95b0" : FAMILY[f].color }}>
        <FamilyGlyph family={f} size={18} />
      </span>
      <span className="min-w-0">
        <span className={cx("block text-[13.5px] font-bold", dashed ? "text-muted" : "text-ink")}>{FAMILY[f].label}</span>
        <span className={cx("block truncate text-[12px]", on ? "font-semibold text-[#1d47b8]" : "text-muted")}>{value}</span>
      </span>
    </div>
  );
}

function YearRange({ min, max, value, onChange }: { min: number; max: number; value: [number, number]; onChange: (v: [number, number]) => void }) {
  const pct = (v: number) => ((v - min) / (max - min || 1)) * 100;
  return (
    <div className="mt-4 flex items-center gap-3" role="group" aria-label={tr("Yillar oralig‘i")}>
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
