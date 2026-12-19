import type { Family } from "../types";
import { FAMILY } from "../lib/risk";
import { fmtInt } from "../lib/format";
import { cx } from "./ui";
import { tr } from "../lib/i18n";

export interface DonutSlice {
  family: Family;
  count: number;
}

/** Donut of today's queue by primary signal family (reference: screen2-navbat-v7 / v9). */
export function QueueDonut({
  slices,
  total,
  active,
  onPick,
}: {
  slices: DonutSlice[];
  total: number;
  active?: Family | "";
  onPick?: (f: Family) => void;
}) {
  const size = 168;
  const stroke = 15;
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const sum = slices.reduce((a, s) => a + s.count, 0);
  const gap = sum > 0 && slices.filter((s) => s.count > 0).length > 1 ? 3 : 0;
  let acc = 0;

  return (
    <div>
      <div className="relative mx-auto" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Navbat: ${total} ta lot, asosiy signal turlari bo‘yicha`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e8edf6" strokeWidth={stroke} />
          {sum > 0 &&
            slices.map((s) => {
              if (s.count <= 0) return null;
              const len = (s.count / sum) * C;
              const dash = Math.max(0.5, len - gap);
              const off = -acc;
              acc += len;
              return (
                <circle
                  key={s.family}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={FAMILY[s.family].color}
                  strokeWidth={active && active !== s.family ? stroke - 5 : stroke}
                  strokeOpacity={active && active !== s.family ? 0.35 : 1}
                  strokeDasharray={`${dash} ${C - dash}`}
                  strokeDashoffset={off}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                  style={{ transition: "stroke-opacity .2s, stroke-width .2s" }}
                />
              );
            })}
        </svg>
        <div className="pointer-events-none absolute inset-[26px] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.95)_0%,rgba(231,238,255,0.6)_60%,rgba(231,238,255,0)_100%)] shadow-[0_0_30px_rgba(31,90,224,0.12)]" aria-hidden />
        <div className="absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="font-display text-[34px] font-extrabold leading-none text-ink tabular">{fmtInt(total)}</div>
            <div className="mt-1 text-[13px] font-medium text-ink-2">{tr("ta ochiq ish")}</div>
          </div>
        </div>
      </div>

      <ul className="mt-5 flex flex-col gap-1">
        {slices.map((s) => {
          const pct = sum ? Math.round((s.count / sum) * 100) : 0;
          return (
            <li key={s.family}>
              <button
                type="button"
                onClick={() => onPick?.(s.family)}
                aria-pressed={active === s.family}
                className={cx(
                  "grid w-full grid-cols-[auto_1fr_auto_auto] items-center gap-x-3 rounded-xl px-2 py-1.5 text-left text-[14px] hover:bg-white/70",
                  active === s.family && "bg-white/80",
                )}
              >
                <span className="size-3 rounded-full" style={{ background: FAMILY[s.family].color }} aria-hidden />
                <span className="font-medium text-ink-2">{FAMILY[s.family].label}</span>
                <span className="tabular text-ink-2">{fmtInt(s.count)} ta</span>
                <span className="w-10 text-right font-semibold tabular text-ink">{pct}%</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
