import { Link } from "react-router";
import { getOverview, getQueue } from "../api";
import { useAsync } from "../lib/useAsync";
import type { QueueItem } from "../types";
import { clean, fmtDateDots, fmtInt } from "../lib/format";
import { EmptyState, ErrorState, GlassCard, KpiCard, SkeletonRows } from "../components/ui";
import { IconArrowRight, IconCalendar, IconCoins, IconDoc, IconInfo, IconSend, IconUsers } from "../components/Icons";
import { tr } from "../lib/i18n";
import { TeamSection } from "../components/TeamSection";

function Glyph({ children }: { children: React.ReactNode }) {
  return <span className="grid size-12 place-items-center rounded-full bg-gradient-to-b from-[#e8efff] to-[#d4e1ff] text-primary shadow-[inset_0_1px_0_#fff]">{children}</span>;
}

/** Most common buyer among the commission's lots (demo data mixes several buyers). */
function buyerOf(items: QueueItem[]): string | null {
  const c = new Map<string, number>();
  items.forEach((q) => {
    const k = clean(q.customer);
    if (k) c.set(k, (c.get(k) ?? 0) + 1);
  });
  const top = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] / Math.max(1, items.length) >= 0.5 ? top[0] : null;
}

const factsOf = (q: QueueItem) => q.facts_count ?? (Array.isArray(q.facts) ? q.facts.length : q.signals.length);

