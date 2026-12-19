import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { fmtDateDots, fmtSom } from "../../lib/format";
import { regionShort } from "../../lib/regions";
import { maskName, maskText, useMask } from "../../lib/mask";
import { useAsync } from "../../lib/useAsync";
import { tr } from "../../lib/i18n";
import { ErrorState } from "../ui";
import { IconArrowRight, IconCheck, IconExternal, IconX } from "../Icons";
import { LinkDiagram } from "./LinkDiagram";
import { chipsOf, FIELD_ROWS, MATCH_META, RED, RED_SOFT } from "./meta";
import { GroupChip, OriginBadge, WeekendBadge } from "./RiskCard";
import { getRisk, type RiskDetail } from "./riskApi";
import { RIcon } from "./RiskIcons";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.1em] text-faint">{title}</h3>
      {children}
    </section>
  );
}

export function RiskDrawer({ lotId, onClose }: { lotId: string; onClose: () => void }) {
  const masked = useMask();
  const { data: d, loading, error, reload } = useAsync(() => getRisk(lotId, masked), [lotId, masked]);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const ov = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = ov;
      prev?.focus?.();
    };
  }, [onClose]);
  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 });
  }, [lotId]);

  const winner = masked ? "Firma A" : maskName(d?.winner.name) || tr("G‘olib firma");
  const reserve = masked ? "Firma B" : maskName(d?.reserve.name) || tr("2-o‘rindagi firma");
  const customer = d ? (masked ? maskText(d.customer) : d.customer) : "";

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-labelledby="risk-drawer-title">
      <button type="button" aria-label={tr("Yopish")} onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-[#0f1b3d]/30 backdrop-blur-[2px]" />
      <div
        ref={panelRef}
        className="absolute inset-y-0 right-0 w-full overflow-y-auto overscroll-contain bg-[#f7f9fe] shadow-[-30px_0_60px_-30px_rgba(15,27,61,0.45)] sm:w-[600px] sm:rounded-l-[26px]"
      >
        <div className="sticky top-0 z-[2] flex items-start justify-between gap-3 border-b border-[#e3e9f4] bg-[#f7f9fe]/95 px-5 py-3.5 backdrop-blur sm:px-7">
          <div className="flex min-w-0 items-start gap-3">
            <span aria-hidden className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-b from-[#eef3ff] to-[#dbe6ff] text-primary"><RIcon k="doc" size={20} /></span>
            <div className="min-w-0">
              <h2 id="risk-drawer-title" className="line-clamp-2 font-display text-[18px] font-extrabold leading-snug tracking-[-0.01em] text-ink sm:text-[20px]" lang="uz">
                {d ? d.title : tr("Xavf kartochkasi")}
              </h2>
              {d && (
                <p className="mt-0.5 text-[13px] text-muted">
                  {d.region ? regionShort(d.region) : tr("viloyat aniqlanmagan")}
                  {d.amount_som ? ` · ${fmtSom(d.amount_som)}` : ""}
                  {d.n_participants ? ` · ${tr("{n} ishtirokchi", { n: d.n_participants })}` : ""}
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {d && d.methods.length > 0 && (
              <span
                className="hidden items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-bold sm:inline-flex"
                style={{ background: RED_SOFT, color: "#b4231c" }}
                title={tr("Isbotlangan usul: jurnalist lotlarida 21% / 24%, oddiy lotlarda 1% / 5%. Ayblov emas.")}
              >
                <RIcon k="pulse" size={14} /> {tr("kuchli signal")} <span aria-hidden className="ml-0.5 text-faint">ⓘ</span>
              </span>
            )}
            {d && <OriginBadge origin={d.origin} />}
            <button ref={closeRef} type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-ink-2 shadow-sm hover:text-ink" aria-label={tr("Yopish")}>
              <IconX size={20} />
            </button>
          </div>
        </div>

        <div className="px-5 pb-10 pt-4 sm:px-7">
          {error && !d ? (
            <ErrorState message={error.message} onRetry={reload} />
          ) : loading && !d ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <div className="skeleton h-7 w-3/4" />
              <div className="skeleton h-4 w-1/2" />
              <div className="skeleton mt-4 h-[230px] w-full !rounded-[18px]" />
              <div className="skeleton h-[160px] w-full !rounded-[18px]" />
            </div>
          ) : d ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {chipsOf(d).map((k) => (
                  <GroupChip key={k} k={k} />
                ))}
                {d.weekend && <WeekendBadge />}
              </div>
              <p className="mt-1.5 text-[12.5px] text-muted">
                <RIcon k="building" size={13} className="mr-1 inline-block align-[-2px] text-faint" />
                {customer}
                {d.protocol_date ? ` · ${tr("bayonnoma")} ${fmtDateDots(d.protocol_date)}` : ""}
              </p>

              <Section title={tr("Bog‘lanish sxemasi")}>
                <div className="rounded-[20px] border border-white bg-white/80 p-3 shadow-[0_10px_30px_-22px_rgba(25,45,110,0.6)] sm:p-4">
                  <LinkDiagram d={d} winnerName={winner} reserveName={reserve} customer={customer} />
                </div>
              </Section>

              {d.new_pair && <NewPairBlock d={d} />}

              {d.fields && (
              <Section title={tr("Qisqa taqqoslash (g‘olib ↔ 2-o‘rindagi firma)")}>
                <div className="overflow-hidden rounded-[18px] border border-white bg-white/85">
                  <table className="w-full border-collapse text-[13.5px]">
                    <thead>
                      <tr className="bg-[#f1f4fb] text-left text-[12px] font-bold text-ink-2">
                        <th className="px-3 py-2">{tr("Mezon")}</th>
                        <th className="px-3 py-2 text-right">{tr("Mosligi (juftlik)")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {FIELD_ROWS.map(({ field, title, hint }) => {
                        const f = d.fields?.find((x) => x.field === field);
                        const hit = !!f?.match;
                        const ctx = !f?.link;
                        return (
                          <tr key={field} className="border-t border-[#eef1f7]">
                            <td className="px-3 py-2">
                              <span className="font-semibold text-ink">
                                <RIcon k={MATCH_META[field].icon} size={14} className="mr-1.5 inline-block align-[-2px] text-ink-2" />
                                {tr(title)}
                              </span>
                              <span className="ml-1.5 text-[11.5px] text-faint">{tr(hint)}</span>
                            </td>
                            <td className="px-3 py-2 text-right">
                              {hit ? (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12.5px] font-bold" style={ctx ? { background: "#e6e9f2", color: "#2b3a63" } : { background: RED_SOFT, color: "#b4231c" }}>
                                  <IconCheck size={13} /> {tr("mos")}
                                </span>
                              ) : (
                                <span className="text-[13px] text-faint">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[12px] text-faint">
                  {tr("Qiymatlar (manzil, telefon, ism) ko‘rsatilmaydi — faqat juftlik mosligi.")}
                  {d.district ? ` ${tr("Manzil konteksti")}: ${d.district}.` : ""}
                </p>
              </Section>
              )}

              <Section title={tr("Agent xulosasi")}>
                <div className="rounded-[18px] border border-[#f8d5d1] bg-gradient-to-br from-[#fff4f2] to-[#fdecea] px-4 py-3 text-[14.5px] leading-relaxed text-ink" lang="uz">
                  {d.agent_summary_uz}
                  <div className="mt-1 text-[12px] text-faint">{d.disclaimer}</div>
                </div>
              </Section>

              <Section title={tr("Nimani tekshirish kerak")}>
                <ol className="flex flex-col gap-2 rounded-[18px] border border-white bg-white/85 px-4 py-3">
                  {d.checks_uz.slice(0, 3).map((c, i) => (
                    <li key={i} className="flex gap-2.5 text-[14px] leading-snug text-ink" lang="uz">
                      <span aria-hidden className="mt-[7px] size-2 shrink-0 rounded-full bg-primary" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ol>
                {d.vm653.length > 0 && (
                  <p className="mt-3 text-[12px] text-faint" lang="uz">
                    § {d.vm653.map((v) => v.split(":")[0]).join(" · ")}
                  </p>
                )}
              </Section>

              <Section title={tr("Manba")}>
                <div className="flex flex-col gap-1.5 text-[13px] text-ink-2">
                  <a href={d.etender_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline">
                    {tr("etender bayonnoma")} №{d.trade_id ?? d.lot_id} <IconExternal size={14} />
                  </a>
                  {d.new_pair && (
                    <span>
                      {tr("etender bitimlar tarixi (bayonnoma sanasigacha)")}
                    </span>
                  )}
                  {d.source_registry && (
                  <span>
                    {d.source_registry}
                    {d.orginfo_as_of ? `, ${fmtDateDots(d.orginfo_as_of)} ${tr("holatiga")}` : ""}
                    {d.management_as_of ? ` (${tr("rahbar/ta’sischi ma’lumoti")}: ${fmtDateDots(d.management_as_of)})` : ""}
                  </span>
                  )}
                  {d.origin === "agent" && <span className="text-[12.5px] text-faint">{d.credit}</span>}
                </div>
                <Link
                  to={d.lot_page}
                  className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#2a66ff] to-[#1846d1] px-4 text-[14.5px] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(31,91,240,0.7)] hover:from-[#2f6bff]"
                >
                  {tr("To‘liq lot sahifasi")} <IconArrowRight size={17} />
                </Link>
              </Section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Method 2 evidence: prior wins of both firms (deal history cut at the protocol date) + a 12-month strip. */
function NewPairBlock({ d }: { d: RiskDetail }) {
  const i = d.new_pair_info ?? {};
  const h = i.history;
  const row = (label: string, wins: number[] | undefined, bids: number[] | undefined) => (
    <div className="flex items-center gap-2">
      <span className="w-[64px] shrink-0 text-[12px] font-semibold text-ink-2">{label}</span>
      <div className="grid flex-1 grid-cols-12 gap-[3px]">
        {(bids ?? Array(12).fill(0)).map((b, k) => {
          const w = wins?.[k] ?? 0;
          return (
            <span
              key={k}
              className="h-5 rounded-[5px]"
              title={tr("{w} yutuq, {b} ishtirok", { w, b })}
              style={{ background: w > 0 ? RED : b > 0 ? "#9aa6c2" : "#eef1f7" }}
            />
          );
        })}
      </div>
    </div>
  );
  return (
    <Section title={tr("Yangi juftlik")}>
      <div className="rounded-[18px] border border-white bg-white/80 px-4 py-3">
        <p className="text-[14px] text-ink" lang="uz">
          <b>{tr("G‘olib")}:</b> {tr("oldin {n} marta yutgan", { n: i.winner_prior_wins ?? 0 })} · <b>{tr("2-o‘rindagi firma")}:</b>{" "}
          {tr("oldin {n} marta yutgan", { n: i.reserve_prior_wins ?? 0 })}
          {i.reserve_prior_bids ? ` (${tr("{n} marta qatnashgan", { n: i.reserve_prior_bids })})` : ""}
        </p>
        {h && (
          <div className="mt-3 flex flex-col gap-1.5">
            {row(tr("G‘olib"), h.winner_wins, h.winner_bids)}
            {row(tr("2-o‘rin"), h.reserve_wins, h.reserve_bids)}
            <div className="flex items-center justify-between pl-[72px] text-[11px] text-faint">
              <span>{tr("12 oy oldin")}</span>
              <span className="flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: "#9aa6c2" }} /> {tr("qatnashgan")}
                <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: RED }} /> {tr("yutgan")}
              </span>
              <span>{tr("bayonnoma")}</span>
            </div>
          </div>
        )}
        <p className="mt-2 text-[12px] text-faint">{tr("Jurnalist lotlarida 24%, oddiy lotlarda 5% uchraydi.")}</p>
      </div>
    </Section>
  );
}
