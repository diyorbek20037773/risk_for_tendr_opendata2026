import { useEffect, useState, type ReactNode } from "react";
import { maskName, maskText } from "../../lib/mask";
import { strengthOf } from "../../lib/strength";
import { Link, useNavigate } from "react-router";
import type { AuditEntry, Family, LotDetail, PairHistory, SignalCard } from "../../types";
import { FAMILY } from "../../lib/risk";
import { evidenceLines, familyFired, familyValue } from "../../lib/evidence";
import { fmtDateDots, fmtTime, uz } from "../../lib/format";
import { cx, FamilyGlyph, GlassCard, StrengthBadge } from "../ui";
import { IconChevronDown, IconInfo } from "../Icons";
import { tr } from "../../lib/i18n";

/* ---------------- toast ---------------- */
export function useToast(): [ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3200);
    return () => clearTimeout(t);
  }, [msg]);
  const node = (
    <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-[148px] z-50 flex justify-center px-4 lg:bottom-6">
      {msg && (
        <div className="glass-strong fade-up flex items-center gap-2 px-4 py-3 text-[14px] font-semibold text-ink">
          <span className="grid size-6 place-items-center rounded-full bg-[#1fae74] text-white">✓</span>
          {msg}
        </div>
      )}
    </div>
  );
  return [node, setMsg];
}

