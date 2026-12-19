import { useEffect, useRef, useState } from "react";
import { dayLabel, type MapDay } from "./mapData";
import { getLang, tr } from "../../lib/i18n";
import { fmtInt } from "../../lib/format";

const STEP_MS = 1500;
const HOLD_LAST_MS = 3200;

/** Steps through the real days of the active window. Reduced motion: no autoplay, starts on today. */
export function useReplay(days: MapDay[], reduced: boolean, paused: boolean) {
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(!reduced);
  const n = days.length;
  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      setIdx(Math.max(0, n - 1));
    }
  }, [reduced, n]);
  useEffect(() => {
    if (!playing || paused || n < 2) return;
    const t = window.setTimeout(() => setIdx((i) => (i + 1) % n), idx === n - 1 ? HOLD_LAST_MS : STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, paused, idx, n]);
  return { idx: Math.min(idx, Math.max(0, n - 1)), setIdx, playing, setPlaying };
}

export interface FlashFeat {
  code: string;
  anchor: [number, number];
}

/** One flash: fades in and out once on mount (Web Animations API — no CSS keyframes needed). */
function Flash({ children, reduced, peak }: { children: React.ReactNode; reduced: boolean; peak: number }) {
  const ref = useRef<SVGGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced || !el.animate) return;
    const a = el.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: peak, offset: 0.18 },
        { opacity: peak * 0.7, offset: 0.55 },
        { opacity: 0, offset: 1 },
      ],
      { duration: 1400, easing: "ease-out", fill: "forwards" },
    );
    return () => a.cancel();
  }, [reduced, peak]);
  return (
    <g ref={ref} opacity={reduced ? peak * 0.8 : 0}>
      {children}
    </g>
  );
}

/** Region flashes for one replay day: brightness = new protocols that day; coral outline = some carry a risk signal. */
export function ReplayFlashes({ day, feats, P, k, reduced }: { day: MapDay | undefined; feats: FlashFeat[]; P: (s: string) => string; k: number; reduced: boolean }) {
  if (!day) return null;
  const max = Math.max(1, ...Object.values(day.regions).map((v) => v[0]));
  return (
    <g pointerEvents="none" data-map-replay={day.date}>
      {feats.map((f) => {
        const v = day.regions[f.code];
        if (!v || v[0] <= 0) return null;
        const [n, sig] = v;
        const peak = 0.3 + 0.55 * Math.sqrt(n / max);
        const [x, y] = f.anchor;
        const fs = 12 * Math.max(0.85, k);
        return (
          <g key={`${day.date}-${f.code}`}>
            <Flash reduced={reduced} peak={peak}>
              <use href={`#${P(f.code)}`} fill="#fff" />
              {sig > 0 && <use href={`#${P(f.code)}`} fill="none" stroke="#ef5d4c" strokeWidth={2.2} strokeOpacity=".85" />}
            </Flash>
            <Flash reduced={reduced} peak={1}>
              <text
                x={x}
                y={y - 30 * Math.max(0.8, k)}
                textAnchor="middle"
                fontSize={fs}
                fontWeight={800}
                fill={sig > 0 ? "#b2392b" : "#1f4fc4"}
                stroke="#fff"
                strokeWidth={3}
                paintOrder="stroke"
                style={{ fontFamily: "var(--font-display)" }}
              >
                +{n}
              </text>
            </Flash>
          </g>
        );
      })}
    </g>
  );
}

/** Date ticker with a play/pause button and one bar per day (height = new protocols that day; click to jump). */
export function ReplayTicker({
  days,
  idx,
  playing,
  onToggle,
  onPick,
  windowDays,
  className = "",
}: {
  days: MapDay[];
  idx: number;
  playing: boolean;
  onToggle: () => void;
  onPick: (i: number) => void;
  windowDays: number;
  className?: string;
}) {
  if (!days.length) return null;
  const ru = getLang() === "ru";
  const d = days[idx];
  const max = Math.max(1, ...days.map((x) => x.protocols));
  return (
    <div className={`glass-strong rounded-2xl px-3 py-2 text-ink ${className}`} data-map-ticker>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-label={playing ? tr("To‘xtatish") : tr("Qayta ko‘rsatish")}
          aria-pressed={playing}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-white shadow-[0_4px_10px_-3px_rgba(31,91,240,0.6)] hover:brightness-110"
        >
          {playing ? (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
              <rect x="2" y="1.5" width="3" height="9" rx="1" fill="currentColor" />
              <rect x="7" y="1.5" width="3" height="9" rx="1" fill="currentColor" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
              <path d="M3 1.6 L10.4 6 L3 10.4 Z" fill="currentColor" />
            </svg>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11.5px] font-medium text-muted">{tr("So‘nggi {n} kun qayta ko‘rinishi", { n: windowDays })}</div>
          <div className="tabular truncate text-[13.5px] font-bold leading-tight" aria-live="off" title={d.unknown_region ? tr("{n} tasining viloyati aniqlanmagan", { n: d.unknown_region }) : undefined}>
            {dayLabel(d.date, ru)} ·{" "}
            {d.protocols > 0 ? (
              <>
                {fmtInt(d.protocols)} {tr("bayonnoma")}
                {d.signals > 0 && (
                  <>
                    {" "}
                    · <span className="text-coral">{fmtInt(d.signals)} {tr("signalli")}</span>
                  </>
                )}
              </>
            ) : (
              <span className="font-medium text-muted">{tr("bayonnoma yo‘q")}</span>
            )}
          </div>
        </div>
      </div>
      <div className="mt-1.5 flex h-6 items-end gap-[3px]" role="group" aria-label={tr("Kunlar")}>
        {days.map((x, i) => (
          <button
            key={x.date}
            type="button"
            onClick={() => onPick(i)}
            aria-label={`${dayLabel(x.date, ru)}: ${x.protocols} ${tr("bayonnoma")}, ${x.signals} ${tr("signalli")}`}
            aria-current={i === idx ? "true" : undefined}
            className="group relative flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={`block w-full rounded-[2px] transition-colors ${i === idx ? "bg-primary" : i < idx ? "bg-primary/35" : "bg-[#c9d3e6]"} group-hover:bg-primary/70`}
              style={{ height: x.protocols ? `${Math.max(10, (x.protocols / max) * 100)}%` : "2px" }}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
