import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { getQueue, peekQueue } from "../api";
import { useAsync } from "../lib/useAsync";
import type { Family, QueueItem } from "../types";
import { FAMILIES, FAMILY } from "../lib/risk";
import { REGIONS, regionShort } from "../lib/regions";
import { fmtInt } from "../lib/format";
import { Button, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { byPlan, decisionOf, PLAN_MIN, PlanList, QueueList, STATUS_META, STATUS_ORDER, statusOf, viewedLots, type CaseStatus } from "../components/QueueRows";
import { QueueDonut } from "../components/QueueDonut";
import { AgentGlyph } from "../components/AgentChip";
import { MethodologyDialog } from "../components/MethodologyDialog";
import { IconArrowRight, IconChevronDown, IconFlag, IconX } from "../components/Icons";
import { tr } from "../lib/i18n";

const AMOUNTS: { id: string; label: string; test: (n: number) => boolean }[] = [
  { id: "lt100m", label: "100 mln gacha", test: (n) => n < 1e8 },
  { id: "100m-500m", label: "100–500 mln", test: (n) => n >= 1e8 && n < 5e8 },
  { id: "500m-1b", label: "500 mln – 1 mlrd", test: (n) => n >= 5e8 && n < 1e9 },
  { id: "gt1b", label: "1 mlrd dan ortiq", test: (n) => n >= 1e9 },
];

const norm = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ`']/g, "'");

function matchesQuery(q: QueueItem, query: string) {
  if (!query) return true;
  const hay = norm(
    [q.title, q.customer, q.lot_id, String(q.trade_id), q.region_name ?? "", regionShort(q.region, q.region_name), q.sector ?? "", ...(q.batch_lot_ids ?? [])].join(" "),
  );
  return norm(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t));
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  const active = value !== "";
  return (
    <label className="relative shrink-0">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cx(
          "h-10 max-w-[12.5rem] cursor-pointer appearance-none truncate rounded-full border pl-4 pr-9 text-[14px] font-semibold shadow-[inset_0_1px_0_#fff,0_4px_14px_-10px_rgba(25,45,110,0.4)] backdrop-blur-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          active ? "border-primary/30 bg-primary-soft text-primary" : "border-white/90 bg-white/75 text-ink-2 hover:bg-white",
        )}
      >
        <option value="">{label}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <IconChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
    </label>
  );
}

export default function Queue() {
  const { apiRole: role } = useRole();
  const [params, setParams] = useSearchParams();
  const [methodOpen, setMethodOpen] = useState(false);
  const region = params.get("region") ?? "";
  const sector = params.get("sector") ?? "";
  const family = (params.get("family") ?? "") as Family | "";
  const fromCommission = params.get("from_commission") === "1";
  const amount = params.get("summa") ?? "";
  const query = params.get("q") ?? "";
  const customer = params.get("customer") ?? "";
  const holat = (params.get("holat") ?? "") as CaseStatus | "";
  // "Ko‘rilmoqda": lots opened on the lot page (this browser); read once per visit
  const [viewed] = useState(viewedLots);

  const filters = { region: region || null, sector: sector || null, family: family || null, from_commission: fromCommission };
  const all = useAsync(() => getQueue(role), [role], () => peekQueue(role));
  const list = useAsync(() => getQueue(role, filters), [role, region, sector, family, fromCommission], () => peekQueue(role, filters));

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const clearAll = () => setParams(new URLSearchParams(), { replace: true });

  const sectors = useMemo(
    () => Array.from(new Set((all.data ?? []).map((q) => q.sector).filter((s): s is string => !!s))).sort((a, b) => a.localeCompare(b)),
    [all.data],
  );

  const items = useMemo(() => {
    const amt = AMOUNTS.find((a) => a.id === amount);
    return (list.data ?? []).filter((q) => (!amt || amt.test(q.amount_som)) && matchesQuery(q, query) && (!customer || norm(q.customer).includes(norm(customer))));
  }, [list.data, amount, query, customer]);

  const isInspector = role === "inspector";
  const anyFilter = !!(region || sector || family || fromCommission || amount || query || customer || (isInspector && holat));
  const statusCount = useMemo(() => {
    const c: Record<CaseStatus, number> = { new: 0, viewing: 0, info_request: 0, investigate: 0, dismiss: 0 };
    items.forEach((q) => c[statusOf(q, viewed)]++);
    return c;
  }, [items, viewed]);
  const shownItems = useMemo(() => (isInspector && holat ? items.filter((q) => statusOf(q, viewed) === holat) : items), [items, isInspector, holat, viewed]);
  const plan = useMemo(() => shownItems.filter((q) => (q.points_total ?? 0) >= PLAN_MIN).sort(byPlan), [shownItems]);
  const rest = useMemo(() => shownItems.filter((q) => (q.points_total ?? 0) < PLAN_MIN).sort(byPlan), [shownItems]);
  const visibleFamilies = useMemo(() => FAMILIES.filter((f) => isInspector || f !== "boglanish"), [isInspector]);

  // Donut follows the active filters; each lot counted once by its primary (strongest) signal family.
  const slices = useMemo(() => {
    const c: Record<Family, number> = { narx: 0, ishtirok: 0, vaqt: 0, boglanish: 0 };
    items.forEach((q) => {
      const dec = decisionOf(q);
      if (dec && dec !== "info_request") return; // donut counts open cases only (info request keeps the case open)
      const f = q.signals[0]?.family;
      if (f) c[f]++;
    });
    return visibleFamilies.map((f) => ({ family: f, count: c[f] }));
  }, [items, visibleFamilies]);
  const totalAll = slices.reduce((t, s) => t + s.count, 0);

  return (
    <div className={cx("grid grid-cols-1 gap-5 xl:gap-6", isInspector && "lg:grid-cols-[minmax(0,1fr)_300px]")}>
      <div className="min-w-0">
        <header className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h1 className="font-display text-[26px] font-extrabold tracking-[-0.02em] text-ink sm:text-[30px]" data-testid="plan-title">
              {isInspector ? (
                <>
                  {tr("Bugungi reja")}: {list.data ? <span className="tabular">{fmtInt(plan.length)}</span> : "…"} {tr("ta")}
                </>
              ) : (
                <>
                  {tr("Lotlarim")}
                  {list.data && <> · {fmtInt(items.length)} ta lot</>}
                </>
              )}
            </h1>
            {isInspector && (
              <Link
                to="/agent"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#7c5cf0]/25 bg-white/80 px-3 text-[13.5px] font-semibold text-[#4b2fb8] hover:bg-white"
                title={tr("Risk AI agent: NeoTech")}
              >
                <AgentGlyph size={14} /> {tr("Agent jurnali")} <IconArrowRight size={14} />
              </Link>
            )}
          </div>
          <p className="text-[15.5px] text-ink-2">
            {isInspector
              ? list.data
                ? tr("20 va undan ko‘p ball olgan lotlar · navbatda jami {n} ta lot · shartnoma tuzilgunga qadar ko‘rib chiqing", { n: fmtInt(items.length) })
                : tr("Shartnoma tuzilgunga qadar ko‘rib chiqing")
              : tr("Ovoz berishdan oldin ishtirokchilar haqidagi ochiq faktlar")}
          </p>
        </header>

        {/* Filters (all state lives in the URL query) */}
        <div
          className="no-scrollbar -mx-4 mt-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
          role="group"
          aria-label={tr("Filtrlar")}
        >
          <Select label={tr("Viloyat")} value={region} onChange={(v) => set("region", v)} options={REGIONS.map((r) => ({ value: r.code, label: r.short }))} />
          <Select label={tr("Soha")} value={sector} onChange={(v) => set("sector", v)} options={sectors.map((s) => ({ value: s, label: s }))} />
          <Select label={tr("Summa")} value={amount} onChange={(v) => set("summa", v)} options={AMOUNTS.map((a) => ({ value: a.id, label: a.label }))} />
          {isInspector && <Select label={tr("Signal turi")} value={family} onChange={(v) => set("family", v)} options={visibleFamilies.map((f) => ({ value: f, label: FAMILY[f].label }))} />}
          {isInspector && (
            <button
              type="button"
              aria-pressed={fromCommission}
              onClick={() => set("from_commission", fromCommission ? null : "1")}
              className={cx(
                "inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold shadow-[inset_0_1px_0_#fff,0_4px_14px_-10px_rgba(25,45,110,0.4)] backdrop-blur-xl",
                fromCommission ? "border-primary bg-primary text-white" : "border-white/90 bg-white/75 text-ink-2 hover:bg-white",
              )}
            >
              <IconFlag size={15} /> {tr("Faqat komissiyadan")}
            </button>
          )}
          {anyFilter && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[14px] font-semibold text-primary hover:bg-white/60"
            >
              <IconX size={15} /> {tr("Tozalash")}
            </button>
          )}
        </div>
        {(query || customer) && (
          <div className="mt-3 text-[14px] text-ink-2">
            {query && (
              <>
                {tr("Qidiruv:")} <b>“{query}”</b>{" "}
              </>
            )}
            {customer && (
              <>
                {tr("Buyurtmachi:")} <b>{customer}</b>
              </>
            )}
          </div>
        )}

        {/* case status: Yangi → Ko‘rilmoqda → Ma’lumot so‘raldi / Tekshiruvga yuborildi / Yopildi (inspector) */}
        {isInspector && list.data && (
          <div className="no-scrollbar -mx-4 mt-3 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label={tr("Holat bo‘yicha filtr")}>
            <span className="mr-0.5 shrink-0 text-[12.5px] font-semibold uppercase tracking-wide text-muted">{tr("Holat")}</span>
            <StatusChip on={!holat} onClick={() => set("holat", null)} label={tr("Hammasi")} n={items.length} />
            {STATUS_ORDER.map((k, i) => (
              <span key={k} className="flex shrink-0 items-center gap-1.5">
                {(i === 1 || i === 2) && (
                  <span aria-hidden className="text-[13px] text-faint">
                    →
                  </span>
                )}
                {i > 2 && (
                  <span aria-hidden className="text-[13px] text-faint">
                    /
                  </span>
                )}
                <StatusChip on={holat === k} onClick={() => set("holat", holat === k ? null : k)} label={tr(STATUS_META[k].label)} n={statusCount[k]} cls={STATUS_META[k].cls} />
              </span>
            ))}
          </div>
        )}

        <div className="mt-4">
          {list.loading && !list.data ? (
            <GlassCard className="p-4">
              <SkeletonRows n={5} h={76} />
            </GlassCard>
          ) : list.error && !list.data ? (
            <GlassCard>
              <ErrorState message={list.error.message} onRetry={list.reload} />
            </GlassCard>
          ) : shownItems.length > 0 ? (
            isInspector ? (
              <PlanList plan={plan} rest={rest} viewed={viewed} />
            ) : (
              <QueueList items={items} />
            )
          ) : (
            <GlassCard>
              <EmptyState
                title={tr("Bu filtrlar bo‘yicha lot topilmadi")}
                hint={tr("Filtrlarni o‘zgartiring yoki tozalang. Qolgan lotlar kuzatuvda turadi.")}
                action={
                  anyFilter ? (
                    <Button variant="secondary" onClick={clearAll}>
                      {tr("Filtrlarni tozalash")}
                    </Button>
                  ) : undefined
                }
              />
            </GlassCard>
          )}
        </div>
      </div>

      {/* Side panel */}
      {isInspector && (
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <GlassCard className="p-5">
          <h2 className="font-display text-[18px] font-bold leading-snug tracking-[-0.01em] text-ink">
            {isInspector ? "Navbat signal turlari bo‘yicha" : tr("Lotlarim fakt turlari bo‘yicha")}
          </h2>
          <p className="mt-0.5 text-[12.5px] text-muted">{tr("har lot asosiy signali bo‘yicha sanaladi")}</p>
          <div className="mt-4">
            {list.loading && !list.data ? (
              <div className="skeleton mx-auto size-[168px] !rounded-full" />
            ) : (
              <QueueDonut slices={slices} total={totalAll} active={family} onPick={(f) => set("family", family === f ? null : f)} />
            )}
          </div>
          <button
            type="button"
            onClick={() => setMethodOpen(true)}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-[14px] font-semibold text-primary hover:bg-white/70"
          >
            {tr("Qanday hisoblanadi?")} <IconArrowRight size={16} />
          </button>
        </GlassCard>
      </aside>
      )}

      <MethodologyDialog open={methodOpen} onClose={() => setMethodOpen(false)} />
    </div>
  );
}

function StatusChip({ on, onClick, label, n, cls }: { on: boolean; onClick: () => void; label: string; n: number; cls?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cx(
        "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-colors",
        on ? "bg-ink text-white" : cls ? `${cls} hover:brightness-[0.97]` : "bg-white/80 text-ink-2 hover:bg-white",
      )}
    >
      {label}
      <span className={cx("tabular text-[12px]", on ? "text-white/70" : "opacity-70")}>
        {n} {tr("ta")}
      </span>
    </button>
  );
}
