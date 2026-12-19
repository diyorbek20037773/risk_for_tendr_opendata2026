import { useMemo } from "react";
import { Link } from "react-router";
import { getQueue, peekQueue } from "../api";
import { useAsync } from "../lib/useAsync";
import type { Arc, RegionStat } from "../types";
import { clean, fmtSom } from "../lib/format";
import { regionMeta } from "../lib/regions";
import { tr } from "../lib/i18n";
import { ButtonLink, GlassCard, RiskRing, SkeletonRows } from "./ui";
import { IconArrowRight, IconUsers, IconX } from "./Icons";
import { RegionFacts } from "./map/RegionFacts";

/**
 * Docked panel for a clicked map region: key facts, top-3 cases, top sector, active groups.
 * Facts come from <RegionFacts> (/api/map/events, the same numbers the map draws).
 */
export function RegionPanel({ region, arcs, onClose }: { region: RegionStat; regions?: RegionStat[]; arcs: Arc[]; onClose: () => void }) {
  const f = { region: region.code };
  const q = useAsync(() => getQueue("inspector", f), [region.code], () => peekQueue("inspector", f));
  const items = q.data ?? [];
  const top3 = [...items].filter((i) => i.score !== null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 3);
  const sector = useMemo(() => {
    const c = new Map<string, number>();
    items.forEach((i) => i.sector && c.set(i.sector, (c.get(i.sector) ?? 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [items]);
  const groups = useMemo(() => {
    const m = new Map<string, number>();
    arcs.filter((a) => a.from === region.code || a.to === region.code).forEach((a) => m.set(a.group_id, (m.get(a.group_id) ?? 0) + a.lots));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [arcs, region.code]);
  const name = regionMeta(region.code)?.full ?? region.name;

  return (
    <GlassCard className="flex flex-col p-5 fade-up" role="region" aria-label={name}>
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 font-display text-[20px] font-extrabold leading-tight text-ink">{name}</h2>
        <button type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-ink-2 hover:text-ink">
          <IconX size={18} />
        </button>
      </div>
      <RegionFacts code={region.code} className="mt-3" />

      <h3 className="mt-4 text-[12.5px] font-semibold uppercase tracking-wide text-muted">{tr("Eng xavfli holatlar")}</h3>
      {q.loading && !q.data ? (
        <div className="mt-2">
          <SkeletonRows n={3} h={44} />
        </div>
      ) : top3.length ? (
        <ul className="mt-1.5 flex flex-col">
          {top3.map((it) => (
            <li key={it.lot_id}>
              <Link to={`/lot/${encodeURIComponent(it.lot_id)}`} className="group -mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-white/70">
                <RiskRing score={it.score} size={40} stroke={4} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-ink group-hover:text-primary" lang="uz">
                    {clean(it.title)}
                  </span>
                  <span className="block text-[12px] text-muted">{fmtSom(it.amount_som)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-[13.5px] text-muted">{tr("Bugungi navbatda bu viloyatdan holat yo‘q")}</p>
      )}

      {sector && (
        <p className="mt-3 text-[13.5px] text-ink-2">
          {tr("Eng ko‘p soha")}: <b className="text-ink" lang="uz">{sector}</b>
        </p>
      )}

      {groups.length > 0 && (
        <>
          <h3 className="mt-3 text-[12.5px] font-semibold uppercase tracking-wide text-muted">{tr("Faol guruhlar")}</h3>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {groups.map(([g, lots]) => (
              <Link key={g} to={`/guruh/${encodeURIComponent(g)}`} className="inline-flex items-center gap-1 rounded-full border border-white bg-white/85 px-2.5 py-1 text-[12.5px] font-semibold text-ink-2 hover:bg-white hover:text-primary">
                <IconUsers size={13} /> {g} · {lots} lot
              </Link>
            ))}
          </div>
        </>
      )}

      <ButtonLink to={`/navbat?region=${encodeURIComponent(region.code)}`} className="mt-4 h-11 w-full">
        {tr("Navbatni ochish")} <IconArrowRight size={17} />
      </ButtonLink>
    </GlassCard>
  );
}