/* ---------------- card shell ---------------- */
export function Card({ title, subtitle, icon, children, className, right }: { title: string; subtitle?: string; icon?: ReactNode; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <GlassCard className={cx("flex min-w-0 flex-col p-5 sm:p-6", className)}>
      <div className="mb-3 flex items-start gap-3">
        {icon && <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-white bg-gradient-to-b from-white to-[#e4ecff] text-primary shadow-[0_8px_18px_-10px_rgba(31,90,224,0.45)]">{icon}</span>}
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[18px] font-bold leading-snug text-ink sm:text-[19px]">{title}</h2>
          {subtitle && <p className="text-[12.5px] text-muted">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </GlassCard>
  );
}

export function NoProtocol() {
  return (
    <div className="grid min-h-[150px] flex-1 place-items-center rounded-2xl border border-dashed border-[#c9d6ef] bg-white/40 px-4 text-center">
      <div>
        <div className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-white text-faint">
          <IconInfo size={20} />
        </div>
        <p className="text-[13.5px] font-semibold text-ink-2">{tr("Bayonnoma ma’lumoti mavjud emas")}</p>
        <p className="text-[12.5px] text-muted">{tr("faqat bitim ma’lumotlari asosida")}</p>
      </div>
    </div>
  );
}

/* ---------------- family tiles ---------------- */
export function FamilyTiles({ d, families, neutral, onPick }: { d: LotDetail; families: Family[]; neutral?: boolean; onPick: (f: Family) => void }) {
  const nav = useNavigate();
  return (
    <div className={cx("grid grid-cols-2 gap-3 sm:gap-4", families.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
      {families.map((f) => {
        const meta = FAMILY[f];
        const on = familyFired(d, f);
        const value = familyValue(d, f);
        const needsLink = f === "boglanish" && !on && !value;
        const tinted = on && !neutral;
        return (
          <button
            key={f}
            type="button"
            onClick={() => (needsLink && !neutral ? nav("/reestr#malumot-oqimi") : onPick(f))}
            title={needsLink ? tr("IP, ta’sischi, qarindoshlik — integratsiya bilan ochiladi") : undefined}
            className={cx(
              "group flex min-w-0 items-center gap-3 rounded-[20px] border p-3.5 text-left transition-transform hover:-translate-y-0.5 sm:p-4",
              needsLink
                ? "border-dashed border-[#c3cfe6] bg-white/40"
                : tinted
                  ? "shadow-[0_10px_26px_-16px_rgba(25,45,110,0.4)]"
                  : "glass !rounded-[20px]",
            )}
            style={tinted ? { background: `linear-gradient(160deg, #ffffffcc, ${meta.soft})`, borderColor: `${meta.color}55` } : undefined}
            aria-label={`${meta.label}: ${needsLink ? "ulanish kerak" : value ?? (on ? "belgi bor" : tr("belgi yo‘q"))}. Tafsilotni ochish`}
          >
            <span
              className="grid size-10 shrink-0 place-items-center self-start rounded-2xl border border-white shadow-[0_8px_18px_-10px_rgba(31,90,224,0.4),inset_0_1px_0_#fff] sm:size-12 sm:self-center"
              style={{ color: needsLink ? "#8a95b0" : neutral ? "#0b4aa8" : meta.color, background: `linear-gradient(150deg, #fff, ${needsLink ? "#eef1f7" : meta.soft})` }}
            >
              <FamilyGlyph family={f} size={24} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cx("text-[15px] font-bold", needsLink ? "text-muted" : "text-ink")}>{meta.label}</span>
                {!neutral && (
                  <span className={cx("ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold", on ? "bg-[#feeceb] text-[#b2392b]" : "bg-[#e2f7ee] text-[#0f7a4f]")}>
                    {on ? "Belgi bor" : tr("Belgi yo‘q")}
                  </span>
                )}
              </span>
              <span className={cx("block text-[13px] leading-snug", needsLink ? "text-faint" : on ? "font-semibold" : "text-muted")} style={tinted ? { color: meta.ink } : undefined}>
                {needsLink ? "ulanish kerak" : value ?? (on ? "belgi bor" : tr("belgi yo‘q"))}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------- signal details accordion ---------------- */
export function SignalDetails({ d, families, open, setOpen, inspector, hideText }: { d: LotDetail; families: Family[]; open: Set<Family>; setOpen: (f: Family, v: boolean) => void; inspector: boolean; hideText?: Set<string> }) {
  const [showQuiet, setShowQuiet] = useState<Set<Family>>(new Set());
  return (
    <div className="flex flex-col gap-2.5">
      {families.map((f) => {
        const meta = FAMILY[f];
        const cards = d.signals[f] ?? [];
        const firedN = cards.filter((c) => c.fired === true).length;
        const isOpen = open.has(f);
        return (
          <section key={f} id={`sig-${f}`} className="glass scroll-mt-24 overflow-hidden !rounded-[18px]">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(f, !isOpen)} className="flex w-full items-center gap-3 px-4 py-3 text-left sm:px-5">
              <span style={{ color: inspector ? meta.color : "#0b4aa8" }}>
                <FamilyGlyph family={f} size={18} />
              </span>
              <span className="font-display text-[15.5px] font-bold text-ink">{meta.label}</span>
              <span className="text-[13px] text-muted">
                {cards.length ? `${cards.length} ta tekshiruvdan ${firedN} tasida belgi` : f === "boglanish" ? "ma’lumot ulanishi kerak" : "tekshiruv yo‘q"}
              </span>
              <IconChevronDown size={18} className={cx("ml-auto shrink-0 text-muted transition-transform", isOpen && "rotate-180")} />
            </button>
            {isOpen && (
              <ul className="flex flex-col gap-2 border-t border-white/80 px-4 pb-4 pt-3 sm:px-5">
                {cards.filter((c) => c.fired === true || showQuiet.has(f)).map((c) => (
                  <li key={c.code} className={cx("rounded-2xl border px-4 py-3", c.fired ? "border-white bg-white/85" : "border-transparent bg-white/45")}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold text-ink">{c.label}</span>
                      <StatusChip fired={c.fired} applicable={c.applicable} inspector={inspector} />
                      {c.fired && <StrengthBadge strength={strengthOf(c.code)} />}
                      {inspector && c.weight !== undefined && c.fired && <span className="ml-auto text-[12px] text-muted tabular">og‘irlik {c.weight}</span>}
                    </div>
                    {c.fired && !hideText?.has(uz(c.explanation)) && <p className="mt-1 text-[14px] text-ink-2" lang="uz">{maskText(uz(c.explanation))}</p>}
                    {c.fired && hideText?.has(uz(c.explanation)) && <p className="mt-1 text-[13px] text-muted">{tr("Izoh — “Asosiy sabablar” da.")}</p>}
                    {c.fired && <CheckLine text={c.check_uz} />}
                    {c.fired && vmRefs(c.vm653).length > 0 && (
                      <div className="mt-1.5">
                        <Vm653Chips list={c.vm653} />
                      </div>
                    )}
                    {c.fired &&
                      evidenceLines(c).map((l) => (
                        <p key={l} className="text-[13px] text-muted tabular">
                          {maskText(l)}
                        </p>
                      ))}
                    <p className="mt-1 text-[13px] text-muted">{uz(c.definition)}</p>
                  </li>
                ))}
                {f === "boglanish" &&
                  inspector &&
                  !d.registry &&
                  (d.connectors ?? []).map((k) => (
                    <li key={k.code} className="rounded-2xl border border-dashed border-[#c3cfe6] bg-white/40 px-4 py-3">
                      <Link to="/reestr#malumot-oqimi" className="float-right text-[13px] font-semibold text-primary hover:underline">
                        {tr("Ma’lumot oqimi →")}
                      </Link>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink-2">{k.label}</span>
                        <span className="rounded-full bg-[#eef1f7] px-2 py-0.5 text-[11.5px] font-semibold text-muted">{tr("ulanish kerak")}</span>
                      </div>
                      <p className="mt-1 text-[13px] text-muted">{maskText(uz(k.explanation))}</p>
                      <p className="mt-0.5 text-[13px] text-ink-2">{tr("IP, ta’sischi, qarindoshlik — integratsiya bilan ochiladi")}</p>
                    </li>
                  ))}
                {cards.some((c) => c.fired !== true) && !showQuiet.has(f) && (
                  <li>
                    <button type="button" onClick={() => setShowQuiet((s) => new Set(s).add(f))} className="rounded-lg px-1 text-[13.5px] text-ink-2 hover:text-primary">
                      {cards.filter((c) => c.fired !== true).length} ta tekshiruv: belgi yo‘q <span className="font-semibold text-primary">{tr("(ochish)")}</span>
                    </button>
                  </li>
                )}
                {!cards.length && f !== "boglanish" && <li className="text-[13px] text-muted">{tr("Bu oila bo‘yicha tekshiruv yo‘q.")}</li>}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function StatusChip({ fired, applicable, inspector }: { fired: boolean | null; applicable: boolean; inspector: boolean }) {
  if (!applicable || fired === null)
    return <span className="rounded-full bg-[#eef1f7] px-2 py-0.5 text-[11.5px] font-semibold text-muted">{tr("hisoblanmadi")}</span>;
  if (fired)
    return (
      <span className={cx("rounded-full px-2 py-0.5 text-[11.5px] font-semibold", inspector ? "bg-[#feeceb] text-[#b2392b]" : "bg-primary-soft text-primary")}>
        {inspector ? "belgi bor" : tr("kuzatildi")}
      </span>
    );
  return <span className="rounded-full bg-[#e2f7ee] px-2 py-0.5 text-[11.5px] font-semibold text-[#0f7a4f]">{tr("belgi yo‘q")}</span>;
}

/* ---------------- pair history (inspector) ---------------- */
export function PairFacts({ pair, letters, reserveStat, inspector }: { pair: PairHistory; letters: Map<string, string>; reserveStat: { reserve: number; wins: number } | null; inspector: boolean }) {
  const aWinner = pair.a_wins >= pair.b_wins;
  const win = aWinner ? { name: pair.a, id: pair.a_id } : { name: pair.b, id: pair.b_id };
  const lose = aWinner ? { name: pair.b, id: pair.b_id } : { name: pair.a, id: pair.a_id };
  const winKey = aWinner ? "a" : "b";
  const lost = pair.history.filter((h) => h.winner === winKey).length || Math.max(pair.a_wins, pair.b_wins);
  const label = (f: { name: string; id: string }) => (letters.get(f.id) ? `${letters.get(f.id)} firma` : maskName(f.name));
  const items = pair.history.length ? pair.history : Array.from({ length: pair.together }, (_, i) => ({ lot_id: String(i), date: "", a_pct: null, b_pct: null, winner: winKey as "a" | "b" }));
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14.5px] leading-relaxed text-ink">
        <b>{label(lose)}</b> {label(win)} bilan avval <b>{pair.together} marta</b> birga qatnashgan — <b className={inspector ? "text-coral" : ""}>{lost} marta yutqazgan</b>
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <ul className="flex flex-wrap gap-1.5" aria-label={tr("Oldingi birga qatnashishlar")}>
          {items.slice(0, 12).map((h, i) => {
            const lostHere = h.winner === winKey;
            return (
              <li
                key={`${h.lot_id}-${i}`}
                title={`${h.date ? fmtDateDots(h.date) + " · " : ""}${lostHere ? `${label(lose)} yutqazgan` : `${label(lose)} yutgan`}`}
                className="size-6 rounded-[7px] border-2 border-white shadow-sm"
                style={{ background: lostHere ? (inspector ? "#F61718" : "#5b8cff") : "var(--map-neutral)" }}
              />
            );
          })}
        </ul>
        {reserveStat && (
          <p className="text-[13.5px] text-ink-2 sm:ml-auto">
            {tr("2-o‘rinda:")} <b className="text-ink">{reserveStat.reserve} marta</b> {tr("· Yutgan:")} <b className="text-ink">{reserveStat.wins}</b>
          </p>
        )}
      </div>
      <p className="text-[13px] text-muted">{tr("Faqat shu lotdan oldingi bayonnomalar hisobga olingan.")}</p>
    </div>
  );
}

/* ---------------- audit log ---------------- */
const ACTION_UZ: Record<string, string> = {
  investigate: "Tekshiruvga yuborildi",
  info_request: "Qo‘shimcha ma’lumot so‘raldi",
  dismiss: "Yopildi",
  report: "Qo‘mitaga xabar berildi",
  no_signal: "Belgi yo‘q, davom etildi",
};
export const actionLabel = (a: string) => tr(ACTION_UZ[a] ?? a);

export function AuditLog({ entries }: { entries: AuditEntry[] }) {
  const [open, setOpen] = useState(false);
  if (entries.length === 0)
    return (
      <div>
        <h3 className="font-display text-[16px] font-bold text-ink">{tr("Harakatlar jurnali")}</h3>
        <p className="mt-1 text-[14px] text-muted">{tr("Hali harakat yo‘q")}</p>
      </div>
    );
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 rounded-xl py-1 text-left">
        <span className="font-display text-[16px] font-bold text-ink">{tr("Harakatlar jurnali")}</span>
        <span className="rounded-full bg-white/80 px-2 text-[12px] font-semibold text-muted tabular">{entries.length}</span>
        <IconChevronDown size={18} className={cx("ml-auto -rotate-90 text-muted transition-transform", open && "rotate-0")} />
      </button>
      {open && (
        <ul className="mt-2 flex max-h-72 flex-col gap-2 overflow-y-auto pr-1">
          {entries.length === 0 && <li className="text-[13px] text-muted">{tr("Hali yozuv yo‘q.")}</li>}
          {[...entries].reverse().map((e, i) => (
            <li key={`${e.at}-${i}`} className="rounded-xl bg-white/70 px-3 py-2 text-[13px]">
              <div className="flex flex-wrap items-center gap-x-2">
                <b className="text-ink">{actionLabel(e.action)}</b>
                <span className="text-muted">· {e.role === "inspector" ? tr("Inspektor") : tr("Komissiya")}</span>
                <span className="ml-auto text-muted tabular">
                  {fmtDateDots(e.at)} {fmtTime(e.at)}
                </span>
              </div>
              {e.reason && <p className="mt-0.5 text-ink-2">{maskText(uz(e.reason))}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- VM-653 indicator chips ---------------- */
export function vmRefs(list: SignalCard["vm653"]): { n: number | string; title: string }[] {
  return (list ?? [])
    .map((v) => {
      if (typeof v === "number" || typeof v === "string") return { n: v, title: "" };
      return { n: v.n ?? v.no ?? v.id ?? "?", title: v.title_uz ?? v.title ?? "" };
    })
    .filter((v) => v.n !== "?");
}

export function Vm653Chips({ list }: { list: SignalCard["vm653"] }) {
  const refs = vmRefs(list);
  if (!refs.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {refs.map((r) => (
        <span
          key={String(r.n)}
          title={r.title ? `VM 653-son qaror, ${r.n}-indikator: ${r.title}` : `VM 653-son qaror, ${r.n}-indikator`}
          lang="uz"
          className="inline-flex cursor-help items-center gap-1 whitespace-nowrap rounded-full border border-[#d7e3ff] bg-[#eef3ff] px-2 py-0.5 text-[12px] font-semibold text-[#1d47b8]"
        >
          VM-653 · {r.n}-indikator
        </span>
      ))}
    </span>
  );
}

export function CheckLine({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[13.5px] text-ink-2">
      <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-[#e2f7ee] text-[#0f7a4f]" aria-hidden>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
      </span>
      <span>
        <b className="text-ink">{tr("Tekshirish:")}</b> <span lang="uz">{maskText(uz(text))}</span>
      </span>
    </p>
  );
}
