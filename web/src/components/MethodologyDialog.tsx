import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRole } from "../context/RoleContext";
import { getMethodology } from "../api";
import { useAsync } from "../lib/useAsync";
import { FAMILIES, FAMILY } from "../lib/risk";
import { fmtDec, fmtInt, uz } from "../lib/format";
import type { Family, Methodology } from "../types";
import { Button, cx, ErrorState, FamilyGlyph, SkeletonRows, StrengthBadge } from "./ui";
import { STRENGTH_META, strengthOf, type Strength } from "../lib/strength";
import { IconCalendar, IconChart, IconChevronDown, IconClock, IconInfo, IconShield, IconX } from "./Icons";
import { tr } from "../lib/i18n";

/** One-line plain-Uzbek meaning of each family (copy, not data). */
const FAMILY_LINE: Record<Family, string> = {
  narx: "Takliflar boshlang‘ich narxga yopishgan yoki narx tushmagan",
  ishtirok: "Firmalar doim birga qatnashadi, biri doim yutqazadi yoki lotni sherigiga uzatadi",
  vaqt: "Takliflar bir necha daqiqa farq bilan topshirilgan",
  boglanish: "G‘olib va 2-o‘rindagi firma reestrda bog‘liq (bir manzil, ta’sischi, telefon); buyurtmachida bitta firma ustun",
};

