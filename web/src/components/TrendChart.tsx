import { useState } from "react";
import type { Family, TrendPoint } from "../types";
import { FAMILIES, FAMILY } from "../lib/risk";
import { fmtPct, monthLong, monthShort } from "../lib/format";
import { useElementWidth } from "../lib/useAsync";
import { tr } from "../lib/i18n";
import { smoothPath } from "./ui";

function niceMax(v: number) {
  const steps = [0.1, 0.2, 0.25, 0.4, 0.5, 0.6, 0.75, 0.8, 1];
  return steps.find((s) => s >= v * 1.08) ?? 1;
}

export function TrendChart({ data, height = 150 }: { data: TrendPoint[]; height?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const [hidden, setHidden] = useState<Set<Family>>(new Set());

  const max = niceMax(Math.max(0.05, ...data.flatMap((d) => FAMILIES.map((f) => d[f]))));
  const padL = 46;
  const padR = 14;
  const padT = 10;
  const padB = 26;
  const iw = Math.max(10, width - padL - padR);
  const ih = height - padT - padB;
  const x = (i: number) => padL + (data.length > 1 ? (i / (data.length - 1)) * iw : iw / 2);
  const y = (v: number) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const narrow = width < 560;

  const toggle = (f: Family) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(f)) n.delete(f);
      else if (n.size < FAMILIES.length - 1) n.add(f);
      return n;
    });

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center gap-x-1 gap-y-1" role="group" aria-label={tr("Signal oilalari (yoqish / o‘chirish)")}>
        {FAMILIES.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={!hidden.has(f)}
            onClick={() => toggle(f)}
            className="flex items-center gap-2 rounded-full px-2.5 py-1 text-[13px] font-medium text-ink-2 transition-opacity hover:bg-white/70 aria-[pressed=false]:opacity-40"
          >
            <span className="inline-block h-[3px] w-3.5 rounded-full" style={{ background: FAMILY[f].color }} aria-hidden />
            {FAMILY[f].label}
          </button>
        ))}
      </div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && data.length > 0 && (
          <svg width={width} height={height} className="block overflow-visible" role="img" aria-label="Signallar dinamikasi: so‘nggi 12 oyda har bir oiladagi signal yongan lotlar ulushi">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#d5ddeb" : "#e3e9f4"} strokeDasharray={t === 0 ? undefined : "2 5"} />
                <text x={padL - 10} y={y(t) + 4} textAnchor="end" fontSize="11.5" fill="#5b6888" className="tabular">
                  {fmtPct(t, 0)}
                </text>
              </g>
            ))}
            {data.map((d, i) =>
              narrow && (data.length - 1 - i) % 2 === 1 ? null : (
                <text key={d.month} x={x(i)} y={height - 6} textAnchor="middle" fontSize="11.5" fill="#4b5878">
                  {monthShort(d.month)}
                </text>
              ),
            )}
            {hi !== null && <line x1={x(hi)} x2={x(hi)} y1={padT} y2={padT + ih} stroke="#0b4aa8" strokeOpacity=".22" strokeWidth="1" strokeDasharray="3 3" />}
            {FAMILIES.filter((f) => !hidden.has(f)).map((f) => {
              const pts = data.map((d, i) => [x(i), y(d[f])]);
              const line = smoothPath(pts);
              const area = `${line} L${x(data.length - 1).toFixed(1)},${padT + ih} L${x(0).toFixed(1)},${padT + ih} Z`;
              return (
                <g key={f}>
                  <defs>
                    <linearGradient id={`tc-${f}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor={FAMILY[f].color} stopOpacity=".12" />
                      <stop offset="1" stopColor={FAMILY[f].color} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={area} fill={`url(#tc-${f})`} />
                  <path d={line} fill="none" stroke={FAMILY[f].color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                  {/* points only on hover: the resting chart stays a clean curve */}
                  {hi !== null && data[hi] && <circle cx={x(hi)} cy={y(data[hi][f])} r={4} fill="#fff" stroke={FAMILY[f].color} strokeWidth="2" />}
                  {data.length === 1 && <circle cx={x(0)} cy={y(data[0][f])} r={3.5} fill="#fff" stroke={FAMILY[f].color} strokeWidth="2" />}
                </g>
              );
            })}
            {data.map((d, i) => (
              <rect
                key={d.month}
                x={x(i) - iw / (data.length - 1 || 1) / 2}
                y={padT}
                width={iw / (data.length - 1 || 1)}
                height={ih}
                fill="transparent"
                onMouseEnter={() => setHi(i)}
                onMouseLeave={() => setHi(null)}
              />
            ))}
          </svg>
        )}
        {hi !== null && data[hi] && (
          <div
            className="glass-strong pointer-events-none absolute z-10 w-44 px-3 py-2 text-[12.5px] text-ink"
            style={{ left: Math.min(Math.max(0, x(hi) + 12), width - 180), top: 0 }}
            role="tooltip"
          >
            <div className="mb-1 font-semibold capitalize">{monthLong(data[hi].month)}</div>
            {FAMILIES.map((f) => (
              <div key={f} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: FAMILY[f].color }} />
                  {FAMILY[f].label}
                </span>
                <b className="tabular">{fmtPct(data[hi][f])}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
