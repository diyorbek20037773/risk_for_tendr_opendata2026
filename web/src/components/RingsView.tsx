// Tarmoq → "Halqalar": the former /guruhlar page as a list + preview inside the network page (inspector only).
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { getGroup, getGroups } from "../api";
import { useAsync } from "../lib/useAsync";
import type { GroupDetail, GroupKind, GroupSummary } from "../types";
import { clean, fmtInt, fmtSom, uz } from "../lib/format";
import { regionShort } from "../lib/regions";
import { maskName, maskText, registerFirms, useMask } from "../lib/mask";
import { tr } from "../lib/i18n";
import { KIND_LABEL } from "../pages/Group";
import { Button, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "./ui";
import { IconArrowRight, IconBuilding, IconCoins, IconCycle, IconInfo, IconLink, IconNetwork, IconPin, IconShield, IconUsers, IconX } from "./Icons";

const KIND_ICON: Record<string, typeof IconLink> = { refusal: IconLink, always_loser: IconUsers, rotation: IconCycle, community: IconNetwork };
const KIND_HINT: Record<string, string> = {
  refusal: "G‘olib rad etadi, lot shu guruhdagi boshqa firmaga o‘tadi",
  always_loser: "Birga qatnashadi, har safar bir xil firma yutqazadi",
  rotation: "Firmalar navbatma-navbat yutadi",
  community: "Rad etish tarmog‘ida zich bog‘langan firmalar",
};

/** Firm used as the ego-network centre: the most active member that exists in the network graph. */
export function ringCenter(g: GroupDetail): string | null {
  const withNet = g.firms.filter((f) => f.net_id);
  if (!withNet.length) return null;
  return [...withNet].sort((a, b) => b.lots_out + b.lots_in - (a.lots_out + a.lots_in))[0].net_id ?? null;
}

/** Small ring of the real hand-offs: letters = firms (A = most active), arrows = edges from → to. */
function MiniRing({ ids, edges }: { ids: string[]; edges: { from: string; to: string; lots: number }[] }) {
  const shown = ids.slice(0, 8);
  const k = Math.max(2, shown.length);
  const W = 150;
  const H = 104;
  const cx0 = W / 2;
  const cy0 = H / 2;
  const R = k === 2 ? 46 : 38;
  const pos = new Map(
    shown.map((id, i) => {
      const a = -Math.PI / 2 + (i / k) * Math.PI * 2 + (k === 2 ? -Math.PI / 2 : 0);
      return [id, [cx0 + R * Math.cos(a) * (k === 2 ? 1 : 1.25), cy0 + R * Math.sin(a)] as [number, number]];
    }),
  );
  const arcs = edges.filter((e) => pos.has(e.from) && pos.has(e.to) && e.from !== e.to);
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr("Halqa sxemasi: harflar — firmalar, strelka — lot kimdan kimga o‘tgan")} className="mx-auto shrink-0">
      <defs>
        <marker id="rv-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L10,5 L0,10 Z" fill="#2f6bff" />
        </marker>
      </defs>
      {arcs.map((e, i) => {
        const p = pos.get(e.from)!;
        const q = pos.get(e.to)!;
        const dx = q[0] - p[0];
        const dy = q[1] - p[1];
        const l = Math.hypot(dx, dy) || 1;
        // bend to one side so A→B and B→A stay apart
        const mx = (p[0] + q[0]) / 2 + (-dy / l) * 10;
        const my = (p[1] + q[1]) / 2 + (dx / l) * 10;
        return (
          <path
            key={i}
            d={`M${p[0] + (dx / l) * 13},${p[1] + (dy / l) * 13} Q${mx},${my} ${q[0] - (dx / l) * 14},${q[1] - (dy / l) * 14}`}
            fill="none"
            stroke="#2f6bff"
            strokeWidth={Math.min(3.4, 1.4 + e.lots * 0.3)}
            markerEnd="url(#rv-arrow)"
            opacity=".85"
          />
        );
      })}
      {shown.map((id, i) => {
        const p = pos.get(id)!;
        return (
          <g key={id}>
            <circle cx={p[0]} cy={p[1]} r="11.5" fill="#fff" stroke="#dbe5fb" strokeWidth="1.5" />
            <text x={p[0]} y={p[1] + 4} textAnchor="middle" fontSize="11" fontWeight={800} fill="#13234b">
              {String.fromCharCode(65 + i)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Preview({ id, onClose, onShowInGraph }: { id: string; onClose: () => void; onShowInGraph: (groupId: string, center: string) => void }) {
  const { data: g, error, reload } = useAsync(() => getGroup(id), [id]);
  const masked = useMask();
  if (error && !g) return <ErrorState message={error.message} onRetry={reload} />;
  if (!g)
    return (
      <div className="p-5">
        <SkeletonRows n={5} h={40} />
      </div>
    );
  const firms = [...g.firms].sort((a, b) => b.lots_out + b.lots_in - (a.lots_out + a.lots_in));
  // Demo niqobi: same letters as the ring (A = most active)
  registerFirms(firms.map((f, i) => [f.name, `Firma ${String.fromCharCode(65 + (i % 26))}`] as [string, string]));
  const center = ringCenter(g);
  const inGraph = g.firms.filter((f) => f.net_id).length;
  const expl = (g as GroupDetail & { explanation?: string }).explanation;
  return (
    <div className="flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-muted">{KIND_LABEL[g.kind] ?? g.kind}</p>
          <h2 className="font-display text-[22px] font-extrabold leading-tight text-ink">Guruh {g.group_id}</h2>
          {g.regions.length > 0 && (
            <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-2">
              <IconPin size={14} className="shrink-0 text-primary" /> {g.regions.map((r) => regionShort(r)).join(", ")}
            </p>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Panelni yopish")} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-white hover:text-ink">
          <IconX size={20} />
        </button>
      </div>
      <MiniRing ids={firms.map((f) => f.id)} edges={g.edges} />
      <dl className="grid grid-cols-3 gap-2 text-center text-[12.5px]">
        {[
          [fmtInt(g.n_firms), tr("firma")],
          [fmtInt(g.n_lots), tr("lot")],
          [fmtSom(g.total_amount_som), tr("jami")],
        ].map(([v, l]) => (
          <div key={l} className="flex flex-col-reverse rounded-xl border border-white bg-white/70 px-1 py-2">
            <dt className="text-muted">{l}</dt>
            <dd className="font-display text-[15px] font-bold leading-tight text-ink tabular">{v}</dd>
          </div>
        ))}
      </dl>
      {expl && (
        <p className="rounded-xl bg-[#eef3ff] px-3 py-2 text-[13.5px] leading-snug text-[#1d47b8]" lang="uz">
          {maskText(uz(expl))}
        </p>
      )}
      <ul className="flex flex-col gap-1 text-[13.5px]">
        {firms.slice(0, 8).map((f, i) => (
          <li key={f.id} className="flex items-center gap-2">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-[11px] font-extrabold text-ink shadow-sm">{String.fromCharCode(65 + (i % 26))}</span>
            <span className="min-w-0 flex-1 truncate text-ink" title={masked ? undefined : clean(f.name)}>
              {maskName(clean(f.name))}
            </span>
            <span className="shrink-0 text-[12px] text-muted tabular">
              {g.kind === "always_loser" ? tr("yutgan {a} · yutqazgan {b}", { a: f.lots_out, b: f.lots_in }) : tr("berdi {a} · oldi {b}", { a: f.lots_out, b: f.lots_in })}
            </span>
          </li>
        ))}
        {firms.length > 8 && <li className="text-[12.5px] text-muted">+{firms.length - 8} {tr("ta firma")}</li>}
      </ul>
      <div className="flex flex-col gap-2">
        {center && (
          <Button className="h-11 w-full" onClick={() => onShowInGraph(g.group_id, center)}>
            <IconNetwork size={18} /> {tr("Grafda ko‘rsatish")}
          </Button>
        )}
        <Link to={`/guruh/${encodeURIComponent(g.group_id)}`} className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-white bg-gradient-to-b from-[#f0f5ff] to-[#e2ebff] text-[14.5px] font-semibold text-primary shadow-[inset_0_1px_0_#fff] hover:from-[#e7efff] hover:to-[#d8e4ff]">
          {tr("Halqani batafsil ochish")} <IconArrowRight size={16} />
        </Link>
        {center && inGraph < g.firms.length && (
          <p className="text-[12px] text-muted">
            {tr("Grafda {a} / {b} firma bor (yakka tadbirkorlar taxallus bilan).", { a: inGraph, b: g.firms.length })}
          </p>
        )}
      </div>
      <p className="flex gap-2 border-t border-[#e6ebf5] pt-3 text-[12px] leading-snug text-muted">
        <IconShield size={16} className="mt-px shrink-0 text-primary" />
        <span>{tr("Tekshirishga arziydi. Bu xavf signali, ayblov emas.")}</span>
      </p>
    </div>
  );
}

export function RingsView({ selected, onSelect, onShowInGraph }: { selected: string | null; onSelect: (id: string | null) => void; onShowInGraph: (groupId: string, center: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => getGroups(), []);
  const [kind, setKind] = useState<GroupKind | "">("");
  const [shown, setShown] = useState(15);
  const panelRef = useRef<HTMLDivElement>(null);
  const kinds = useMemo(() => {
    const c = new Map<string, number>();
    (data ?? []).forEach((g) => c.set(g.kind, (c.get(g.kind) ?? 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);
  const list = useMemo(() => [...(data ?? [])].filter((g) => !kind || g.kind === kind).sort((a, b) => b.amount_som - a.amount_som), [data, kind]);

  useEffect(() => {
    if (selected && window.innerWidth < 1024) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selected]);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <GlassCard className="min-w-0 self-start p-0">
        <div className="flex flex-col gap-3 border-b border-white/80 px-4 py-3 sm:px-5">
          <p className="text-[14px] leading-snug text-ink-2">
            {tr("Halqa — lotlarni bir-biriga uzatadigan yoki doim birga qatnashadigan firmalar guruhi. Halqani tanlang: firmalari grafda ajratib ko‘rsatiladi.")}
          </p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
            {[["", tr("Hammasi"), data?.length ?? 0] as const, ...kinds.map(([k, n]) => [k, KIND_LABEL[k] ?? k, n] as const)].map(([k, label, n]) => {
              const I = k ? KIND_ICON[k] ?? IconUsers : null;
              const on = kind === k;
              return (
                <button
                  key={k || "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setKind(k as GroupKind | "");
                    setShown(15);
                  }}
                  title={k ? tr(KIND_HINT[k] ?? "") : undefined}
                  className={cx(
                    "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl border px-3.5 text-[13.5px] font-semibold transition-colors",
                    on ? "border-primary bg-primary text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.7)]" : "border-white bg-white/75 text-ink-2 hover:bg-white",
                  )}
                >
                  {I && <I size={16} />} {label} <span className={cx("tabular", on ? "text-white/80" : "text-muted")}>{fmtInt(n)}</span>
                </button>
              );
            })}
          </div>
        </div>
        {loading && !data ? (
          <div className="p-4">
            <SkeletonRows n={6} h={56} />
          </div>
        ) : error && !data ? (
          <ErrorState message={error.message} onRetry={reload} />
        ) : list.length === 0 ? (
          <EmptyState title={tr("Halqa topilmadi")} hint={tr("Boshqa turni tanlang.")} />
        ) : (
          <>
            <ul className="divide-y divide-[#e6ebf5] px-2 py-1 sm:px-3">
              {list.slice(0, shown).map((g) => (
                <RingRow key={g.group_id} g={g} on={selected === g.group_id} onClick={() => onSelect(selected === g.group_id ? null : g.group_id)} />
              ))}
            </ul>
            {list.length > shown && (
              <div className="flex justify-center border-t border-white/80 p-3">
                <Button variant="secondary" className="h-11 min-w-[220px] rounded-full" onClick={() => setShown((s) => s + 15)}>
                  {tr("Yana ko‘rsatish")} ({fmtInt(list.length - shown)})
                </Button>
              </div>
            )}
          </>
        )}
      </GlassCard>

      <aside ref={panelRef} className="scroll-mt-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto" aria-label={tr("Halqa ma’lumoti")}>
        <GlassCard className="p-0">
          {selected ? (
            <Preview key={selected} id={selected} onClose={() => onSelect(null)} onShowInGraph={onShowInGraph} />
          ) : (
            <div className="flex gap-3 p-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                <IconInfo size={20} />
              </span>
              <div>
                <h2 className="font-display text-[16px] font-bold text-ink">{tr("Halqani tanlang")}</h2>
                <p className="text-[13.5px] leading-snug text-muted">
                  {tr("Ro‘yxatdan halqani bosing: firmalar, lotlar soni va summa shu yerda chiqadi. “Grafda ko‘rsatish” uni tarmoqda ajratib beradi.")}
                </p>
              </div>
            </div>
          )}
        </GlassCard>
      </aside>
    </div>
  );
}

function RingRow({ g, on, onClick }: { g: GroupSummary; on: boolean; onClick: () => void }) {
  const I = KIND_ICON[g.kind] ?? IconUsers;
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        onClick={onClick}
        className={cx("flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors", on ? "bg-primary-soft" : "hover:bg-white/70")}
      >
        <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", on ? "bg-primary text-white" : "bg-white text-primary shadow-sm")}>
          <I size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[15.5px] font-bold text-ink">Guruh {g.group_id}</span>
          <span className="block truncate text-[12.5px] text-muted">
            {KIND_LABEL[g.kind] ?? g.kind} · <IconBuilding size={12} className="inline align-[-1px]" /> {fmtInt(g.n_firms)} {tr("firma")} · {fmtInt(g.lots)} {tr("lot")}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 font-display text-[14.5px] font-bold text-ink tabular">
          <IconCoins size={15} className="text-amber" /> {fmtSom(g.amount_som)}
        </span>
      </button>
    </li>
  );
}
