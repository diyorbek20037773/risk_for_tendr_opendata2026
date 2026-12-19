import { fmtInt, fmtPct } from "../../lib/format";
import { tr } from "../../lib/i18n";
import { useMapEvents } from "./mapData";

/**
 * Real counts for one region (same numbers the home map uses): lots in the active window, low-competition share
 * (<= 2 bidders, last 90 days), cases in today's queue, suspicious groups that won there.
 * Drop-in for the region panel: <RegionFacts code={region.code} />.
 */
export function RegionFacts({ code, className = "" }: { code: string; className?: string }) {
  const { data, settled } = useMapEvents();
  const r = data?.regions.find((x) => x.code === code);
  if (!settled) return <div className={`skeleton h-[118px] rounded-xl ${className}`} aria-label={tr("Yuklanmoqda")} />;
  if (!data || !r) return null;
  const cell = "rounded-xl bg-white/75 px-2.5 py-2";
  const dt = "text-[12px] leading-tight text-muted";
  const dd = "font-display text-[18px] font-extrabold text-ink tabular";
  return (
    <dl className={`grid grid-cols-2 gap-2 ${className}`} data-region-facts={code}>
      <div className={cell}>
        <dt className={dt}>{tr("Lotlar ({n} kun)", { n: data.window_days })}</dt>
        <dd className={dd}>{fmtInt(r.window_lots)}</dd>
      </div>
      <div className={cell}>
        <dt className={dt}>{tr("Past raqobat ({n} kun)", { n: data.fill_days })}</dt>
        <dd className={dd} title={tr("{a} lotdan {b} tasida ≤2 ishtirokchi", { a: r.lots_90d, b: r.low_comp_90d })}>
          {r.low_comp_share === null ? "—" : fmtPct(r.low_comp_share)}
        </dd>
      </div>
      <div className={cell}>
        <dt className={dt}>{tr("Bugungi navbatda")}</dt>
        <dd className={dd}>{tr("{n} holat", { n: r.queue_cases })}</dd>
      </div>
      <div className={cell}>
        <dt className={dt}>{tr("Shubhali guruhlar")}</dt>
        <dd className={dd}>{fmtInt(r.rings)}</dd>
      </div>
    </dl>
  );
}
