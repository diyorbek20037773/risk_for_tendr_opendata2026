// "/" — role cabinet. Every role sees only the lots that fall under its own legal mandate, and every finding is
// explained in terms of that mandate:
//   agency     → Korrupsiyaga qarshi kurashish agentligi: manfaatlar to'qnashuvi, affillanganlik, korrupsiya xavfi
//   inspector  → Raqobat qo'mitasi: VM-653 qarorining 25 indikatori (qaysi band buzilgan bo'lishi mumkin)
//   commission → Xarid komissiyasi a'zosi: o'z tashkiloti lotlari, 3 jihat (talablar / affillanganlik / to'qnashuv)
// Backend: lib/roleApi.ts (/api/role/{who}/…).
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ROLE_LABEL, useRole } from "../context/RoleContext";
import type { Role } from "../types";
import {
  getCommissionCustomers,
  getRoleLots,
  getVm653Indicators,
  indicatorStatus,
  WHO,
  type Aspect,
  type CustomerOption,
  type IndicatorStatus,
  type Level,
  type RoleFinding,
  type RoleFunction,
  type RoleItem,
  type RoleLotsResponse,
  type Who,
} from "../lib/roleApi";
import { useAsync } from "../lib/useAsync";
import { clean, fmtDateDots, fmtInt, fmtSom, uz } from "../lib/format";
import { REGIONS } from "../lib/regions";
import { tr } from "../lib/i18n";
import { maskName, useMask } from "../lib/mask";
import { cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { KinshipCheck } from "../components/KinshipCheck";
import {
  IconArrowRight,
  IconBuilding,
  IconCheck,
  IconChevronDown,
  IconDoc,
  IconExternal,
  IconLink,
  IconSearch,
  IconUsers,
  IconX,
} from "../components/Icons";

const PAGE = 30;
const CUST_KEY = "risk.commission.customer";

/* ---------------- static meta ---------------- */

const LEVEL_META: Record<Level, { label: string; bg: string; ink: string; dot: string; bar: string }> = {
  high: { label: "Yuqori xavf", bg: "var(--high-soft)", ink: "var(--high-ink)", dot: "var(--high)", bar: "var(--high)" },
  medium: { label: "O‘rta xavf", bg: "var(--mid-soft)", ink: "var(--mid-ink)", dot: "var(--mid)", bar: "var(--risk-med-bar)" },
  low: { label: "Past xavf", bg: "var(--low-soft)", ink: "var(--low-ink)", dot: "var(--low)", bar: "var(--low)" },
};

const ASPECTS: Aspect[] = ["requirements", "affiliation", "conflict"];
const ASPECT_META: Record<Aspect, { title: string; sub: string; icon: typeof IconDoc }> = {
  requirements: { title: "Talablar", sub: "Raqobatni cheklovchi talablar", icon: IconDoc },
  affiliation: { title: "Affillanganlik", sub: "Ishtirokchilar o‘rtasida", icon: IconLink },
  conflict: { title: "Manfaatlar to‘qnashuvi / tanish-bilishchilik", sub: "Buyurtmachi va ishtirokchi o‘rtasida", icon: IconUsers },
};

const STATUS_META: Record<IndicatorStatus, { label: string; bg: string; ink: string }> = {
  full: { label: "to‘liq", bg: "var(--low-soft)", ink: "var(--low-ink)" },
  partial: { label: "qisman", bg: "var(--mid-soft)", ink: "var(--mid-ink)" },
  integration: { label: "integratsiya", bg: "var(--primary-soft)", ink: "var(--accent)" },
  none: { label: "yo‘q", bg: "var(--surface-soft)", ink: "var(--muted)" },
};

/* ---------------- small pieces ---------------- */


function StatusChip({ status }: { status: IndicatorStatus }) {
  const m = STATUS_META[status];
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-[3px] text-[11.5px] font-semibold leading-none" style={{ background: m.bg, color: m.ink }}>
      {tr(m.label)}
    </span>
  );
}

function readSavedCustomer(): { key: string; name: string } | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(CUST_KEY) ?? "null") as { key?: unknown; name?: unknown } | null;
    return v && typeof v.key === "string" && v.key ? { key: v.key, name: typeof v.name === "string" ? v.name : v.key } : null;
  } catch {
    return null;
  }
}
function saveCustomer(c: { key: string; name: string } | null) {
  try {
    if (c) window.localStorage.setItem(CUST_KEY, JSON.stringify(c));
    else window.localStorage.removeItem(CUST_KEY);
  } catch {
    /* storage unavailable: the choice still lives in the URL */
  }
}

