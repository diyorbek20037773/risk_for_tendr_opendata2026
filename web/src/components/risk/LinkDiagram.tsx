import { fmtSom } from "../../lib/format";
import { tr } from "../../lib/i18n";
import { useElementWidth } from "../../lib/useAsync";
import { MATCH_META, RED, shortTitle } from "./meta";
import type { MatchField, RiskDetail } from "./riskApi";
import { RIcon, type RIconKey } from "./RiskIcons";

/*
 * Key visual: Firma A (g'olib) on the left, Firma B (2-o'rindagi firma) on the right, one labelled connector per matched registry
 * field drawn with an animated stroke; both firms connect down to the lot node. Values are never shown.
 */

const CSS = `
@keyframes rk-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes rk-pop{from{opacity:0;transform:translateY(4px) scale(.96)}to{opacity:1;transform:none}}
.rk-draw{stroke-dasharray:1;stroke-dashoffset:1;animation:rk-draw 900ms cubic-bezier(.3,.7,.2,1) forwards}
.rk-pop{opacity:0;animation:rk-pop 420ms ease-out forwards}
@media (prefers-reduced-motion: reduce){.rk-draw{animation:none;stroke-dashoffset:0}.rk-pop{animation:none;opacity:1}}
`;

function FirmBox({ role, name, badge, color = RED, trophy }: { role: string; name: string; badge?: string; color?: string; trophy?: boolean }) {
  return (
    <div className="relative flex h-full min-w-0 flex-col justify-center rounded-[16px] border-2 bg-white px-2.5 py-3 text-center shadow-[0_10px_24px_-16px_rgba(25,45,110,0.6)] sm:px-3" style={{ borderColor: color }}>
      {trophy && (
        <span aria-hidden className="absolute -right-2 -top-2.5 flex size-6 items-center justify-center rounded-full bg-[#fff6db] text-[#b7860b] shadow-sm">
          <RIcon k="trophy" size={14} />
        </span>
      )}
      <span aria-hidden className="mx-auto text-primary">
        <RIcon k="building" size={20} />
      </span>
      <div className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-faint sm:text-[11px]">{role}</div>
      <div className="mt-1 break-words font-display text-[13.5px] font-extrabold leading-tight text-ink sm:text-[15px]">{name}</div>
      {badge && <div className="mx-auto mt-1.5 rounded-full bg-[#eef1f7] px-2 py-0.5 text-[10.5px] font-semibold text-muted">{badge}</div>}
    </div>
  );
}

const NEW_PAIR: { icon: RIconKey; label: string } = { icon: "new", label: "yangi juftlik" };
const ORANGE = "#f08a24";

function Connector({ field, i, dashed, pair }: { field?: MatchField; i: number; dashed?: boolean; pair?: boolean }) {
  const m = pair ? NEW_PAIR : MATCH_META[field!];
  const delay = 150 + i * 260;
  return (
    <div className="relative flex h-[42px] items-center">
      <svg className="absolute inset-x-0 top-1/2 h-[4px] w-full -translate-y-1/2 overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 4" aria-hidden>
        <line
          x1="0"
          y1="2"
          x2="100"
          y2="2"
          pathLength={1}
          stroke={dashed ? "#9aa6c2" : pair ? ORANGE : RED}
          strokeWidth={dashed ? 1.6 : 2.6}
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
          className={dashed ? undefined : "rk-draw"}
          strokeDasharray={dashed ? "4 4" : undefined}
          style={dashed ? undefined : { animationDelay: `${delay}ms` }}
        />
      </svg>
      <span
        className="rk-pop relative z-[1] mx-auto inline-flex max-w-full items-center gap-1 truncate rounded-full border bg-white px-2 py-0.5 text-[11.5px] font-bold sm:text-[12.5px]"
        style={{ animationDelay: `${delay + 350}ms`, borderColor: dashed ? "#d6dcea" : pair ? ORANGE : RED, color: dashed ? "#4b5878" : pair ? "#a4520b" : "#b4231c" }}
      >
        <RIcon k={m.icon} size={13} className="shrink-0" />
        {tr(m.label)}
      </span>
    </div>
  );
}

export function LinkDiagram({ d, winnerName, reserveName, customer }: { d: RiskDetail; winnerName: string; reserveName: string; customer: string }) {
  const [ref, w] = useElementWidth<HTMLElement>();
  const links = d.link_matches;
  const pairCtx = d.matches.includes("reg_within_30d");
  const np = !!d.new_pair;
  const rows = links.length + (np ? 1 : 0) + (pairCtx ? 1 : 0);
  const lineDelay = 200 + rows * 260;
  return (
    <figure ref={ref} className="m-0" data-testid="link-diagram">
      <style>{CSS}</style>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)] items-stretch gap-0">
        <FirmBox trophy role={tr("Firma A — g‘olib")} name={winnerName} color={links.length ? RED : ORANGE}
          badge={np ? tr("oldin 0 marta yutgan") : d.matches.includes("new_winner") ? tr("yangi firma") : undefined} />
        <div className="flex flex-col justify-center py-1">
          {links.map((f, i) => (
            <Connector key={f} field={f} i={i} />
          ))}
          {np && <Connector pair i={links.length} />}
          {pairCtx && <Connector field="reg_within_30d" i={links.length + (np ? 1 : 0)} dashed />}
          {rows === 0 && <div className="py-3 text-center text-[12px] text-muted">{tr("bog‘lanish yo‘q")}</div>}
          {!d.registry_checked && <div className="pt-1 text-center text-[11px] text-faint">{tr("reestr hali tekshirilmagan")}</div>}
        </div>
        <FirmBox role={tr("Firma B — 2-o‘rin")} name={reserveName} color={links.length ? RED : ORANGE}
          badge={np ? tr("oldin hech yutmagan") : undefined} />
      </div>
      {/* both firms -> lot node */}
      <svg width={w || 1} height={36} className="block w-full" aria-hidden>
        {w > 0 &&
          [w * 0.154, w * 0.846].map((x) => (
            <path
              key={x}
              d={`M${x} 0 C ${x} 24, ${w / 2} 10, ${w / 2} 36`}
              fill="none"
              stroke="#4d86ff"
              strokeOpacity={0.75}
              strokeWidth={2}
              pathLength={1}
              className="rk-draw"
              style={{ animationDelay: `${lineDelay}ms` }}
            />
          ))}
      </svg>
      <div className="rk-pop mx-auto w-full max-w-[340px] rounded-[16px] bg-primary px-4 py-2.5 text-center text-white shadow-[0_14px_30px_-16px_rgba(19,35,75,0.9)]" style={{ animationDelay: `${lineDelay + 300}ms` }}>
        <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-white/60">
          {tr("Lot")} №{d.trade_id ?? d.lot_id}
        </div>
        <div className="font-display text-[16px] font-extrabold tabular">{d.amount_som ? fmtSom(d.amount_som) : "—"}</div>
        <div className="truncate text-[12px] text-white/75">{shortTitle(customer, 60)}</div>
      </div>
      <figcaption className="sr-only">
        {tr("G‘olib va 2-o‘rindagi firma {n} belgida mos", { n: links.length })}: {links.map((f) => tr(MATCH_META[f].label)).join(", ")}
        {np ? `; ${tr("yangi juftlik")}` : ""}
      </figcaption>
    </figure>
  );
}