function FactChip({ n }: { n: number }) {
  return n > 0 ? (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-primary-soft px-3 py-1 text-[13px] font-semibold text-[#1d47b8]">
      <IconInfo size={15} /> Diqqat: {n} ta fakt
    </span>
  ) : (
    <span className="inline-flex items-center whitespace-nowrap rounded-full bg-[#eef1f7] px-3 py-1 text-[13px] font-semibold text-muted">{tr("Fakt yo‘q")}</span>
  );
}

/** Commission home (screen7): neutral blue only, no scores, facts only. */
export function CommissionHome() {
  const ov = useAsync(() => getOverview("commission"), []);
  const q = useAsync(() => getQueue("commission"), []);
  const items = q.data ?? [];
  const buyer = buyerOf(items);
  const k = ov.data?.kpis;
  const today = ov.data?.data_as_of?.slice(0, 10);
  const todayCount = today ? items.filter((i) => i.protocol_date?.slice(0, 10) === today).length : null;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-white/90 text-primary shadow-[0_8px_20px_-10px_rgba(25,45,110,0.4)] sm:size-16">
          <IconUsers size={30} />
        </span>
        <div className="min-w-0">
          <h1 className="font-display text-[28px] font-extrabold tracking-[-0.02em] text-ink sm:text-[36px]">{tr("Xush kelibsiz")}</h1>
          <p className="truncate text-[15.5px] text-ink-2 sm:text-[18px]">
            {buyer ?? tr("Buyurtmachi")} · xarid komissiyasi
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 xl:gap-5">
        <KpiCard icon={<Glyph><IconDoc size={24} /></Glyph>} title={tr("Ovozni kutayotgan lotlar")} value={k ? fmtInt(k.queue_size) : q.data ? fmtInt(items.length) : "—"} sparkColor="#3f7bff" loading={ov.loading && q.loading} />
        <KpiCard
          icon={<Glyph><IconCalendar size={24} /></Glyph>}
          title={tr("Bugun bayonnoma")}
          value={todayCount !== null ? fmtInt(todayCount) : "—"}
          sub={today ? fmtDateDots(today) : undefined}
          sparkColor="#3f7bff"
          loading={ov.loading && !ov.data}
        />
        <KpiCard icon={<Glyph><IconSend size={22} /></Glyph>} title={tr("Qo‘mitaga yuborilgan xabarlar")} value={k ? fmtInt(k.commission_reports) : "—"} sparkColor="#3f7bff" loading={ov.loading && !ov.data} />
      </div>

      <div className="glass flex items-start gap-3 !rounded-[18px] !border-[#d7e3ff] px-5 py-4" style={{ background: "linear-gradient(180deg, rgba(232,239,255,0.92), rgba(221,232,255,0.85))" }}>
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-primary text-white">
          <IconInfo size={18} />
        </span>
        <p className="text-[15px] font-semibold leading-relaxed text-[#1d47b8] sm:text-[16px]">
          {tr("Tizim g‘olibni belgilamaydi va hech kimni ayblamaydi. U faqat bayonnomadagi ochiq faktlarni tushunarli qilib ko‘rsatadi.")}
        </p>
      </div>

      <GlassCard className="overflow-hidden p-0">
        <h2 className="flex items-center gap-3 px-5 pb-3 pt-5 font-display text-[20px] font-extrabold text-ink sm:px-6 sm:text-[24px]">
          <IconCoins size={26} className="text-primary" /> Ovozni kutayotgan lotlar
          {q.data && <span className="text-[15px] font-semibold text-muted">({fmtInt(items.length)})</span>}
        </h2>
        {q.loading && !q.data ? (
          <div className="px-5 pb-5">
            <SkeletonRows n={4} h={64} />
          </div>
        ) : q.error && !q.data ? (
          <ErrorState message={q.error.message} onRetry={q.reload} />
        ) : items.length === 0 ? (
          <EmptyState title={tr("Ovozni kutayotgan lot yo‘q")} hint={tr("Yangi lot ochilganda shu yerda ko‘rinadi.")} />
        ) : (
          <>
            {/* desktop table */}
            <div className="hidden px-4 pb-4 md:block">
              <table className="w-full text-left text-[14px]">
                <thead className="text-[13px] text-ink-2">
                  <tr className="[&>th]:bg-[#e9effb]/80 [&>th]:py-3 [&>th:first-child]:rounded-l-xl [&>th:last-child]:rounded-r-xl">
                    <th className="w-12 pl-4 font-semibold">#</th>
                    <th className="px-2 font-semibold">{tr("Lot nomi")}</th>
                    <th className="px-2 font-semibold">{tr("Summa")}</th>
                    <th className="px-2 font-semibold">{tr("Ishtirokchi")}</th>
                    <th className="px-2 font-semibold">{tr("Bayonnoma sanasi")}</th>
                    <th className="px-2 font-semibold">{tr("Holat")}</th>
                    <th className="pr-4" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/80">
                  {items.map((it, i) => (
                    <tr key={it.lot_id} className="hover:bg-white/50">
                      <td className="py-3 pl-4">
                        <span className="grid size-8 place-items-center rounded-lg bg-white/90 font-semibold text-ink-2 shadow-sm tabular">{i + 1}</span>
                      </td>
                      <td className="max-w-[300px] px-2 py-3">
                        <div className="line-clamp-1 font-bold text-ink" title={clean(it.title)}>
                          <span lang="uz">{clean(it.title)}</span>
                        </div>
                        <div className="line-clamp-1 text-[12.5px] text-muted" title={clean(it.customer)}>
                          <span lang="uz">{clean(it.customer)}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 font-semibold tabular text-ink">{fmtInt(it.amount_som)} so‘m</td>
                      <td className="whitespace-nowrap px-2 py-3 text-ink-2">{it.n_participants !== undefined ? `${it.n_participants} ta ishtirokchi` : "—"}</td>
                      <td className="whitespace-nowrap px-2 py-3 tabular text-ink-2">{fmtDateDots(it.protocol_date)}</td>
                      <td className="px-2 py-3">
                        <FactChip n={factsOf(it)} />
                      </td>
                      <td className="py-3 pr-4 text-right">
                        <Link to={`/lot/${encodeURIComponent(it.lot_id)}`} className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2a66ff] to-[#1846d1] px-4 text-[14px] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(31,91,240,0.7)]">
                          {tr("Faktlarni ko‘rish")} <IconArrowRight size={16} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* mobile cards */}
            <ul className="divide-y divide-white/80 md:hidden">
              {items.map((it, i) => (
                <li key={it.lot_id} className="px-4 py-4">
                  <div className="flex items-start gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-white/90 text-[13px] font-semibold text-ink-2 shadow-sm">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 font-bold text-ink"><span lang="uz">{clean(it.title)}</span></div>
                      <div className="line-clamp-1 text-[12.5px] text-muted"><span lang="uz">{clean(it.customer)}</span></div>
                      <div className="mt-1 text-[13px] text-ink-2">
                        <b className="tabular text-ink">{fmtInt(it.amount_som)} so‘m</b>
                        {it.n_participants !== undefined && <> · {it.n_participants} ta ishtirokchi</>} · {fmtDateDots(it.protocol_date)}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <FactChip n={factsOf(it)} />
                        <Link to={`/lot/${encodeURIComponent(it.lot_id)}`} className="inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3.5 text-[13.5px] font-semibold text-white">
                          {tr("Faktlar")} <IconArrowRight size={15} />
                        </Link>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </GlassCard>

      <TeamSection />
    </div>
  );
}
