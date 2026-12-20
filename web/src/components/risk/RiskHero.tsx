import { fmtDateDots } from "../../lib/format";
import { tr } from "../../lib/i18n";
import { IconShield } from "../Icons";
import type { RisksResponse } from "./riskApi";

/** Slim hero: title, data date, "signal, not accusation"; method-validation numbers live in the methodology dialog. */

export function RiskHero({ data, onMethod }: { data: RisksResponse | null; loading: boolean; onMethod?: () => void }) {
  const s = data?.summary;
  const asOf = s?.data_as_of ?? s?.orginfo_as_of ?? null;
  return (
    <section aria-labelledby="risk-hero" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5 px-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="risk-hero" className="font-display text-[22px] font-bold tracking-[-0.025em] text-ink sm:text-[30px]">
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

      {onMethod && (
        <button type="button" onClick={onMethod} className="w-fit px-1 text-[13px] font-semibold text-accent hover:underline">
          {tr("Usul qanchalik ishonchli?")} →
        </button>
      )}
    </section>
  );
}
