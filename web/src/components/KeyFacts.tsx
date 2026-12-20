// Three facts from /api/eda that survived the Tahlil page removal. Only blocks with real data are shown.
import { Link } from "react-router";
import { getEda } from "../api";
import { useAsync } from "../lib/useAsync";
import { fmtDec, fmtInt } from "../lib/format";
import { tr } from "../lib/i18n";
import { cx, GlassCard } from "./ui";
import { IconArrowRight, IconChart, IconInfo } from "./Icons";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rowsOf = (sec: unknown, key = "rows"): Obj[] => (isObj(sec) && Array.isArray(sec[key]) ? (sec[key] as unknown[]).filter(isObj) : []);

function Fact({ title, children, foot, className }: { title: string; children: React.ReactNode; foot: React.ReactNode; className?: string }) {
  return (
    <div className={cx("flex min-w-0 flex-col rounded-2xl border border-white bg-white/70 p-4", className)}>
      <h3 className="font-display text-[16px] font-bold leading-snug text-ink">{title}</h3>
      <div className="mt-3 flex-1">{children}</div>
      <p className="mt-3 text-[13px] leading-snug text-ink-2" lang="uz">
        {foot}
      </p>
    </div>
  );
}

/** Bars: median price drop by number of bidders. */
function CompetitionBars({ rows }: { rows: { n: string; drop: number }[] }) {
  const max = Math.max(0.0001, ...rows.map((r) => r.drop));
  return (
    <div className="flex h-[120px] items-end gap-1.5" role="img" aria-label={tr("Ishtirokchilar soni bo‘yicha narx pasayishi")}>
      {rows.map((r) => {
        const low = r.n === "1" || r.n === "2";
        return (
          <div key={r.n} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <span className="text-[11px] font-bold tabular text-ink-2">{fmtDec(r.drop * 100, r.drop < 0.1 ? 1 : 0)}%</span>
            <span className="w-full rounded-t-md" style={{ height: `${Math.max(4, (r.drop / max) * 78)}px`, background: low ? "var(--risk-med)" : "#8fb0ff" }} />
            <span className="text-[11.5px] tabular text-muted">{r.n}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Histogram around the 25 000 BHM threshold. */
function Bunching({ bins, threshold }: { bins: { from: number; to: number; count: number }[]; threshold: number }) {
  const max = Math.max(1, ...bins.map((b) => b.count));
  return (
    <div className="relative" role="img" aria-label={tr("25 000 BHM chegarasi atrofidagi lotlar soni")}>
      <div className="flex h-[104px] items-end gap-[3px]">
        {bins.map((b) => {
          const below = b.to <= threshold;
          return <span key={b.from} className="min-w-0 flex-1 rounded-t-[4px]" style={{ height: `${Math.max(3, (b.count / max) * 100)}%`, background: below ? "var(--risk-med)" : "#8fb0ff" }} title={`${fmtInt(b.from)}–${fmtInt(b.to)} BHM: ${b.count} lot`} />;
        })}
      </div>
      <div className="mt-1 flex justify-between text-[11.5px] tabular text-muted">
        <span>{fmtInt(bins[0].from)}</span>
        <span className="font-bold text-ink">{fmtInt(threshold)} BHM</span>
        <span>{fmtInt(bins[bins.length - 1].to)}</span>
      </div>
    </div>
  );
}

export function KeyFactsSection({ onMethod }: { onMethod: () => void }) {
  const { data } = useAsync(() => getEda(), []);
  if (!data) return null; // optional section: nothing (not an empty block) while loading or when /api/eda is absent
  const comp = rowsOf(data.competition_curve)
    .map((r) => ({ n: String(r.n ?? ""), drop: num(r.median_drop) }))
    .filter((r): r is { n: string; drop: number } => !!r.n && r.drop !== null);
  const bun = isObj(data.bunching) ? data.bunching : undefined;
  const threshold = num(bun?.threshold_bhm);
  const bins = rowsOf(bun, "bins")
    .map((b) => ({ from: num(b.from), to: num(b.to), count: num(b.count) }))
    .filter((b): b is { from: number; to: number; count: number } => b.from !== null && b.to !== null && b.count !== null);
  const below = num(bun?.below_2pct);
  const above = num(bun?.above_2pct);
  const rc = isObj(data.refusal_chains) ? data.refusal_chains : undefined;
  const rcLots = num(rc?.lots);

  const lowDrop = comp.find((r) => r.n === "2")?.drop;
  const fourPlus = comp.filter((r) => /^\d+\+?$/.test(r.n) && parseInt(r.n, 10) >= 4);
  const showComp = comp.length >= 3;
  const showBun = threshold !== null && bins.length >= 4;
  const showRc = rcLots !== null;
  if (!showComp && !showBun && !showRc) return null;

  return (
    <section id="faktlar" aria-labelledby="facts-title" className="order-6 scroll-mt-6">
      <GlassCard className="p-4 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="facts-title" className="flex items-center gap-2.5 font-display text-[20px] font-bold tracking-[-0.01em] text-ink">
              <IconChart size={22} className="text-primary" /> {tr("Ma’lumotdagi asosiy faktlar")}
            </h2>
            <p className="text-[13.5px] text-ink-2">{tr("86 851 lot bo‘yicha. Bu umumiy qonuniyat, alohida firma haqida xulosa emas.")}</p>
          </div>
          <button type="button" onClick={onMethod} className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start rounded-full border border-white bg-white/80 px-4 text-[14px] font-semibold text-primary hover:bg-white">
            <IconInfo size={16} /> {tr("Qanday hisoblanadi?")}
          </button>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {showComp && (
            <Fact
              title={tr("Raqobat narxni tushiradi")}
              foot={
                lowDrop !== undefined && fourPlus.length
                  ? `2 ishtirokchida narx o‘rtacha ${fmtDec(lowDrop * 100, 1)}% tushadi, 4 va undan ko‘pda ${fmtDec(Math.min(...fourPlus.map((r) => r.drop)) * 100, 0)}–${fmtDec(Math.max(...fourPlus.map((r) => r.drop)) * 100, 0)}%.`
                  : tr("Ishtirokchi qancha ko‘p bo‘lsa, narx shuncha tushadi.")
              }
            >
              <CompetitionBars rows={comp} />
              <p className="mt-1 text-center text-[11.5px] text-muted">{tr("ishtirokchilar soni")}</p>
            </Fact>
          )}
          {showBun && (
            <Fact
              title={tr("Chegaradan sal pastda to‘planish")}
              foot={
                below !== null && above !== null
                  ? `25 000 BHM chegarasidan 2% pastda ${fmtInt(below)} ta, 2% yuqorida ${fmtInt(above)} ta lot. Xaridni bo‘lib, chegaradan pastga tushirishga shubha.`
                  : tr("Chegaradan sal pastda lotlar ko‘p.")
              }
            >
              <Bunching bins={bins} threshold={threshold!} />
            </Fact>
          )}
          {showRc && (
            <Fact
              title={tr("Lotni bir-biriga uzatish")}
              foot={
                <>
                  {tr("G‘olib rad etadi, lot 2-o‘rindagi firmaga o‘tadi. Takrorlansa — tekshirishga arziydi.")}{" "}
                  <Link to="/tarmoq?view=halqalar" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
                    {tr("Juftliklar to‘plamini ko‘rish")} <IconArrowRight size={14} />
                  </Link>
                </>
              }
            >
              <dl className="grid grid-cols-3 gap-2 text-center">
                {[
                  [rcLots, tr("lotda rad etish")],
                  [num(rc?.repeated_pairs), tr("takroriy juftlik")],
                  [num(rc?.cycles), tr("yopiq zanjir")],
                ].map(([v, l]) => (
                  <div key={String(l)} className="flex flex-col-reverse rounded-xl bg-[#f3f6fc] px-1 py-3">
                    <dt className="mt-1 text-[12px] leading-tight text-ink-2">{l}</dt>
                    <dd className="font-display text-[24px] font-extrabold leading-none tabular text-ink">{v !== null ? fmtInt(v as number) : "—"}</dd>
                  </div>
                ))}
              </dl>
            </Fact>
          )}
        </div>
      </GlassCard>
    </section>
  );
}
