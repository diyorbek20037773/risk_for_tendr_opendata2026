import { fmtDateDots, fmtInt, fmtPct } from "../../lib/format";
import { useReducedMotion } from "../../lib/useAsync";
import { tr } from "../../lib/i18n";
import { IconShield } from "../Icons";
import { RED, useCountUp } from "./meta";
import { RIcon, type RIconKey } from "./RiskIcons";
import type { RisksResponse } from "./riskApi";

/** Slim hero: neutral product line + two method cards (title, one number pair, one plain line). Counts live in tooltips. */

function MethodCard({
  testId,
  icon,
  name,
  line,
  caseShare,
  controlShare,
  checked,
  found,
  hint,
  cases,
  controls,
  loading,
}: {
  testId: string;
  icon: RIconKey;
  name: string;
  line: string;
  caseShare: number;
  controlShare: number;
  checked: number;
  found: number;
  hint: string;
  cases: number;
  controls: number;
  loading: boolean;
}) {
  const reduced = useReducedMotion();
  const a = useCountUp(loading ? null : Math.round(caseShare * 100), reduced);
  const b = useCountUp(loading ? null : Math.round(controlShare * 100), reduced, 900);
  const sample = sampleText(cases, controls);
  const tip = loading ? undefined : `${hint}\n${sample}`;
  return (
    <div data-testid={testId} title={tip} className="glass relative flex min-w-0 items-center gap-4 overflow-hidden px-5 py-4 sm:px-6">
      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-[16px] bg-gradient-to-b from-[#eef3ff] to-[#dbe6ff] text-primary shadow-[inset_0_1px_0_#fff]">
        <RIcon k={icon} size={24} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-display text-[16px] font-bold text-ink">{name}</div>
        {loading ? (
          <div className="skeleton my-1 h-[40px] w-44" />
        ) : (
          <div className="flex items-baseline gap-2.5 font-display font-extrabold tracking-[-0.03em] tabular">
            <span className="text-[38px] leading-[1.05] sm:text-[42px]" style={{ color: RED }}>
              {a}%
            </span>
            <span className="text-[17px] font-bold text-ink-2">vs</span>
            <span className="text-[38px] leading-[1.05] text-ink sm:text-[42px]">{b}%</span>
          </div>
        )}
        <div className="text-[13.5px] text-ink-2">{line}</div>
        {!loading && <div className="mt-0.5 text-[12px] text-muted">{sample}</div>}
        {/* counts for checks/tests: visually hidden, also in the card tooltip */}
        <span className="sr-only">
          <span data-testid={`${testId}-checked`}>{checked}</span> <span data-testid={`${testId}-found`}>{found}</span>
        </span>
      </div>
    </div>
  );
}

/** What the method-card numbers count: the matched case/control sample (data/metrics.json). */
const sampleText = (cases: number, controls: number) => tr("jurnalist holatlari {a} vs oddiy lotlar {b}", { a: fmtInt(cases), b: fmtInt(controls) });

export function RiskHero({ data, loading }: { data: RisksResponse | null; loading: boolean }) {
  const cases = data?.proof.cases ?? 112;
  const controls = data?.proof.controls ?? 96;
  const s = data?.summary;
  const L = data?.ledger;
  const busy = loading && !data;
  const asOf = s?.data_as_of ?? s?.orginfo_as_of ?? null;
  return (
    <section aria-labelledby="risk-hero" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5 px-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="risk-hero" className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-ink sm:text-[24px]">
            {tr("Tenderlarda bog‘liq ishtirokchilarni avtomatik aniqlash")}
          </h1>
          {asOf && (
            <p data-testid="replay-line" className="mt-0.5 text-[12.5px] font-medium text-muted">
              {tr("{d} gacha yig‘ilgan ma’lumot", { d: fmtDateDots(asOf) })} · {tr("qayta o‘ynatish rejimi")}
            </p>
          )}
          <p className="mt-0.5 flex items-center gap-1.5 text-[13.5px] text-ink-2">
            <span className="text-faint">
              <IconShield size={15} />
            </span>
            {tr("Bu ayblov emas — tekshirishga arziydigan signal")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        <MethodCard
          testId="m-registry"
          icon="link"
          name={tr("Bog‘liq firmalar")}
          line={tr("jurnalist topgan lotlarda / oddiy lotlarda")}
          caseShare={data?.proof.case_share ?? 0}
          controlShare={data?.proof.control_share ?? 0}
          checked={s?.lots_checked ?? 0}
          found={s?.lots_with_link ?? 0}
          hint={tr("G‘olib va 2-o‘rindagi firma reestrda bog‘liq: bir manzil, ta’sischi, rahbar, telefon yoki email.")}
          cases={cases}
          controls={controls}
          loading={busy}
        />
        <MethodCard
          testId="m-newpair"
          icon="new"
          name={tr("Yangi juftlik")}
          line={tr("ikkala firmada oldingi g‘alaba qaydi topilmadi")}
          caseShare={L?.new_pair.case_share ?? 0}
          controlShare={L?.new_pair.control_share ?? 0}
          checked={s?.new_pair_checked ?? 0}
          found={s?.new_pair_hits ?? 0}
          hint={tr("2-o‘rindagi firma (g‘olib rad etsa, lot unga o‘tadi) hech yutmagan, g‘olib esa birinchi marta yutyapti.")}
          cases={cases}
          controls={controls}
          loading={busy}
        />
      </div>

      <div className="flex justify-center px-1">
        <span
          className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-full bg-white/70 px-3.5 py-1 text-center text-[13px] font-semibold text-ink-2 shadow-sm"
          title={`${tr("Bog‘liq firmalar yoki yangi juftlik (≥20 ball)")}\n${sampleText(cases, controls)}`}
        >
          <RIcon k="chart" size={14} className="text-faint" />
          <span>{tr("Kamida bitta usul signal bergan")}:</span>
          <span className="whitespace-nowrap">
            <span style={{ color: RED }} className="font-bold tabular" data-testid="combined-case">
              {L ? fmtPct(L.combined.case_share, 1) : "—"}
            </span>{" "}
            vs <span className="font-bold tabular text-ink" data-testid="combined-control">{L ? fmtPct(L.combined.control_share, 1) : "—"}</span>
          </span>
        </span>
      </div>
    </section>
  );
}