/** tr("Qanday hisoblanadi?") (screen8, light). Every number comes from /api/methodology. */
export function MethodologyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { apiRole: role } = useRole();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="method-title"
      className="m-auto max-h-[90dvh] w-[min(820px,calc(100vw-20px))] overflow-hidden rounded-[28px] border border-white bg-transparent p-0 text-ink backdrop:bg-[#c9d6f2]/45 backdrop:backdrop-blur-md"
    >
      {open && <Body role={role} onClose={onClose} />}
    </dialog>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2.5 font-display text-[18px] font-extrabold text-ink sm:text-[20px]">
        <span className="text-primary">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Body({ role, onClose }: { role: "inspector" | "commission"; onClose: () => void }) {
  const { data, loading, error, reload } = useAsync(() => getMethodology(role), [role]);
  const [showAll, setShowAll] = useState(false);
  const [tab, setTab] = useState<"signals" | "vm">("signals");
  const insp = role === "inspector";
  const families = FAMILIES.filter((f) => insp || f !== "boglanish");
  const rt = data?.metrics?.runtime;
  const syn = insp ? data?.metrics?.synthetic : undefined;

  return (
    <div
      className="flex max-h-[90dvh] flex-col rounded-[28px]"
      style={{ background: "linear-gradient(170deg, rgba(255,255,255,0.97), rgba(240,245,255,0.95) 60%, rgba(236,232,255,0.94))", boxShadow: "0 30px 80px -30px rgba(25,45,110,0.45)" }}
    >
      <div className="flex items-center justify-between gap-4 px-5 pb-1 pt-5 sm:px-8 sm:pt-6">
        <h2 id="method-title" className="flex items-center gap-3 font-display text-[24px] font-extrabold tracking-[-0.02em] sm:text-[30px]">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#3f7bff] to-[#144ce6] text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.8)] sm:size-12">
            <IconInfo size={24} />
          </span>
          {tr("Qanday hisoblanadi?")}
        </h2>
        <button type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-ink-2 shadow-sm hover:text-ink">
          <IconX size={20} />
        </button>
      </div>

      <div className="px-5 sm:px-8" role="tablist" aria-label="Bo‘limlar">
        <div className="inline-flex rounded-full border border-white bg-white/70 p-1 shadow-sm">
          {(
            [
              ["signals", tr("Signallar")],
              ["vm", tr("VM-653 qamrovi")],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cx("rounded-full px-4 py-1.5 text-[14px] font-semibold transition-colors", tab === k ? "bg-primary text-white shadow-[0_6px_14px_-6px_rgba(31,91,240,0.8)]" : "text-ink-2 hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-y-auto px-5 pb-2 pt-3 sm:px-8">
        {loading && !data ? (
          <SkeletonRows n={5} h={56} />
        ) : error && !data ? (
          <ErrorState message={error.message} onRetry={reload} />
        ) : data && tab === "vm" ? (
          <VmCoverage data={data} />
        ) : data ? (
          <div className="flex flex-col gap-4 pb-1">
            <WhatWorks data={data} insp={insp} />
            <Section
              icon={
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <rect x="3" y="3" width="8" height="8" rx="2.2" />
                  <rect x="13" y="3" width="8" height="8" rx="2.2" />
                  <rect x="3" y="13" width="8" height="8" rx="2.2" />
                  <rect x="13" y="13" width="8" height="8" rx="2.2" />
                </svg>
              }
              title={`${families.length} ta signal oilasi`}
            >
              <ul className="divide-y divide-[#e6ecf7] rounded-2xl border border-white bg-white/75 px-3 shadow-[0_8px_24px_-18px_rgba(25,45,110,0.4)]">
                {families.map((f) => (
                  <li key={f} className="flex items-center gap-3 py-2">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: FAMILY[f].soft, color: FAMILY[f].color }}>
                      <FamilyGlyph family={f} size={20} />
                    </span>
                    <p className="text-[14.5px] leading-snug text-ink-2">
                      <b className="text-ink">{FAMILY[f].label}:</b> {FAMILY_LINE[f]}
                    </p>
                  </li>
                ))}
              </ul>
              <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className="mt-2 inline-flex items-center gap-1 rounded-lg px-1 text-[13.5px] font-semibold text-primary">
                Barcha signallar ({data.signals.length} ta) <IconChevronDown size={16} className={cx("transition-transform", showAll && "rotate-180")} />
              </button>
              {showAll && (
                <ul className="mt-2 flex flex-col gap-2">
                  {[...data.signals].sort((a, b) => ORDER[strengthOf(a.code)] - ORDER[strengthOf(b.code)]).map((s) => (
                    <li key={s.code} className="rounded-2xl border border-white bg-white/70 px-4 py-3 text-[13.5px]">
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <span style={{ color: FAMILY[s.family]?.color }}>
                          <FamilyGlyph family={s.family} size={14} />
                        </span>
                        <span className="font-semibold text-ink">{s.label}</span>
                        <StrengthBadge strength={strengthOf(s.code)} />
                        {insp && s.weight !== undefined && <span className="text-[12px] text-muted">og‘irlik {s.weight}</span>}
                        {insp && s.hit_rate && (
                          <span className="ml-auto text-[12px] text-muted tabular">
                            {fmtInt(s.hit_rate.applicable)} tadan {fmtInt(s.hit_rate.lots)} ta lotda
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-ink-2">{uz(s.definition)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section icon={<IconCalendar size={24} />} title={insp ? "Navbat qanday tuziladi" : tr("Komissiya nimani ko‘radi")}>
              <div className="flex gap-3 rounded-2xl border border-white bg-white/75 px-4 py-3.5 text-[14.5px] leading-relaxed text-ink-2 shadow-[0_8px_24px_-18px_rgba(25,45,110,0.4)]">
                <span className="mt-0.5 shrink-0 text-primary">
                  <IconCalendar size={22} />
                </span>
                <div>
                  {insp ? (
                    <>
                      <p>
                        {tr("Har kuni shartnomagacha bo‘lgan lotlardan eng yuqori balli")} <b className="text-ink">{data.queue_n ?? "—"} tasi</b> navbatga kiradi. Faqat oldingi ma’lumotlar
                        ishlatiladi.
                      </p>
                      {data.score_rule && <p className="mt-1 text-[13px] text-muted">{uz(data.score_rule)}</p>}

                    </>
                  ) : (
                    <p>{uz(data.commission_view)}</p>
                  )}
                </div>
              </div>
            </Section>

            <Section icon={<IconChart size={24} />} title={tr("Natijalar")}>
              <div className={cx("grid grid-cols-1 gap-2 rounded-2xl border border-white bg-white/75 p-2 shadow-[0_8px_24px_-18px_rgba(25,45,110,0.4)]", syn ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
                {rt && rt.seconds_10k !== undefined && (
                  <ResultTile icon={<IconClock size={20} />}>
                    <b className="font-display text-[18px] text-ink">
                      {fmtInt(rt.lots_10k ?? 10000)} lot · {fmtDec(rt.seconds_10k, 1)} soniyada
                    </b>
                    <span className="block text-[12px] text-muted">{rt.requirement ? `talab: ${rt.requirement}` : "o‘lchangan vaqt"}</span>
                  </ResultTile>
                )}
                {syn && syn.precision_at_20 !== undefined && (
                  <ResultTile icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></svg>}>
                    <span className="block text-[13px] text-ink-2">{tr("Sintetik test")}</span>
                    <b className="font-display text-[18px] text-ink">precision@20 = {fmtDec(syn.precision_at_20, 2)}</b>
                    <span className="block text-[12px] font-semibold text-[#8a5300]">{tr("haqiqiy aniqlik emas")}</span>
                  </ResultTile>
                )}
                {data.metrics?.journalist?.positives ? (
                  <ResultTile icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9-8-8Z" /><circle cx="8.5" cy="8.5" r="1.4" /></svg>}>
                    <span className="block text-[13px] text-ink-2">{tr("Haqiqiy holatlar")}</span>
                    <b className="font-display text-[18px] text-ink">{fmtInt(data.metrics.journalist.positives)} {tr("ta jurnalist loti")}</b>
                    <span className="block text-[12px] text-muted">{tr("taxminiy yorliq; Qo‘mita qarorlari pilotda ulanadi")}</span>
                  </ResultTile>
                ) : null}
              </div>
              {syn?.text && <p className="mt-2 text-[13px] text-muted">{uz(syn.text)}</p>}
            </Section>

            {insp && data.limitations && data.limitations.length > 0 && (
              <details className="rounded-2xl border border-white bg-white/60 px-4 py-3 text-[13.5px] text-ink-2">
                <summary className="cursor-pointer font-semibold text-ink">Cheklovlar ({data.limitations.length})</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {data.limitations.map((l, i) => (
                    <li key={i}>{uz(l)}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : null}
      </div>

      <div className="relative flex flex-col items-center gap-1.5 px-5 pb-4 pt-2 sm:px-8">
        <svg className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full" viewBox="0 0 800 100" preserveAspectRatio="none" aria-hidden>
          <path d="M0,60 C150,20 300,95 450,55 C600,15 700,70 800,40 L800,100 L0,100 Z" fill="var(--primary-soft)" opacity=".55" />
          <path d="M0,80 C200,50 330,105 520,70 C650,48 720,85 800,66 L800,100 L0,100 Z" fill="var(--surface-soft)" opacity=".6" />
        </svg>
        <Button onClick={onClose} className="relative h-11 w-full max-w-[290px] rounded-full text-[16px]">
          {tr("Yopish")}
        </Button>
        <p className="relative flex items-center gap-1.5 text-[13.5px] text-ink-2">
          <IconShield size={17} className="text-primary" /> {tr("Signal, ayblov emas")}
        </p>
      </div>
    </div>
  );
}

const ORDER: Record<Strength, number> = { kuchli: 0, tekshirilmoqda: 1, zaif: 2 };

/** "Qaysi usul ishlaydi": the honest strength of each method family, numbers from metrics.json. */
function WhatWorks({ data, insp }: { data: Methodology; insp: boolean }) {
  const cc = data.metrics?.journalist?.case_control_registry;
  const n = data.metrics?.journalist?.positives;
  const pct = (v?: number) => (v === undefined ? "—" : `${fmtDec(v * 100, 0)}%`);
  const auc = (v?: number) => (v === undefined ? "—" : fmtDec(v, 2));
  const rows: { k: Strength; title: string; text: ReactNode }[] = [
    ...(insp
      ? [
          {
            k: "kuchli" as const,
            title: tr("Reestr bog‘liqligi (g‘olib ↔ 2-o‘rindagi firma)"),
            text: (
              <>
                {tr("Bir manzil, ta’sischi, direktor, telefon yoki email (orginfo.uz).")}{" "}
                <b className="text-ink">
                  {pct(cc?.registry_any_link?.sensitivity)} {tr("vs")} {pct(cc?.registry_any_link?.false_positive_rate)}
                </b>{" "}
                {tr("— jurnalist lotlari va oddiy lotlarda (~20 baravar). Usul @revizor_uzb jurnalistlari holatlarni qanday topishini o‘rganib olingan.")}
              </>
            ),
          },
        ]
      : []),
    {
      k: "tekshirilmoqda",
      title: tr("Paket ichidagi qopqoq, QQS anomaliyasi, bir vaqtda topshirish"),
      text: tr("Bugungi navbatdagi 10 holatni shular to‘ldiradi. Ishlaydi, lekin haqiqiy holatlarda hali tasdiqlanmagan."),
    },
    {
      k: "zaif",
      title: tr("Narx skrinlari (bezak taklif, narxlar to‘planishi, narx tushmagan)"),
      text: insp ? (
        <>
          {tr("Jurnalist lotlarida yolg‘iz o‘zi deyarli ajratmaydi:")} AUC <b className="text-ink">{auc(cc?.score_without_registry?.auc)}</b>, {tr("reestr bilan")} <b className="text-ink">{auc(cc?.score_with_registry?.auc)}</b>;{" "}
          {tr("“≤2 ishtirokchi” belgisi")} {auc(cc?.baseline_le2_bidders?.auc)}. {tr("AUC 0,5 — tasodif darajasi.")}
        </>
      ) : (
        tr("Haqiqiy holatlarda deyarli ajratmaydi. Yordamchi belgi sifatida ko‘rsatiladi.")
      ),
    },
  ];
  return (
    <Section icon={<IconShield size={24} />} title={tr("Qaysi usul ishlaydi")}>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.k} className="rounded-2xl border border-white bg-white/80 px-4 py-3 shadow-[0_8px_24px_-18px_rgba(25,45,110,0.4)]" style={{ borderLeft: `4px solid ${STRENGTH_META[r.k].dot}` }}>
            <div className="flex flex-wrap items-center gap-2">
              <StrengthBadge strength={r.k} />
              <span className="font-semibold text-ink">{r.title}</span>
            </div>
            <p className="mt-1 text-[13.5px] leading-snug text-ink-2">{r.text}</p>
          </li>
        ))}
      </ul>
      {insp && n ? (
        <p className="mt-2 text-[12.5px] text-muted">
          {tr("Tekshirish to‘plami: {n} ta jurnalist loti (taxminiy yorliq) va ularga o‘xshatib tanlangan {c} ta oddiy lot.", { n: fmtInt(n), c: fmtInt(cc?.controls ?? 0) })}
        </p>
      ) : null}
    </Section>
  );
}

function ResultTile({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-3 py-3">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-primary" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 leading-tight">{children}</div>
    </div>
  );
}

/* ---------------- VM 653-son qaror coverage (25 indicators) ---------------- */
type VmStatus = "full" | "partial" | "integration" | "none";
const VM_STATUS: Record<VmStatus, { label: string; bg: string; ink: string }> = {
  full: { label: "to‘liq", bg: "#067647", ink: "#fff" },
  partial: { label: "qisman", bg: "#b54708", ink: "#fff" },
  integration: { label: "integratsiya kerak", bg: "#8fb0ff", ink: "#0f1e45" },
  none: { label: "qamrab olinmagan", bg: "#e3e8f2", ink: "#4b5878" },
};

function vmStatus(s?: string): VmStatus {
  const v = (s ?? "").toLowerCase();
  if (v.startsWith("full") || v.includes("to‘liq") || v.includes("toliq") || v.includes("to'liq")) return "full";
  if (v.startsWith("partial") || v.includes("qisman")) return "partial";
  if (v.startsWith("integr") || v.includes("ulanish")) return "integration";
  return "none";
}

function VmCoverage({ data }: { data: Methodology }) {
  const [hover, setHover] = useState<number | null>(null);
  const items = (data.vm653?.coverage ?? data.vm653_coverage ?? []).map((c, i) => ({ n: c.n ?? c.no ?? i + 1, title: c.title_uz ?? c.title ?? "", status: vmStatus(c.status), note: c.note }));
  const counts = (Object.keys(VM_STATUS) as VmStatus[]).map((k) => [k, items.filter((i) => i.status === k).length] as const);
  const h = hover !== null ? items[hover] : null;
  return (
    <div className="flex flex-col gap-4 pb-1">
      <p className="rounded-2xl border border-[#d7e3ff] bg-[#eef3ff] px-4 py-3 text-[14.5px] font-semibold leading-snug text-[#1d47b8]" lang="uz">
        {data.vm653_note ? uz(data.vm653_note) : "VM 653-son qaror (01.12.2026): AI asosidagi avtomatik tahlil majburiy (5-band)"}
      </p>
      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[#c9d6ef] bg-white/50 px-4 py-6 text-center text-[14px] text-muted">
          25 indikator bo‘yicha qamrov jadvali API’dan hali kelmagan (/api/methodology → vm653.coverage).
        </p>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-2" role="list" aria-label="VM-653 indikatorlari">
            {items.slice(0, 25).map((c, i) => (
              <button
                key={i}
                type="button"
                role="listitem"
                title={`${c.n}-indikator: ${c.title} — ${tr(VM_STATUS[c.status].label)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                className="grid h-12 place-items-center rounded-xl border border-white font-display text-[15px] font-extrabold shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] transition-transform hover:-translate-y-0.5"
                style={{ background: VM_STATUS[c.status].bg, color: VM_STATUS[c.status].ink }}
              >
                {c.n}
              </button>
            ))}
          </div>
          <div className="min-h-[44px] rounded-xl bg-white/70 px-3 py-2 text-[13.5px] text-ink-2" aria-live="polite" lang="uz">
            {h ? (
              <>
                <b className="text-ink">{h.n}-indikator:</b> {uz(h.title)} — <b>{tr(VM_STATUS[h.status].label)}</b>
                {h.note && <span className="text-muted"> · {uz(h.note)}</span>}
              </>
            ) : (
              <span className="text-muted">Katak ustiga olib boring: indikator nomi va holati.</span>
            )}
          </div>
        </>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink-2">
        {counts.map(([k, n]) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className="size-3 rounded" style={{ background: VM_STATUS[k].bg }} aria-hidden />
            {tr(VM_STATUS[k].label)}
            {items.length > 0 && <b className="tabular text-ink">{n}</b>}
          </li>
        ))}
      </ul>
    </div>
  );
}
