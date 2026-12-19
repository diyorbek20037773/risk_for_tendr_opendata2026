import type { Bid } from "../../types";
import { fmtDateDots, fmtGap, fmtTime, toMinutes } from "../../lib/format";
import { useElementWidth } from "../../lib/useAsync";
import { tr } from "../../lib/i18n";

/**
 * "Topshirish vaqti": bids in submission order. Spacing is ordinal (so a 4-minute gap stays readable next to a
 * 19-hour one) and every gap is labelled with its real duration; the closest pair gets the bracket + pill.
 */
export function SubmitTimeline({ bids, letters, highlight }: { bids: Bid[]; letters: Map<string, string>; highlight: boolean }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const pts = bids
    .map((b) => ({ b, m: toMinutes(b.submitted_at) }))
    .filter((x): x is { b: Bid; m: number } => x.m !== null)
    .sort((a, b) => a.m - b.m);

  if (pts.length < 2) {
    return <p className="py-6 text-center text-[13.5px] text-muted">{tr("Topshirish vaqti 2 tadan kam taklifda ma’lum.")}</p>;
  }

  let minI = 1;
  for (let i = 2; i < pts.length; i++) if (pts[i].m - pts[i - 1].m < pts[minI].m - pts[minI - 1].m) minI = i;
  const color = highlight ? "#ec5f4f" : "#1f5bf0";
  const soft = highlight ? "#fdecea" : "#e7eeff";
  const ink = highlight ? "#b2392b" : "#1d47b8";
  const padX = Math.min(64, Math.max(44, width * 0.12));
  const x = (i: number) => padX + (i / (pts.length - 1)) * Math.max(10, width - padX * 2);
  const lineY = 62;
  const H = 140;
  const compact = width < 360;

  return (
    <div ref={ref} className="w-full">
      {width > 0 && (
        <svg width={width} height={H} className="block overflow-visible" role="img" aria-label={`Topshirish vaqti: eng yaqin ikki taklif ${fmtGap(pts[minI].m - pts[minI - 1].m)} farq bilan`}>
          <defs>
            <filter id="tl-shadow" x="-20%" y="-30%" width="140%" height="180%">
              <feDropShadow dx="0" dy="4" stdDeviation="5" floodColor="#1d2f6b" floodOpacity=".14" />
            </filter>
          </defs>
          <line x1={x(0)} x2={x(pts.length - 1)} y1={lineY} y2={lineY} stroke="#c7d6f5" strokeWidth="4" strokeLinecap="round" />
          {pts.map((p, i) => {
            if (i === 0) return null;
            const isMin = i === minI;
            const gap = p.m - pts[i - 1].m;
            const x0 = x(i - 1);
            const x1 = x(i);
            if (isMin) {
              const label = `${fmtGap(gap)} farq`;
              const w = label.length * 7.4 + 24;
              const by = lineY + 34;
              return (
                <g key={i}>
                  <line x1={x0} x2={x0} y1={lineY + 14} y2={by + 10} stroke={color} strokeWidth="1.6" />
                  <line x1={x1} x2={x1} y1={lineY + 14} y2={by + 10} stroke={color} strokeWidth="1.6" />
                  <line x1={x0 + 2} x2={x1 - 2} y1={by} y2={by} stroke={color} strokeWidth="1.6" />
                  <path d={`M${x0 + 8},${by - 4} L${x0 + 2},${by} L${x0 + 8},${by + 4}`} fill="none" stroke={color} strokeWidth="1.6" />
                  <path d={`M${x1 - 8},${by - 4} L${x1 - 2},${by} L${x1 - 8},${by + 4}`} fill="none" stroke={color} strokeWidth="1.6" />
                  <g filter="url(#tl-shadow)">
                    <rect x={(x0 + x1) / 2 - w / 2} y={by - 14} width={w} height={28} rx={14} fill={soft} stroke="#fff" />
                  </g>
                  <text x={(x0 + x1) / 2} y={by + 5} textAnchor="middle" fontSize="13.5" fontWeight={800} fill={ink}>
                    {label}
                  </text>
                </g>
              );
            }
            return (
              <text key={i} x={(x0 + x1) / 2} y={lineY - 8} textAnchor="middle" fontSize="11.5" fill="#5b6888">
                {fmtGap(gap)}
              </text>
            );
          })}
          {pts.map((p, i) => {
            const L = letters.get(p.b.firm_id) ?? "?";
            const near = i === minI || i === minI - 1;
            const bw = compact ? 62 : 78;
            const cx = x(i);
            return (
              <g key={p.b.firm_id}>
                <g filter="url(#tl-shadow)">
                  <rect x={cx - bw / 2} y={4} width={bw} height={38} rx={10} fill="#fff" fillOpacity=".95" stroke="#fff" />
                </g>
                <text x={cx} y={20} textAnchor="middle" fontSize="12.5" fontWeight={700} fill="#13234b">
                  {L} firma
                </text>
                <text x={cx} y={35} textAnchor="middle" fontSize="12" fill="#2b3a63" className="tabular">
                  {fmtTime(p.b.submitted_at)}
                </text>
                <circle cx={cx} cy={lineY} r="8" fill="#fff" stroke={near ? color : "#1f5bf0"} strokeWidth="3" />
                <text x={cx} y={H - 6} textAnchor="middle" fontSize="11.5" fill="#5b6888" className="tabular">
                  {fmtDateDots(p.b.submitted_at)}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