/* ---------------- data loader (first page on filter change, then "Yana ko‘rsatish") ---------------- */

interface Filters {
  q: string;
  region: string;
  fn: string;
  customer: string;
  indicator: number | null;
  level: Level | "all" | "";
}

interface LoadState {
  data: RoleLotsResponse | null;
  items: RoleItem[];
  loading: boolean;
  more: boolean;
  error: Error | null;
  moreError: Error | null;
}

function useRoleLots(who: Who, f: Filters) {
  const [s, setS] = useState<LoadState>({ data: null, items: [], loading: true, more: false, error: null, moreError: null });
  const [tick, setTick] = useState(0);
  const ctlRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    ctlRef.current?.abort();
    ctlRef.current = ctl;
    setS((p) => ({ ...p, loading: true, error: null, moreError: null }));
    getRoleLots(who, { limit: PAGE, offset: 0, q: f.q, region: f.region, function: f.fn, customer: f.customer, indicator: f.indicator, level: f.level }, ctl.signal)
      .then((d) => setS({ data: d, items: d.items ?? [], loading: false, more: false, error: null, moreError: null }))
      .catch((e: unknown) => {
        if (ctl.signal.aborted) return;
        setS((p) => ({ ...p, loading: false, error: e instanceof Error ? e : new Error(String(e)) }));
      });
    return () => ctl.abort();
  }, [who, f.q, f.region, f.fn, f.customer, f.indicator, f.level, tick]);

  const loadMore = useCallback(() => {
    const ctl = ctlRef.current;
    setS((p) => ({ ...p, more: true, moreError: null }));
    getRoleLots(who, { limit: PAGE, offset: s.items.length, q: f.q, region: f.region, function: f.fn, customer: f.customer, indicator: f.indicator, level: f.level || s.data?.level }, ctl?.signal)
      .then((d) =>
        setS((p) => {
          const seen = new Set(p.items.map((i) => i.lot_id));
          return { ...p, more: false, data: { ...d, items: [] }, items: [...p.items, ...(d.items ?? []).filter((i) => !seen.has(i.lot_id))] };
        }),
      )
      .catch((e: unknown) => {
        if (ctl?.signal.aborted) return;
        setS((p) => ({ ...p, more: false, moreError: e instanceof Error ? e : new Error(String(e)) }));
      });
  }, [who, f.q, f.region, f.fn, f.customer, f.indicator, f.level, s.items.length, s.data?.level]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...s, loadMore, reload };
}

/* ---------------- page ---------------- */

export default function RoleCabinet() {
  const { role } = useRole();
  // keyed: a role switch never shows one body's lots inside another body's cabinet
  return <Cabinet key={role} role={role} />;
}

