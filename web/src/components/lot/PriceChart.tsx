import { useEffect, useMemo, useState } from "react";
import type { Bid } from "../../types";
import { fmtDec, fmtInt, fmtSom } from "../../lib/format";
import { useElementWidth, useReducedMotion } from "../../lib/useAsync";
import { getMask, maskName } from "../../lib/mask";
import { tr } from "../../lib/i18n";

type Variant = "inspector" | "commission";

const C = {
  navy: "#0f1e45",
  blue: "#1d5cff",
  blueSoft: "#8fb0ff",
  coral: "#f04438",
  grid: "#dfe6f3",
  muted: "#4b5878",
};

const NAME_MAX = 22;
const short = (s: string) => (s.length > NAME_MAX ? `${s.slice(0, NAME_MAX - 1)}…` : s);

/**
 * "Takliflar boshlang'ich narxga nisbatan".
 * - Axis auto-zooms when all bids sit within 1% (e.g. 99,5–100%) and says so.
 * - Labels alternate above / below the axis in lanes with leader lines, so bids 0,1% apart never collide.
 */
export function PriceChart({
  bids,
  letters,
  startAmount,
  variant,
  coverHighlight,
}: {
  bids: Bid[];
  letters: Map<string, string>;
  startAmount: number | null;
  variant: Variant;
  coverHighlight: boolean;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const priced = bids.filter((b) => b.pct_of_start !== null) as (Bid & { pct_of_start: number })[];
  const unpriced = bids.length - priced.length;
  const insp = variant === "inspector";
  const minP = priced.length ? Math.min(...priced.map((b) => b.pct_of_start)) : 0;
  const maxP = priced.length ? Math.max(...priced.map((b) => b.pct_of_start)) : 0;
  const spread = maxP - minP;
  const zoom = priced.length > 1 && spread < 1 && minP > 95 && spread > 0.001;
  // identical offers: same % (to 0,01) → markers spread into lanes
  const tieKey = (p: number) => Math.round(p * 100);
  const ties = new Map<number, number>();
  priced.forEach((b) => ties.set(tieKey(b.pct_of_start), (ties.get(tieKey(b.pct_of_start)) ?? 0) + 1));
  const hasTies = [...ties.values()].some((n) => n > 1);

  const geo = useMemo(() => {
    if (!priced.length || !width) return null;
    let lo: number;
    let hi: number;
    let step: number;
    if (zoom) {
      lo = Math.floor((minP - Math.max(0.1, spread * 0.6)) * 10) / 10;
      lo = Math.min(lo, 99.5);
      hi = Math.max(100, maxP) + 0.05;
      const span = 100 - lo;
      step = span <= 0.6 ? 0.1 : span <= 1.2 ? 0.25 : 0.5;
    } else {
      lo = Math.floor(Math.min(90, minP - 1));
      hi = Math.max(100, maxP) + (maxP > 100 ? 0.6 : 0.35);
      const span = 100 - lo;
      step = span <= 12 ? 2 : span <= 30 ? 5 : 10;
    }
    const ticks: number[] = [];
    for (let t = lo; t <= 100.0001; t += step) ticks.push(Math.round(t * 1000) / 1000);
    if (Math.abs(ticks[ticks.length - 1] - 100) > 1e-6) ticks.push(100);
    const padL = 22;
    const padR = 30;
    const x = (p: number) => padL + ((p - lo) / (hi - lo)) * (width - padL - padR);
    const fs = width < 520 ? 12 : 13;
    const bubbleH = 30;
    const gap = 10;

    const items = priced
      .map((b) => {
        const L = letters.get(b.firm_id) ?? "?";
        const role = insp ? (b.is_winner ? " · g‘olib" : b.is_reserve ? " · 2-o‘rin" : "") : "";
        const digits = zoom ? 2 : 1;
        const text = insp ? `${L} firma${role} · ${fmtDec(b.pct_of_start, digits)}%` : `${L} firma — ${fmtDec(b.pct_of_start, digits)}%`;
        const w = text.length * fs * 0.56 + 22;
        const cover = insp && coverHighlight && !b.is_winner && b.pct_of_start >= 99;
        return { b, text, w, cx: x(b.pct_of_start), cover, side: "up" as "up" | "down", level: 0, lx: 0 };
      })
      .sort((a, b) => a.cx - b.cx);

    // alternate sides (cover bids always above so the callout sits below the axis), then stack per side
    let flip = 0;
    for (const it of items) {
      it.side = it.cover ? "up" : flip++ % 2 === 0 ? "up" : "down";
    }
    const placed: { l: number; r: number; level: number; side: string }[] = [];
    for (const it of items) {
      const lx = Math.min(Math.max(4, it.cx - it.w / 2), width - it.w - 4);
      let level = 0;
      while (placed.some((p) => p.side === it.side && p.level === level && lx < p.r + 6 && lx + it.w > p.l - 6)) level++;
      it.level = level;
      it.lx = lx;
      placed.push({ l: lx, r: lx + it.w, level, side: it.side });
    }
    const upLevels = Math.max(0, ...items.filter((i) => i.side === "up").map((i) => i.level + 1));
    const downLevels = Math.max(0, ...items.filter((i) => i.side === "down").map((i) => i.level + 1));
    const hasCover = items.some((i) => i.cover);
    const topPad = insp ? 30 : 6;
    const axisY = topPad + upLevels * (bubbleH + gap) + 16;
    const tickY = axisY + 22;
    const calloutY = tickY + 22;
    const downStart = (hasCover ? calloutY + 24 : tickY + 14) + 4;
    const height = downStart + downLevels * (bubbleH + gap) + (insp ? 4 : 22);
    const yOf = (it: (typeof items)[number]) => (it.side === "up" ? axisY - 16 - (it.level + 1) * (bubbleH + gap) + gap : downStart + it.level * (bubbleH + gap));
    return { lo, ticks, x, items, axisY, tickY, calloutY, height, bubbleH, topPad, fs, yOf };
  }, [priced, width, letters, insp, coverHighlight, zoom, minP, maxP, spread]);

  const tickDigits = (t: number) => (zoom ? (Number.isInteger(t * 10) ? 1 : 2) : 0);

  return (
    <div ref={ref} className="w-full">
      {(zoom || priced.length > 1) && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
          {priced.length > 1 && (
            <span>
              {tr("Takliflar orasidagi farq:")} <b className="text-ink tabular">{fmtDec(spread, spread < 1 ? 2 : 1)}%</b>
            </span>
          )}
          {hasTies && <span className="rounded-full bg-[#eef1f7] px-2 py-0.5 text-[12.5px] font-semibold text-ink-2">{tr("teng takliflar")}</span>}
          {zoom && geo && (
            <span className="rounded-full bg-[#eef3ff] px-2 py-0.5 text-[12.5px] font-semibold text-[#1d47b8]">
              masshtab: {fmtDec(geo.lo, 1)}–100%
            </span>
          )}
        </div>
      )}
      {geo && (
        <svg width={width} height={geo.height} className="block overflow-visible" role="img" aria-label={`Takliflar boshlang‘ich narxga nisbatan: ${geo.items.map((i) => i.text).join("; ")}`}>
          <defs>
            <filter id="pc-glow" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
            <filter id="pc-shadow" x="-20%" y="-30%" width="140%" height="180%">
              <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#1d2f6b" floodOpacity=".14" />
            </filter>
          </defs>

          {geo.ticks.map((t) => (
            <g key={t}>
              <line x1={geo.x(t)} x2={geo.x(t)} y1={geo.topPad} y2={geo.axisY + 6} stroke={C.grid} strokeDasharray="3 5" />
              <text x={geo.x(t)} y={geo.tickY} textAnchor="middle" fontSize="12.5" fill={t === 100 && !insp ? C.blue : C.muted} fontWeight={t === 100 ? 700 : 500}>
                {fmtDec(t, tickDigits(t))}%
              </text>
            </g>
          ))}

          <line x1={geo.x(geo.lo)} x2={geo.x(100)} y1={geo.axisY} y2={geo.axisY} stroke={insp ? "#c9d5ec" : C.blueSoft} strokeWidth="5" strokeLinecap="round" opacity={insp ? 1 : 0.7} />

          {insp && (
            <g>
              <line x1={geo.x(100)} x2={geo.x(100)} y1={geo.topPad - 6} y2={geo.axisY + 8} stroke={C.navy} strokeWidth="2.5" />
              {(() => {
                const label = `Boshlang‘ich narx${startAmount ? ` · ${fmtSom(startAmount)}` : ""}`;
                const w = label.length * 6.7 + 22;
                const right = Math.min(geo.x(100) + 12, width - 2);
                return (
                  <g transform={`translate(${right - w} ${geo.topPad - 18})`}>
                    <rect x={0} y={-13} width={w} height={24} rx={12} fill={C.navy} />
                    <text x={w / 2} y={4} textAnchor="middle" fontSize="12" fontWeight={700} fill="#fff">
                      {label}
                    </text>
                  </g>
                );
              })()}
            </g>
          )}
          {!insp && (
            <text x={geo.x(100)} y={geo.tickY + 18} textAnchor="middle" fontSize="12.5" fontWeight={700} fill={C.blue}>
              {tr("Boshlang‘ich narx")}
            </text>
          )}

          {geo.items.map((it, i) => {
            const same = geo.items.filter((o) => Math.round(o.b.pct_of_start * 100) === Math.round(it.b.pct_of_start * 100));
            const lane = same.length > 1 ? same.indexOf(it) - (same.length - 1) / 2 : 0;
            const y = geo.axisY + lane * 14;
            const by = geo.yOf(it);
            const winner = it.b.is_winner;
            const dotFill = !insp ? "#fff" : it.cover ? C.coral : winner ? C.blue : "#fff";
            const dotStroke = !insp ? C.blue : it.cover ? "#fff" : winner ? "#fff" : it.b.is_reserve ? C.blue : C.navy;
            const slide = reduced ? 0 : mounted ? 0 : geo.x(geo.lo) - it.cx;
            const up = it.side === "up";
            return (
              <g key={it.b.firm_id} style={{ transform: `translateX(${slide}px)`, transition: reduced ? undefined : `transform 900ms cubic-bezier(.2,.75,.2,1) ${i * 90}ms` }}>
                <line x1={it.cx} x2={Math.min(Math.max(it.cx, it.lx + 12), it.lx + it.w - 12)} y1={up ? y - 9 : y + 9} y2={up ? by + geo.bubbleH : by} stroke={it.cover ? C.coral : insp ? "#9fb2d6" : C.blueSoft} strokeWidth="1.4" />
                <g filter="url(#pc-shadow)">
                  <rect x={it.lx} y={by} width={it.w} height={geo.bubbleH} rx={geo.bubbleH / 2} fill="#fff" fillOpacity=".96" stroke={it.cover ? "#f6b3aa" : "#fff"} />
                </g>
                <text x={it.lx + it.w / 2} y={by + geo.bubbleH / 2 + geo.fs * 0.36} textAnchor="middle" fontSize={geo.fs} fontWeight={700} fill={it.cover ? "#b2392b" : C.navy}>
                  {it.text}
                </text>
                {it.cover && <circle cx={it.cx} cy={y} r="16" fill={C.coral} opacity=".35" filter="url(#pc-glow)" />}
                <circle cx={it.cx} cy={y} r={insp ? 8 : 9} fill={dotFill} stroke={dotStroke} strokeWidth={insp ? 2.5 : 3} />
                {it.cover &&
                  (() => {
                    const label = tr("Bezak taklif belgisi");
                    const w = label.length * 7 + 22;
                    const cx = Math.min(Math.max(it.cx, w / 2 + 4), width - w / 2 - 4);
                    return (
                      <g transform={`translate(${cx} ${geo.calloutY})`}>
                        <path d={`M${it.cx - cx},${y - geo.calloutY + 10} L${it.cx - cx},-12`} stroke={C.coral} strokeWidth="1.6" strokeDasharray="2 3" />
                        <rect x={-w / 2} y={-12} width={w} height={24} rx={12} fill="#feeceb" stroke="#f6b3aa" />
                        <text y={4.5} textAnchor="middle" fontSize="12.5" fontWeight={800} fill="#b2392b">
                          {label}
                        </text>
                      </g>
                    );
                  })()}
              </g>
            );
          })}
        </svg>
      )}

      <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-[13.5px] text-ink-2 sm:grid-cols-2">
        {[...bids]
          .sort((a, b) => (letters.get(a.firm_id) ?? "").localeCompare(letters.get(b.firm_id) ?? ""))
          .map((b) => (
            <li key={b.firm_id} className="flex min-w-0 items-baseline gap-2">
              <b className="shrink-0 text-ink">{letters.get(b.firm_id)} firma</b>
              {/* Demo niqobi: the letter is the name; no real name in text or tooltip */}
              {!getMask() && (
                <span className="truncate" title={maskName(b.name)}>
                  {short(maskName(b.name))}
                </span>
              )}
              {insp && b.is_winner && <span className="shrink-0 rounded-full bg-primary-soft px-1.5 text-[12px] font-semibold text-primary">{tr("g‘olib")}</span>}
              {insp && b.is_reserve && <span className="shrink-0 rounded-full bg-[#eef1f7] px-1.5 text-[12px] font-semibold text-ink-2">{tr("2-o‘rin")}</span>}
              {b.price_total !== null && <span className="ml-auto shrink-0 tabular text-muted">{fmtInt(b.price_total)} so‘m</span>}
            </li>
          ))}
      </ul>
      {unpriced > 0 && <p className="mt-1 text-[13px] text-muted">{unpriced} ta taklifda narx ko‘rsatilmagan (bayonnomada yo‘q).</p>}
    </div>
  );
}