function Cabinet({ role }: { role: Role }) {
  const who = WHO[role];
  const isCommission = who === "commission";
  const isAntimonopoly = who === "antimonopoly";
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const region = params.get("region") ?? "";
  const fn = params.get("function") ?? "";
  const customer = isCommission ? params.get("customer") ?? "" : "";
  const indicator = isAntimonopoly && params.get("indicator") ? Number(params.get("indicator")) : null;
  const [saved, setSaved] = useState(readSavedCustomer);

  const setParam = useCallback(
    (k: string, v: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (v) next.set(k, v);
          else next.delete(k);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  // commission: restore the last chosen organisation when the URL has none
  useEffect(() => {
    if (isCommission && !params.get("customer") && saved) setParam("customer", saved.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const darajaParam = params.get("daraja");
  const level: Level | "all" | "" =
    darajaParam === "high" || darajaParam === "medium" || darajaParam === "low" || darajaParam === "all"
      ? darajaParam
      : params.get("past") === "1"
        ? "all"
        : "";
  const lots = useRoleLots(who, { q, region, fn, customer, indicator, level });
  const data = lots.data;

  // the server filters by indicator; keep the lot list as returned
  const visible = lots.items;

  const pickCustomer = (c: CustomerOption | null) => {
    const v = c ? { key: c.key, name: c.name } : null;
    saveCustomer(v);
    setSaved(v);
    setParam("customer", c?.key ?? null);
  };
  const customerName = customer ? (saved?.key === customer ? saved.name : clean(lots.items[0]?.customer) || customer) : null;

  const anyFilter = !!(q || region || fn || indicator !== null);
  const clearFilters = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams();
        const c = prev.get("customer");
        if (isCommission && c) next.set("customer", c);
        return next;
      },
      { replace: true },
    );

  const firstLoad = lots.loading && !data;

  return (
    <div className="flex flex-col gap-5">
      <Header role={role} data={data} loading={firstLoad} />

      {isCommission && <CustomerBar value={customer} name={customerName} onPick={pickCustomer} />}

      <TriageBar data={data} loading={firstLoad} active={data?.level ?? (level || null)} onPick={(v) => setParam("daraja", v)} />

      {(who === "agency" || who === "commission") && <KinshipCheck who={who} />}

      <FunctionTabs
        role={role}
        functions={data?.functions ?? null}
        loading={firstLoad}
        active={fn}
        onPick={(id) => setParam("function", id === fn ? null : id)}
      />

      <div className={cx(isAntimonopoly && "flex flex-col gap-5 xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start")}>
        {isAntimonopoly && (
          <div className="xl:order-2 xl:sticky xl:top-4">
            <IndicatorPanel selected={indicator} onPick={(n) => setParam("indicator", n === indicator || n === null ? null : String(n))} />
          </div>
        )}

        <GlassCard className="min-w-0 p-4 sm:p-5 xl:order-1">
          <FilterBar q={q} region={region} onQ={(v) => setParam("q", v || null)} onRegion={(v) => setParam("region", v || null)} />

          {(fn || indicator !== null) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {fn && (
                <FilterChip onClear={() => setParam("function", null)}>
                  {data?.functions.find((f) => f.id === fn)?.title ?? fn}
                </FilterChip>
              )}
              {indicator !== null && (
                <FilterChip onClear={() => setParam("indicator", null)}>{tr("VM-653 · {n}-band", { n: indicator })}</FilterChip>
              )}
            </div>
          )}

          <div className="mt-4">
            {firstLoad ? (
              <SkeletonRows n={4} h={190} />
            ) : lots.error && !data ? (
              <ErrorState message={lots.error.message} onRetry={lots.reload} />
            ) : (
              <>
                {lots.error && (
                  <div className="mb-3">
                    <ErrorState message={lots.error.message} onRetry={lots.reload} />
                  </div>
                )}
                <div className={cx("transition-opacity", lots.loading && "pointer-events-none opacity-50")} aria-busy={lots.loading}>
                  {visible.length === 0 ? (
                    <EmptyState
                      title={tr("Bu filtr bo‘yicha lot topilmadi")}
                      hint={tr("Boshqa so‘z bilan qidiring yoki filtrlarni olib tashlang.")}
                      action={
                        anyFilter ? (
                          <button type="button" onClick={clearFilters} className="h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold text-white">
                            {tr("Filtrlarni tozalash")}
                          </button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <>
                      <p className="mb-3 text-[13px] text-muted">
                        {tr("{n} ta lot", { n: fmtInt(data?.total ?? visible.length) })}
                        {data?.level && data.level !== "all" && <> · {tr(TRIAGE_META[data.level].title)}</>}
                      </p>
                      <ul className="flex flex-col gap-3">
                        {visible.map((it) => (
                          <LotCard key={it.lot_id} item={it} who={who} />
                        ))}
                      </ul>
                    </>
                  )}
                  {data && lots.items.length < data.total && (
                    <div className="mt-3">
                      {lots.moreError && <p className="mb-2 text-center text-[13px] text-coral">{lots.moreError.message}</p>}
                      <button
                        type="button"
                        onClick={lots.loadMore}
                        disabled={lots.more}
                        className="glass-tile h-11 w-full rounded-full text-[14px] font-semibold text-primary hover:bg-white disabled:opacity-60"
                      >
                        {lots.more ? tr("Yuklanmoqda…") : `${tr("Yana ko‘rsatish")} (${fmtInt(data.total - lots.items.length)})`}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </GlassCard>
      </div>
      <p className="px-2 text-[11px] text-muted">{tr("Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi.")}</p>
    </div>
  );
}

/* ---------------- triage (svetofor): qizil -> sariq -> yashil ---------------- */

const TRIAGE_META: Record<Level, { title: string; hint: string }> = {
  high: { title: "Shoshilinch", hint: "≥ 40 ball: kuchli dalil (masalan, reestr bog‘lanishi). Avval shulardan boshlang." },
  medium: { title: "Navbatda", hint: "25–39 ball: bir nechta belgi birga uchragan. Qizillardan keyin." },
  low: { title: "Kuzatuvda", hint: "< 25 ball: bitta kuchsiz belgi. Tekshiruv shart emas, kuzatib boriladi." },
};

function TriageBar({
  data,
  loading,
  active,
  onPick,
}: {
  data: RoleLotsResponse | null;
  loading: boolean;
  active: Level | "all" | null;
  onPick: (v: Level | "all") => void;
}) {
  if (loading || !data?.levels) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-[104px] rounded-2xl" />
        ))}
      </div>
    );
  }
  const lv = data.levels;
  const arch = data.levels_archive;
  const all = lv.high + lv.medium + lv.low;
  return (
    <section aria-label={tr("Xavf darajasi bo‘yicha saralash")}>
      <div className="grid grid-cols-3 gap-2 sm:gap-3" role="tablist">
        {(["high", "medium", "low"] as Level[]).map((k) => {
          const m = LEVEL_META[k];
          const t = TRIAGE_META[k];
          const on = active === k;
          const n = lv[k];
          const a = arch?.[k] ?? 0;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={on}
              disabled={n === 0}
              onClick={() => onPick(k)}
              title={tr(t.hint)}
              className={cx(
                "lift relative min-w-0 overflow-hidden rounded-2xl border p-3 pl-4 text-left shadow-[0_14px_34px_-22px_var(--shadow)] backdrop-blur-xl sm:p-4 sm:pl-5",
                on ? "border-[var(--accent)] bg-[var(--surface-hover)] ring-1 ring-[var(--accent)]" : "border-[var(--surface-border)] bg-[var(--surface)]",
                n === 0 ? "cursor-default opacity-50" : !on && "hover:bg-[var(--surface-hover)]",
              )}
            >
              <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: m.bar }} aria-hidden />
              <span className="flex items-center gap-1.5 text-[12px] font-bold sm:gap-2 sm:text-[13px]" style={{ color: m.ink }}>
                <span className="size-2.5 rounded-full" style={{ background: m.dot }} aria-hidden />
                {tr(t.title)}
                <span className="sr-only">{tr(m.label)}</span>
              </span>
              <span className="mt-1 block font-display text-[25px] font-bold leading-none tabular text-ink sm:text-[30px]">{fmtInt(n)}</span>
              {a > 0 && <span className="mt-1 block text-[11px] text-muted" title={tr("shundan {n} tasi arxiv (12 oydan eski)", { n: fmtInt(a) })}>{tr("Arxiv {n}", { n: fmtInt(a) })}</span>}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[11.5px] text-muted">
        {active === "all" ? (
          <button type="button" onClick={() => onPick(lv.high ? "high" : lv.medium ? "medium" : "low")} className="font-semibold text-primary hover:underline">
            {tr("Faqat bitta rangni ko‘rsatish")}
          </button>
        ) : (
          <button type="button" onClick={() => onPick("all")} className="font-semibold text-primary hover:underline">
            {tr("Hammasini ko‘rsatish ({n})", { n: fmtInt(all) })}
          </button>
        )}
      </p>
    </section>
  );
}

/* ---------------- header: body + legal basis ---------------- */

function Header({ role, data, loading }: { role: Role; data: RoleLotsResponse | null; loading: boolean }) {
  const title = role === "agency" ? "Agentlik nazorati" : role === "commission" ? "Xarid komissiyasi" : "Raqobat qo\u02bbmitasi";
  return (
    <GlassCard className="p-4 sm:p-6">
      {loading ? (
        <div className="space-y-3">
          <div className="skeleton h-7 w-56" />
          <div className="skeleton h-4 w-full max-w-md" />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[.14em] text-accent">{tr("Kabinet")} · {ROLE_LABEL[role]}</p>
              <h1 className="mt-1 font-display text-[24px] font-bold leading-tight tracking-[-.02em] text-ink sm:text-[30px]">{tr(title)}</h1>
              
            </div>
            {data?.data_as_of && <span className="text-[11.5px] text-muted">{tr("Ma’lumot holati: {d}", { d: fmtDateDots(data.data_as_of) })}</span>}
          </div>
        </>
      )}
    </GlassCard>
  );
}

/* ---------------- function tabs ---------------- */

function FunctionTabs({ role, functions, loading, active, onPick }: { role: Role; functions: RoleFunction[] | null; loading: boolean; active: string; onPick: (id: string) => void }) {
  if (loading || !functions?.length) return null;
  return <label className="glass-pill inline-flex h-9 max-w-full items-center gap-2 px-3 text-[12px] font-semibold text-ink-2"><span className="sr-only">{tr(role === "commission" ? "Uch jihat" : "Funksiya filtri")}</span><span>{tr("Funksiya")}</span><select value={active} onChange={(e) => onPick(e.target.value)} className="min-w-0 max-w-[190px] bg-transparent text-[12px] font-semibold text-ink outline-none"><option value="">{tr("Hammasi")}</option>{functions.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}</select></label>;
}

/* ---------------- filters ---------------- */

function FilterBar({ q, region, onQ, onRegion }: { q: string; region: string; onQ: (v: string) => void; onRegion: (v: string) => void }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [text, setText] = useState(q);
  const onQRef = useRef(onQ);
  onQRef.current = onQ;
  // keep the box in sync when the URL changes from outside (clear filters, back button)
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    if (text.trim() === q) return;
    const t = window.setTimeout(() => onQRef.current(text.trim()), 400);
    return () => window.clearTimeout(t);
  }, [text, q]);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1">
        <label htmlFor={`rc-q${uid}`} className="mb-1 block text-[13px] font-semibold text-ink-2">
          {tr("Qidirish")}
        </label>
        <div className="relative">
          <IconSearch size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id={`rc-q${uid}`}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onQ(text.trim())}
            placeholder={tr("Lot nomi, buyurtmachi yoki lot raqami")}
            className="h-11 w-full rounded-xl border border-white bg-white/85 pl-10 pr-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            enterKeyHint="search"
          />
        </div>
      </div>
      <div className="sm:w-[230px]">
        <label htmlFor={`rc-r${uid}`} className="mb-1 block text-[13px] font-semibold text-ink-2">
          {tr("Viloyat")}
        </label>
        <select
          id={`rc-r${uid}`}
          value={region}
          onChange={(e) => onRegion(e.target.value)}
          className="h-11 w-full rounded-xl border border-white bg-white/85 px-3 text-[14.5px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <option value="">{tr("Barcha viloyatlar")}</option>
          {REGIONS.map((r) => (
            <option key={r.code} value={r.code}>
              {r.short}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function FilterChip({ children, onClear }: { children: ReactNode; onClear: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary-soft py-1 pl-3 pr-1 text-[13px] font-semibold text-[#1d47b8]">
      <span className="truncate" lang="uz">
        {children}
      </span>
      <button type="button" onClick={onClear} className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-white/70" aria-label={tr("Filtrni olib tashlash")}>
        <IconX size={14} />
      </button>
    </span>
  );
}

/* ---------------- commission: organisation picker ---------------- */

function CustomerBar({ value, name, onPick }: { value: string; name: string | null; onPick: (c: CustomerOption | null) => void }) {
  const [editing, setEditing] = useState(!value);
  useEffect(() => setEditing(!value), [value]);
  return (
    <GlassCard className="p-4 sm:p-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary">
            <IconBuilding size={22} />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-faint">{tr("Tashkilotingiz (buyurtmachi)")}</p>
            {value && name ? (
              <p className="font-display text-[18px] font-bold leading-snug text-ink [overflow-wrap:anywhere]" lang="uz">
                {name}
              </p>
            ) : (
              <p className="text-[14px] leading-snug text-ink-2">{tr("Tashkilot tanlanmagan — barcha buyurtmachilar lotlari ko‘rsatilmoqda. O‘z tashkilotingizni tanlang.")}</p>
            )}
          </div>
        </div>
        {editing ? (
          <CustomerPicker
            onPick={(c) => {
              onPick(c);
              setEditing(false);
            }}
            onCancel={value ? () => setEditing(false) : undefined}
          />
        ) : (
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => setEditing(true)} className="glass-tile h-10 rounded-full px-4 text-[13.5px] font-semibold text-primary hover:bg-white">
              {tr("Tashkilotni o‘zgartirish")}
            </button>
            <button type="button" onClick={() => onPick(null)} className="h-10 rounded-xl px-3 text-[13.5px] font-semibold text-muted hover:bg-white/70" aria-label={tr("Tashkilot tanlovini bekor qilish")}>
              <IconX size={16} />
            </button>
          </div>
        )}
      </div>
    </GlassCard>
  );
}

function CustomerPicker({ onPick, onCancel }: { onPick: (c: CustomerOption) => void; onCancel?: () => void }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const listId = `cust${uid}`;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<CustomerOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    const t = window.setTimeout(() => {
      setBusy(true);
      setErr(null);
      getCommissionCustomers(q, 20, ctl.signal)
        .then((r) => {
          setRes(r);
          setActive(-1);
        })
        .catch((e: unknown) => {
          if (!ctl.signal.aborted) setErr(e instanceof Error ? e.message : String(e));
        })
        .finally(() => {
          if (!ctl.signal.aborted) setBusy(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [q, open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const list = res ?? [];
  return (
    <div ref={boxRef} className="relative w-full lg:w-[440px]">
      <label htmlFor={`${listId}-in`} className="sr-only">
        {tr("Tashkilot nomi yoki STIR")}
      </label>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <IconSearch size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id={`${listId}-in`}
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setActive((a) => Math.min(list.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(-1, a - 1));
              } else if (e.key === "Enter" && active >= 0 && list[active]) {
                e.preventDefault();
                onPick(list[active]);
              }
            }}
            placeholder={tr("Tashkilot nomi yoki STIR")}
            className="h-11 w-full rounded-xl border border-white bg-white/85 pl-10 pr-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </div>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-11 shrink-0 rounded-xl px-3 text-[13.5px] font-semibold text-muted hover:bg-white/70">
            {tr("Bekor qilish")}
          </button>
        )}
      </div>
      {open && (
        <div id={listId} role="listbox" aria-label={tr("Tashkilotlar")} className="glass-strong fade-up absolute inset-x-0 z-30 mt-2 max-h-[55vh] overflow-y-auto p-1.5">
          {busy && !res && <div className="px-3 py-3 text-[14px] text-muted">{tr("Qidirilmoqda…")}</div>}
          {err && <div className="px-3 py-3 text-[14px] text-coral">{err}</div>}
          {res && list.length === 0 && !err && <div className="px-3 py-3 text-[14px] text-muted">{tr("Hech narsa topilmadi")}</div>}
          {list.map((c, i) => (
            <button
              key={c.key}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => onPick(c)}
              className={cx("flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left", i === active ? "bg-primary-soft" : "hover:bg-white")}
            >
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-[#e7eeff] text-primary">
                <IconBuilding size={16} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]" lang="uz">
                  {c.name}
                </span>
                <span className="block text-[12.5px] text-muted">
                  {tr("{n} ta lot", { n: fmtInt(c.n_lots) })}
                  {c.n_flagged > 0 && <> · {tr("{n} tasida signal", { n: fmtInt(c.n_flagged) })}</>}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- antimonopoly: VM-653 indicators ---------------- */

function IndicatorPanel({ selected, onPick }: { selected: number | null; onPick: (n: number | null) => void }) {
  const { data, loading, error, reload } = useAsync(getVm653Indicators, []);
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => (data ?? []).map((r) => ({ ...r, st: indicatorStatus(r.status) })).sort((a, b) => a.n - b.n), [data]);
  const counts = useMemo(() => {
    const m = new Map<IndicatorStatus, number>();
    rows.forEach((r) => m.set(r.st, (m.get(r.st) ?? 0) + 1));
    return m;
  }, [rows]);
  const panelId = useId();
  return (
    <GlassCard className="p-4 sm:p-5 xl:flex xl:max-h-[calc(100dvh-2rem)] xl:flex-col">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panelId} className="flex w-full items-start gap-3 text-left">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
          <IconDoc size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[17px] font-bold text-ink">{tr("VM-653 indikatorlari")}</span>
          <span className="block text-[12.5px] leading-snug text-muted">{tr("Raqobatni cheklashning 25 indikatori: tizim qaysilarini tekshira oladi")}</span>
        </span>
        <IconChevronDown size={20} className={cx("mt-1 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {rows.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(Object.keys(STATUS_META) as IndicatorStatus[]).map((k) =>
            counts.get(k) ? (
              <span key={k} className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[11.5px] font-semibold" style={{ background: STATUS_META[k].bg, color: STATUS_META[k].ink }}>
                {tr(STATUS_META[k].label)}: <b className="tabular">{counts.get(k)}</b>
              </span>
            ) : null,
          )}
        </div>
      )}
      {open && (
        <div id={panelId} className="mt-3 min-h-0 xl:-mr-2 xl:overflow-y-auto xl:pr-2">
          {loading && !data ? (
            <SkeletonRows n={6} h={44} />
          ) : error && !data ? (
            <ErrorState message={error.message} onRetry={reload} />
          ) : (
            <ul className="flex flex-col gap-1.5">
              {rows.map((r) => {
                const on = selected === r.n;
                return (
                  <li key={r.n}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onPick(r.n)}
                      title={r.signals?.length ? `${tr("Signallar")}: ${r.signals.join(", ")}` : undefined}
                      className={cx(
                        "flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        on ? "border-[#9fb9ff] bg-white" : "border-transparent bg-white/60 hover:bg-white",
                      )}
                    >
                      <span className={cx("grid size-7 shrink-0 place-items-center rounded-lg text-[12.5px] font-bold tabular", on ? "bg-primary text-white" : "bg-[#eef2fb] text-ink-2")}>{r.n}</span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink" lang="uz">
                          {r.title}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          <StatusChip status={r.st} />
                          <span className={cx("text-[12px] tabular", r.n_lots > 0 ? "font-semibold text-primary" : "text-muted")}>{tr("{n} ta lot", { n: fmtInt(r.n_lots ?? 0) })}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </GlassCard>
  );
}

/* ---------------- lot card ---------------- */

function findingLabel(f: RoleFinding, who: Who): string {
  if (who === "antimonopoly" && f.indicator !== null && f.indicator !== undefined) return `${tr("VM-653 · {n}-band", { n: f.indicator })}`;
  if (who === "commission" && f.aspect) return tr(ASPECT_META[f.aspect].title);
  return f.function_title;
}

function LotCard({ item, who }: { item: RoleItem; who: Who }) {
  useMask();
  const m = LEVEL_META[item.level] ?? LEVEL_META.low;
  const winner = item.winner ? maskName(clean(item.winner)) : null;
  const reserve = item.reserve ? maskName(clean(item.reserve)) : null;
  const title = clean(item.title) || `Lot ${item.lot_id}`;
  const meta = [clean(item.customer), item.region_name, item.protocol_date ? fmtDateDots(item.protocol_date) : null].filter(Boolean).join(" · ");
  return <li className="relative min-w-0 overflow-hidden rounded-2xl border border-line bg-surface px-3 py-2.5 pl-4 shadow-[0_8px_20px_-16px_var(--shadow)]">
    <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: m.bar }} aria-hidden />
    <Link to={`/lot/${encodeURIComponent(item.lot_id)}`} className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5" aria-label={title}>
      <span className="row-span-2 grid size-9 place-items-center rounded-full text-[13px] font-extrabold tabular" style={{ background: m.bg, color: m.ink }}>{item.score != null ? Math.round(item.score) : "—"}</span>
      <span className="min-w-0 truncate font-display text-[14px] font-bold leading-tight text-ink" title={title} lang="uz">{title}</span>
      <span className="row-span-2 text-right text-[12px] font-bold tabular text-ink">{item.amount_som ? fmtSom(item.amount_som) : "—"}</span>
      <span className="min-w-0 truncate text-[11.5px] text-muted" title={meta}>{meta || `Lot ${item.lot_id}`}</span>
    </Link>
    <details className="ml-[46px] mt-1.5 border-t border-line pt-1.5">
      <summary className="w-fit cursor-pointer text-[11.5px] font-semibold text-primary">{tr("Batafsil")} ↓</summary>
      <div className="mt-2">
        {(winner || reserve) && <p className="mb-2 flex flex-wrap gap-x-3 text-[12px] text-ink-2">{winner && <span><span className="text-muted">{tr("G‘olib")}:</span> <b className="text-ink">{winner}</b></span>}{reserve && <span><span className="text-muted">{tr("2-o‘rin")}:</span> <b className="text-ink">{reserve}</b></span>}</p>}
        {item.findings?.length > 0 && <div className="mb-2 flex flex-wrap gap-1">{item.findings.slice(0, 3).map((f, i) => <span key={f.code + i} className="rounded-full border border-line bg-primary-soft px-2 py-0.5 text-[10.5px] font-medium text-ink-2" title={f.explanation ? uz(f.explanation) : undefined}>{findingLabel(f, who)}</span>)}</div>}
        {who === "commission" ? <AspectFindings findings={item.findings} urgent={item.level === "high"} /> : <FindingList findings={item.findings} who={who} urgent={item.level === "high"} />}
        {item.etender_url && <a href={item.etender_url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex text-[12px] font-semibold text-accent">etender.uzex.uz <IconExternal size={13} className="ml-1" /></a>}
        <Link to={`/lot/${encodeURIComponent(item.lot_id)}`} className="pill-active mt-2 inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11.5px] font-semibold">{tr("Lot sahifasi")} <IconArrowRight size={13} /></Link>
      </div>
    </details>
  </li>;
}

function FindingList({ findings, who, urgent }: { findings: RoleFinding[]; who: Who; urgent: boolean }) {
  if (!findings?.length) return <p className="text-[13px] text-muted">{tr("Bu lotda vakolatingizga oid topilma yo‘q")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {findings.map((f, i) => (
        <li key={`${f.code}-${i}`}>
          <Finding f={f} label={findingLabel(f, who)} sub={who === "antimonopoly" && f.indicator != null ? f.function_title : null} urgent={urgent} />
        </li>
      ))}
    </ul>
  );
}

function AspectFindings({ findings, urgent }: { findings: RoleFinding[]; urgent: boolean }) {
  const by = (a: Aspect) => (findings ?? []).filter((f) => (f.aspect ?? f.function_id) === a);
  return (
    <ul className="flex flex-col gap-2">
      {ASPECTS.map((a) => {
        const list = by(a);
        const meta = ASPECT_META[a];
        const I = meta.icon;
        return (
          <li key={a} className={cx("rounded-xl border p-2.5", list.length ? "border-[#fcd59b] bg-[#fffaf0]" : "border-[#e3e9f4] bg-white/50")}>
            <div className="flex items-start gap-2">
              <span className={cx("grid size-7 shrink-0 place-items-center rounded-lg", list.length ? "bg-[#fff4e0] text-[#b54708]" : "bg-[#e6f8ee] text-[#067647]")}>
                {list.length ? <I size={15} /> : <IconCheck size={15} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-bold leading-snug text-ink">
                  {tr(meta.title)} <span className="font-normal text-muted">· {tr(meta.sub)}</span>
                </p>
                {list.length === 0 && <p className="text-[12.5px] text-muted">{tr("Bu jihat bo‘yicha signal yo‘q")}</p>}
              </div>
            </div>
            {list.length > 0 && (
              <ul className="mt-1.5 flex flex-col gap-2 divide-y divide-[#f5e2bd] sm:pl-9">
                {list.map((f, i) => (
                  <li key={`${f.code}-${i}`} className={cx(i > 0 && "pt-2")}>
                    <Finding f={f} label={null} sub={null} plain urgent={urgent} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Finding({ f, label, sub, plain = false, urgent = true }: { f: RoleFinding; label: string | null; sub: string | null; plain?: boolean; urgent?: boolean }) {
  return (
    <div className={cx("min-w-0", !plain && "rounded-xl border border-[#e3e9f4] bg-white/70 p-3")}>
      {(label || f.title) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {label && <span lang="uz" className="max-w-full rounded-full bg-primary-soft px-2 py-[3px] text-[11.5px] font-bold leading-tight text-[#1d47b8] [overflow-wrap:anywhere]">{label}</span>}
          {sub && <span className="max-w-full text-[11.5px] font-semibold text-muted [overflow-wrap:anywhere]">{sub}</span>}
          {f.title && <span className="min-w-0 text-[13.5px] font-bold leading-snug text-ink [overflow-wrap:anywhere]" lang="uz">{uz(f.title)}</span>}
        </div>
      )}
      {f.explanation && <p className="mt-1.5 text-[14.5px] leading-relaxed text-ink [overflow-wrap:anywhere]" lang="uz">{uz(f.explanation)}</p>}
      {f.evidence?.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[13px] leading-snug text-ink-2 marker:text-faint" lang="uz">
          {f.evidence.map((e, i) => (
            <li key={i} className="[overflow-wrap:anywhere]">
              {uz(e)}
            </li>
          ))}
        </ul>
      )}
      {f.check &&
        (urgent ? (
          <p className="mt-2 rounded-lg bg-[#eef3ff] px-2.5 py-1.5 text-[13px] leading-snug text-ink-2 [overflow-wrap:anywhere]">
            <b className="text-[#1d47b8]">{tr("Nima tekshirish kerak:")}</b> {uz(f.check)}
          </p>
        ) : (
          // sariq / yashil: tekshiruv ko'rsatmasi yig'ilgan — kartada "tekshiring" faqat qizil lotlarda turadi
          <details className="mt-2 text-[13px] leading-snug text-ink-2">
            <summary className="cursor-pointer select-none font-semibold text-muted hover:text-primary">{tr("Kerak bo‘lsa nimani tekshirish mumkin")}</summary>
            <p className="mt-1 rounded-lg bg-[#f4f6fb] px-2.5 py-1.5 [overflow-wrap:anywhere]">{uz(f.check)}</p>
          </details>
        ))}
      {f.legal_ref && <p className="mt-1.5 text-[11.5px] leading-snug text-muted [overflow-wrap:anywhere]">§ {f.legal_ref}</p>}
    </div>
  );
}

