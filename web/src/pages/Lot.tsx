import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { ApiError, getLot, NotFoundError, postCommissionReport, postDecision } from "../api";
import { useAsync } from "../lib/useAsync";
import type { AuditEntry, CommissionAction, DecisionAction, Family, LotDetail } from "../types";
import { FAMILIES } from "../lib/risk";
import { fmtDateDots, fmtInt, fmtTime, uz } from "../lib/format";
import { regionMeta } from "../lib/regions";
import { familyFired, firmLetters, fired, strongestPair } from "../lib/evidence";
import { Button, ButtonLink, cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { PriceChart } from "../components/lot/PriceChart";
import { SubmitTimeline } from "../components/lot/SubmitTimeline";
import { getMask, maskName, maskText, registerFirms } from "../lib/mask";
import { AgentLotChip, AgentOnlyLot, AgentPanel } from "../components/lot/AgentLot";
import { DECISION_LABEL, LotHeaderCard, redBtn, StickyDecisionBar } from "../components/lot/LotTop";
import { EvidenceCard, SourceLinks } from "../components/lot/EvidenceCard";
import { RequirementsPanel } from "../components/lot/RequirementsPanel";
import { LotAgentSteps } from "../components/lot/AgentSteps";
import { markViewed } from "../components/QueueRows";
import { actionLabel, AuditLog, Card, NoProtocol, PairFacts, SignalDetails, useToast } from "../components/lot/parts";
import {
  IconArrowLeft,
  IconBuilding,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconCoins,
  IconFlag,
  IconInfo,
  IconLink,
  IconPlay,
  IconPrint,
  IconSend,
  IconShield,
  IconUsers,
  IconX,
} from "../components/Icons";
import { tr } from "../lib/i18n";

export default function LotPage() {
  const { lotId = "" } = useParams();
  const { apiRole: role } = useRole(); // agency sees the inspector-level lot view
  // keyed: a role switch must never render one role's payload in the other role's view
  return <LotLoader key={`${role}-${lotId}`} lotId={lotId} role={role} />;
}

function LotLoader({ lotId, role }: { lotId: string; role: "inspector" | "commission" }) {
  const { data, loading, error, reload } = useAsync(() => getLot(role, lotId), [role, lotId]);
  const back = role === "inspector" ? "Navbat" : tr("Lotlarim");
  if (loading && !data)
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <div className="skeleton h-[220px] !rounded-[22px]" />
        <SkeletonRows n={2} h={160} />
      </div>
    );
  if (error && !data)
    return error instanceof NotFoundError ? (
      <GlassCard className="mx-auto max-w-lg">
        <EmptyState title={tr("Lot topilmadi")} hint={`Lot ${lotId} ma’lumotlar bazasida yo‘q.`} action={<ButtonLink to="/navbat">{back}ga qaytish</ButtonLink>} />
      </GlassCard>
    ) : (
      <GlassCard>
        <ErrorState message={error.message} onRetry={reload} />
      </GlassCard>
    );
  if (!data) return null;
  // a lot only the NeoTech agent found (not in our data): inspector-only view from agent_cases (API 404s for commission)
  if (data.agent_only) return role === "inspector" ? <AgentOnlyLot d={data} /> : null;
  return role === "inspector" ? <InspectorLot d={data} /> : <CommissionLot d={data} />;
}

/* ====================================================================== */
/* Inspector: evidence board                                               */
/* ====================================================================== */

function BatchChip({ d }: { d: LotDetail }) {
  if (!d.batch_size || d.batch_size <= 1) return null;
  const others = d.batch_lot_ids.filter((x) => x !== d.lot_id);
  return (
    <details className="group relative">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-[#d9e2f3] bg-white/90 px-2.5 py-1 text-[12.5px] font-semibold text-ink-2 hover:bg-white">
        Paket · {fmtInt(d.batch_size)} lot <span className="text-muted transition-transform group-open:rotate-180">▾</span>
      </summary>
      <ul className="glass-strong absolute left-0 z-30 mt-2 max-h-64 w-60 overflow-y-auto p-1.5">
        {others.map((id) => (
          <li key={id}>
            <Link to={`/lot/${id}`} className="block rounded-lg px-3 py-1.5 text-[13px] tabular text-ink hover:bg-primary-soft">
              Lot {id}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

function useRegisterBidders(d: LotDetail, letters: Map<string, string>) {
  registerFirms(d.bids.map((b) => [b.name, `Firma ${letters.get(b.firm_id) ?? "?"}`] as [string, string]));
  if (d.winner) registerFirms([[d.winner, maskName(d.winner)]]);
}

function InspectorLot({ d }: { d: LotDetail }) {
  const letters = useMemo(() => firmLetters(d.bids), [d.bids]);
  useRegisterBidders(d, letters);
  const [open, setOpenState] = useState<Set<Family>>(() => new Set(FAMILIES.filter((f) => familyFired(d, f))));
  const [more, setMore] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<DecisionAction | null>(null);
  const [decision, setDecision] = useState<AuditEntry | null>(d.decision ?? null);
  const [audit, setAudit] = useState<AuditEntry[]>(d.audit ?? []);
  const [toast, showToast] = useToast();
  const [sheet, setSheet] = useState<DecisionAction | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [prefilled, setPrefilled] = useState(false);

  // "Ko‘rilmoqda" in the queue: this lot (and its package) was opened by the inspector
  useEffect(() => {
    markViewed(d.batch_lot_ids?.length ? d.batch_lot_ids : [d.lot_id]);
  }, [d.lot_id, d.batch_lot_ids]);

  /** "Qo‘shimcha ma’lumot so‘rash": first click prefills an editable reason from the strongest group; the next sends. */
  const askInfo = (mobile: boolean) => {
    if (!reason.trim()) {
      setReason(infoReason(d));
      setPrefilled(true);
      setErr(null);
      if (mobile) setSheet("info_request");
      else
        window.setTimeout(() => {
          taRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          taRef.current?.focus({ preventScroll: true });
        }, 0);
      return;
    }
    if (mobile) setSheet("info_request");
    else void submit("info_request");
  };

  const narxFired = familyFired(d, "narx");
  const pair = strongestPair(d);
  const pr = fired(d.signals.ishtirok).find((c) => c.code === "perennial_runner_up");
  const loserName = pair ? (pair.a_wins >= pair.b_wins ? pair.b : pair.a) : null;
  const firmStat = (pr?.evidence?.firms as { firm: string; prior_reserve: number; prior_wins: number }[] | undefined)?.find((f) => f.firm === loserName);
  const reserveStat = firmStat ? { reserve: firmStat.prior_reserve, wins: firmStat.prior_wins } : null;
  const region = regionMeta(d.region)?.full ?? d.region_name ?? "Viloyat aniqlanmagan";
  const nFired = FAMILIES.reduce((n, f) => n + fired(d.signals[f]).length, 0);

  const setOpen = (f: Family, v: boolean) =>
    setOpenState((s) => {
      const n = new Set(s);
      if (v) n.add(f);
      else n.delete(f);
      return n;
    });

  const submit = async (action: DecisionAction) => {
    if (reason.trim().length < 10) {
      setErr("Qaror sababini yozing (kamida 10 belgi).");
      taRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      taRef.current?.focus({ preventScroll: true });
      return;
    }
    setErr(null);
    setBusy(action);
    try {
      const res = (await postDecision(d.lot_id, action, reason.trim())) as { at?: string; audit_entry?: AuditEntry };
      const entry: AuditEntry = res.audit_entry ?? { at: res.at ?? new Date().toISOString(), lot_id: d.lot_id, role: "inspector", action, reason: reason.trim() };
      setDecision(entry);
      setAudit((a) => [...a, entry]);
      setReason("");
      setPrefilled(false);
      showToast("Jurnalga yozildi");
    } catch (e) {
      setErr(e instanceof ApiError ? `Yuborilmadi: ${e.message}` : "Yuborilmadi. Tarmoqni tekshirib, qayta urinib ko‘ring.");
    } finally {
      setBusy(null);
    }
  };

  const decisionPill = decision ? (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold",
        decision.action === "investigate" ? "bg-primary text-white" : decision.action === "info_request" ? "bg-[#fff3dc] text-[#94530a]" : "bg-[#eef1f7] text-ink-2",
      )}
    >
      {decision.action === "investigate" ? <IconPlay size={12} /> : decision.action === "info_request" ? <IconInfo size={13} /> : <IconX size={13} />}
      {actionLabel(decision.action)} · {fmtLocal(decision.at)}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-white/80 px-3 py-1 text-[13px] font-medium text-ink-2">{d.status}</span>
  );

  return (
    <div className="flex flex-col gap-5 pb-[calc(140px+env(safe-area-inset-bottom))] lg:pb-0">
      <PrintHeader d={d} />
      <p className="-mb-3 text-right text-[12px] text-muted">{tr("Prototip — natijalar xavf signali, ayblov emas")}</p>

      {/* 1. Header */}
      <LotHeaderCard
        d={d}
        region={region}
        amount={d.amount_som}
        top={
          <Link to="/navbat" className="no-print mb-3 inline-flex items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline">
            <IconArrowLeft size={16} /> {tr("Navbat")}
          </Link>
        }
        actions={
          <div className="no-print hidden w-[272px] shrink-0 flex-col gap-2 lg:flex">
            <button type="button" className={cx(redBtn, "h-11 w-full text-[15px]")} onClick={() => submit("investigate")} disabled={!!busy}>
              <IconShield size={17} /> {busy === "investigate" ? "Yuborilmoqda…" : tr(DECISION_LABEL.investigate)}
            </button>
            <Button variant="secondary" className="h-11 w-full text-[15px]" onClick={() => askInfo(false)} disabled={!!busy}>
              <IconInfo size={16} /> {busy === "info_request" ? "Yuborilmoqda…" : tr(DECISION_LABEL.info_request)}
            </Button>
            <Button variant="secondary" className="h-11 w-full text-[15px]" onClick={() => submit("dismiss")} disabled={!!busy}>
              <IconX size={16} /> {busy === "dismiss" ? "Yuborilmoqda…" : tr(DECISION_LABEL.dismiss)}
            </Button>
            <Button variant="secondary" className="h-11 w-full text-[15px]" onClick={() => openReport(d)}>
              <IconPrint size={17} /> {tr("Ma’lumotnomani yuklash")}
            </Button>
          </div>
        }
      >
        {decisionPill}
        {d.agent && <AgentLotChip a={d.agent} />}
        {d.from_commission && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[12.5px] font-semibold text-white">
            <IconFlag size={12} /> {tr("Komissiyadan")}
          </span>
        )}
        <BatchChip d={d} />
        {(d.groups ?? []).map((g) => (
          <Link key={g.group_id} to={`/guruh/${g.group_id}`} className="no-print inline-flex items-center gap-1 rounded-full border border-[#d9e2f3] bg-white/90 px-2.5 py-1 text-[12.5px] font-semibold text-ink-2 hover:bg-white">
            <IconUsers size={13} /> Guruh {g.group_id}
          </Link>
        ))}
      </LotHeaderCard>

      {/* 2. Source links */}
      <SourceLinks d={d} letters={letters} />

      {/* 3-4. Evidence card with the points badge */}
      <EvidenceCard d={d} letters={letters} />

      {/* NeoTech requirements-analysis agent (rendered only when the API sends `requirements`) */}
      <RequirementsPanel d={d} />

      {/* the agent's own steps for this lot (only when the agent feed has events for it) */}
      <LotAgentSteps lotId={d.lot_id} />

      <div className="no-print flex flex-wrap gap-2 lg:hidden">
        <Button variant="secondary" className="h-10 flex-1" onClick={() => openReport(d)}>
          <IconPrint size={16} /> {tr("Ma’lumotnomani yuklash")}
        </Button>
      </div>

      {/* 5. Everything that gives no points: one collapsed section */}
      <section aria-labelledby="more-title" className="glass !rounded-[22px]">
        <h2 id="more-title">
          <button
            type="button"
            onClick={() => setMore((v) => !v)}
            aria-expanded={more}
            aria-controls="more-body"
            className="flex w-full items-center gap-3 px-4 py-4 text-left sm:px-6"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-primary shadow-[0_4px_12px_-8px_rgba(25,45,110,0.4)]">
              <IconInfo size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-display text-[17px] font-bold leading-snug text-ink">{tr("Qo‘shimcha ma’lumot (ball bermaydi)")}</span>
              <span className="block text-[12.5px] text-muted">
                {tr("Narxlar, takliflar vaqti, juftlik tarixi va boshqa signallar")}
                {nFired > 0 ? ` · ${tr("{n} ta signal", { n: nFired })}` : ""}
              </span>
            </span>
            <IconChevronDown size={20} className={cx("shrink-0 text-primary transition-transform", more && "rotate-180")} />
          </button>
        </h2>
        {more && (
          <div id="more-body" className="flex flex-col gap-5 border-t border-white/80 px-3 pb-4 pt-4 sm:px-5 sm:pb-5">
            <AgentPanel d={d} />
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Card title={tr("Takliflar boshlang‘ich narxga nisbatan")} subtitle={d.has_protocol ? `${d.bids.length} ta taklif · ${d.valuation ?? "bayonnoma"}` : undefined} icon={<IconCoins size={20} />}>
                {d.has_protocol && d.bids.some((b) => b.pct_of_start !== null) ? (
                  <PriceChart bids={d.bids} letters={letters} startAmount={d.start_amount} variant="inspector" coverHighlight={narxFired} />
                ) : (
                  <NoProtocol />
                )}
              </Card>
              <div className="flex min-w-0 flex-col gap-5">
                <Card title={tr("Topshirish vaqti")} subtitle={tr("Takliflar vaqt tartibida · oraliqlar real vaqtda")} icon={<IconClock size={20} />}>
                  {d.has_protocol ? <SubmitTimeline bids={d.bids} letters={letters} highlight={familyFired(d, "vaqt")} /> : <NoProtocol />}
                </Card>
                <Card title={tr("Juftlik tarixi")} icon={<IconUsers size={20} />}>
                  {pair && pair.together > 0 ? (
                    <PairFacts pair={pair} letters={letters} reserveStat={reserveStat} inspector />
                  ) : d.has_protocol ? (
                    <p className="text-[13.5px] text-muted">{tr("Bu lotdagi firmalar oldingi bayonnomalarda birga qatnashmagan.")}</p>
                  ) : (
                    <NoProtocol />
                  )}
                </Card>
              </div>
            </div>
            <div>
              <h3 className="mb-3 px-1 font-display text-[17px] font-bold text-ink">{tr("Boshqa signallar")}</h3>
              <SignalDetails d={d} families={FAMILIES} open={open} setOpen={setOpen} inspector />
            </div>
          </div>
        )}
      </section>

      {/* 6. mobile sticky decision bar: opens the reason sheet (reason is mandatory) */}
      <StickyDecisionBar onInvestigate={() => setSheet("investigate")} onInfo={() => askInfo(true)} onDismiss={() => setSheet("dismiss")} busy={!!busy} />

      {/* mobile decision bottom sheet */}
      {sheet && (
        <div className="no-print fixed inset-0 z-50 flex items-end bg-[#13234b]/25 backdrop-blur-[2px] lg:hidden" onClick={(e) => e.target === e.currentTarget && setSheet(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="glass-strong fade-up w-full !rounded-b-none !rounded-t-[26px] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#cfd8ea]" aria-hidden />
            <h2 id="sheet-title" className="font-display text-[19px] font-extrabold text-ink">
              {tr(DECISION_LABEL[sheet])}
            </h2>
            <label htmlFor="reason-m" className="mt-3 block text-[14px] font-semibold text-ink">
              {tr("Qaror sababi")} <span className="text-coral">*</span>
            </label>
            <textarea
              id="reason-m"
              autoFocus
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (err && e.target.value.trim().length >= 10) setErr(null);
              }}
              rows={4}
              aria-invalid={!!err}
              placeholder={tr("Kamida 10 belgi: nega shunday qaror qilindi?")}
              className={cx("mt-1.5 w-full rounded-2xl border bg-white px-4 py-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2", err ? "border-coral focus-visible:ring-coral" : "border-white focus-visible:ring-primary")}
            />
            <p className={cx("mt-1 text-[13px]", err ? "font-semibold text-coral" : "text-muted")}>
              {err ?? (sheet === "info_request" && prefilled ? tr("Sabab tayyorlandi: kerak bo‘lsa tahrirlang.") : tr("Sabab majburiy, jurnalga yoziladi."))}
            </p>
            <div className="mt-3 flex gap-2">
              <Button variant="secondary" className="h-12 flex-1" onClick={() => setSheet(null)}>
                {tr("Bekor qilish")}
              </Button>
              <Button
                className="h-12 flex-[1.6]"
                disabled={!!busy}
                onClick={async () => {
                  if (reason.trim().length < 10) {
                    setErr("Qaror sababini yozing (kamida 10 belgi).");
                    return;
                  }
                  await submit(sheet);
                  setSheet(null);
                }}
              >
                {busy ? "Yuborilmoqda…" : tr("Tasdiqlash")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 7. Decision + audit */}
      <GlassCard className="no-print p-4 lg:hidden">
        <AuditLog entries={audit} />
      </GlassCard>
      <GlassCard className="no-print hidden gap-6 p-5 sm:p-6 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div>
          <label htmlFor="reason" className="font-display text-[16px] font-bold text-ink">
            {tr("Qaror sababi")} <span className="text-coral">*</span>
          </label>
          <textarea
            id="reason"
            ref={taRef}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (err && e.target.value.trim().length >= 10) setErr(null);
            }}
            required
            minLength={10}
            maxLength={2000}
            rows={4}
            aria-invalid={!!err}
            aria-describedby="reason-help"
            placeholder={tr("Masalan: g‘olib va 2-o‘rindagi firmaning ta’sischisi bir — tekshiruv kerak.")}
            className={cx(
              "mt-2 w-full resize-y rounded-2xl border bg-white/80 px-4 py-3 text-[14.5px] text-ink placeholder:text-faint focus:bg-white focus:outline-none focus-visible:ring-2",
              err ? "border-coral focus-visible:ring-coral" : "border-white focus-visible:ring-primary",
            )}
          />
          <div id="reason-help" className="mt-1 flex items-center justify-between text-[12.5px]">
            <span className={err ? "font-semibold text-coral" : prefilled ? "font-semibold text-[#94530a]" : "text-muted"}>
              {err ?? (prefilled ? tr("Sabab tayyorlandi: tahrirlang va «Qo‘shimcha ma’lumot so‘rash» ni yana bosing.") : tr("Sabab majburiy, jurnalga yoziladi."))}
            </span>
            <span className="text-muted tabular">{reason.trim().length} / 10+</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <Button onClick={() => submit("investigate")} disabled={!!busy}>
              <IconPlay size={13} /> {tr(DECISION_LABEL.investigate)}
            </Button>
            <Button variant="secondary" onClick={() => askInfo(false)} disabled={!!busy}>
              <IconInfo size={15} /> {tr(DECISION_LABEL.info_request)}
            </Button>
            <Button variant="secondary" onClick={() => submit("dismiss")} disabled={!!busy}>
              <IconX size={15} /> {tr(DECISION_LABEL.dismiss)}
            </Button>
          </div>
        </div>
        <div className="lg:border-l lg:border-white/80 lg:pl-6">
          <AuditLog entries={audit} />
        </div>
      </GlassCard>
      {toast}
    </div>
  );
}

/** Editable reason for an info request, from the strongest matched group (api/points.py next_step group). */
const INFO_REASON: Record<string, string> = {
  A: "Tender sanasidagi ta’sischilar tarkibini tasdiqlovchi ma’lumot kerak",
  A_dir: "Tender sanasidagi rahbar (direktor) tarkibini tasdiqlovchi ma’lumot kerak",
  B: "Tender sanasidagi telefon va email egasini tasdiqlovchi ma’lumot kerak",
  C: "Yuridik manzil turini tasdiqlovchi ma’lumot kerak: biznes markazmi yoki bitta xonadonmi",
  D: "Ikki firmaning oldingi ishtiroki va reestr ma’lumotlarini tasdiqlovchi ma’lumot kerak",
};
function infoReason(d: LotDetail): string {
  const g = d.points?.groups.find((x) => x.points > 0 && x.status === "matched");
  const firms = "(g‘olib va 2-o‘rindagi firma)";
  if (!g) return `G‘olib va 2-o‘rindagi firma haqida qo‘shimcha ma’lumot kerak: tender sanasidagi ta’sischi, rahbar va manzil.`;
  const dirOnly = g.key === "A" && g.fields.some((f) => f.field === "same_director" && f.match) && !g.fields.some((f) => f.field !== "same_director" && f.match);
  return `${tr(INFO_REASON[dirOnly ? "A_dir" : g.key] ?? INFO_REASON.D)} ${firms}.`;
}

function openReport(d: LotDetail) {
  // Demo niqobi: the PDF masks company names too (server side, same letters as the page)
  if (d.report_url) window.open(getMask() ? `${d.report_url}${d.report_url.includes("?") ? "&" : "?"}demo=1` : d.report_url, "_blank", "noopener");
  else window.print();
}

function fmtLocal(iso: string) {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return `${fmtDateDots(iso)} ${fmtTime(iso)}`;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(t.getDate())}.${p(t.getMonth() + 1)} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

function PrintHeader({ d }: { d: LotDetail }) {
  return (
    <div className="print-only mb-2 border-b border-[#ccd] pb-2">
      <div className="text-[18px] font-bold">Risk · Ma’lumotnoma</div>
      <div className="text-[12px]">
        Lot {d.lot_id} · chop etildi {fmtLocal(new Date().toISOString())} · {d.disclaimer}
      </div>
    </div>
  );
}

/* ====================================================================== */
/* Commission: facts before the vote (screen5-komissiya-main)              */
/* ====================================================================== */

/** Procurement process with the Risk check as the current step (commission view). */
function ProcessBar() {
  const steps = ["E’lon", "Takliflar", "Baholash", "Risk tekshiruvi", "Bayonnoma", "Shartnoma"];
  const current = 3;
  return (
    <nav aria-label={tr("Xarid jarayoni")} className="glass no-scrollbar overflow-x-auto !rounded-[18px] px-3 py-3 sm:px-4">
      <ol className="flex min-w-[620px] items-center">
        {steps.map((s, i) => {
          const done = i < current;
          const cur = i === current;
          return (
            <li key={s} className="flex flex-1 items-center last:flex-none" aria-current={cur ? "step" : undefined}>
              <span
                className={cx(
                  "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-[13.5px] font-semibold",
                  cur ? "bg-gradient-to-b from-[#2a66ff] to-[#1846d1] text-white shadow-[0_8px_18px_-8px_rgba(31,91,240,0.8)]" : done ? "bg-white/85 text-ink" : "text-muted",
                )}
              >
                <span className={cx("grid size-5 place-items-center rounded-full text-[11px] font-bold", cur ? "bg-white/25" : done ? "bg-[#e2f7ee] text-[#0f7a4f]" : "bg-[#eef1f7]")}>
                  {done ? "✓" : i + 1}
                </span>
                {tr(s)}
              </span>
              {i < steps.length - 1 && <span className={cx("mx-1.5 h-[2px] flex-1 rounded-full", i < current ? "bg-[#9fd9c4]" : "bg-[#dbe3f1]")} aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function CommissionLot({ d }: { d: LotDetail }) {
  const letters = useMemo(() => firmLetters(d.bids), [d.bids]);
  useRegisterBidders(d, letters);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<CommissionAction | null>(null);
  const [done, setDone] = useState<AuditEntry | null>(d.commission_action ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  // v2.1 commission payload carries pair_facts (no ids); fall back to pair_history for older payloads
  const pf = [...(d.pair_facts ?? [])].sort((x, y) => y.together - x.together)[0];
  // pair_facts has names only: resolve them to bid firm_ids so the card uses the same "A/B firma" letters as the charts
  const idByName = new Map(d.bids.map((b) => [b.name, b.firm_id]));
  const pair = strongestPair(d) ?? (pf ? { a: pf.a, b: pf.b, a_id: idByName.get(pf.a) ?? pf.a, b_id: idByName.get(pf.b) ?? pf.b, together: pf.together, a_wins: 0, b_wins: 0, history: [] } : null);
  const showPair = !!pair && pair.together >= 2;
  const region = regionMeta(d.region)?.full ?? d.region_name ?? "Viloyat aniqlanmagan";

  const act = async (action: CommissionAction) => {
    setBusy(action);
    setErr(null);
    try {
      const res = (await postCommissionReport(d.lot_id, action, comment.trim() || undefined)) as { at?: string };
      setDone({ at: res.at ?? new Date().toISOString(), lot_id: d.lot_id, role: "commission", action, reason: comment.trim() || null });
      showToast(action === "report" ? "Xabar Qo‘mitaga yuborildi" : tr("Jurnalga yozildi"));
    } catch (e) {
      setErr(e instanceof ApiError ? `Yuborilmadi: ${e.message}` : "Yuborilmadi. Qayta urinib ko‘ring.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Link to="/navbat" className="inline-flex w-fit items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline">
        <IconArrowLeft size={16} /> {tr("Lotlarim")}
      </Link>
      <ProcessBar />
      {/* simple facts header: no score, no ring for the commission */}
      <LotHeaderCard d={d} region={region} amount={d.start_amount} amountLabel={tr("Boshlang‘ich narx")}>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-3 py-1 text-[12.5px] font-semibold text-ink-2">
          <IconCalendar size={13} className="text-muted" /> <span className="tabular">{fmtDateDots(d.protocol_date)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef3ff] px-3 py-1 text-[12.5px] font-semibold text-[#1d47b8]">
          <IconUsers size={13} /> {tr("Ishtirokchilar haqida faktlar · ovoz berishdan oldin")}
        </span>
      </LotHeaderCard>

      <div className={cx("grid grid-cols-1 gap-5", showPair ? "lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,0.75fr)]" : "lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]")}>
        <Card title={tr("Takliflar boshlang‘ich narxga nisbatan")} icon={<IconCoins size={20} />}>
          {d.has_protocol && d.bids.some((b) => b.pct_of_start !== null) ? (
            <PriceChart bids={d.bids} letters={letters} startAmount={d.start_amount} variant="commission" coverHighlight={false} />
          ) : (
            <NoProtocol />
          )}
        </Card>
        <Card title={tr("Topshirish vaqti")} icon={<IconClock size={20} />}>
          {d.has_protocol ? <SubmitTimeline bids={d.bids} letters={letters} highlight={false} /> : <NoProtocol />}
        </Card>
        {showPair && pair && (
          <GlassCard className="flex flex-col p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-primary shadow-[0_4px_12px_-6px_rgba(25,45,110,0.35)]">
                <IconLink size={20} />
              </span>
              <h2 className="font-display text-[19px] font-bold leading-snug text-ink">Bu firmalar avval {pair.together} marta birga qatnashgan</h2>
            </div>
            <div className="mt-auto flex items-center justify-center gap-3 pt-6">
              {[{ id: pair.a_id, n: pair.a }, { id: pair.b_id, n: pair.b }].sort((x, y) => (letters.get(x.id) ?? x.n).localeCompare(letters.get(y.id) ?? y.n)).map((f, i) => (
                <div key={f.id} className="flex items-center gap-3">
                  {i === 1 && <span className="text-[22px] text-primary" aria-hidden>↔</span>}
                  <div className="text-center">
                    <span className="mx-auto grid size-16 place-items-center rounded-full bg-white text-primary shadow-[0_8px_20px_-10px_rgba(25,45,110,0.4)]">
                      <IconBuilding size={28} />
                    </span>
                    <div className="mt-1.5 max-w-[7rem] truncate text-[12.5px] font-semibold text-ink-2" title={maskName(f.n)}>
                      {letters.get(f.id) ? `${letters.get(f.id)} firma` : maskName(f.n)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        )}
      </div>

      {/* Bog'liqlik (reestr) faktlari komissiyaga ko'rsatilmaydi: RegistryCompare faqat inspektor sahifasida. */}

      {d.facts && d.facts.length > 0 && (
        <GlassCard className="p-5 sm:p-6">
          <h2 className="font-display text-[18px] font-bold text-ink">{tr("Faktlar")}</h2>
          <ul className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
            {d.facts.map((f, i) => {
              const label = typeof f === "string" ? null : f.label;
              const text = typeof f === "string" ? f : f.text ?? (f.value !== undefined ? String(f.value) : "");
              return (
                <li key={i} className="flex gap-2.5 rounded-xl bg-white/70 px-3 py-2.5 text-[14px] text-ink-2">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />
                  <span>
                    {label && <b className="text-ink">{maskText(uz(label))}: </b>}
                    {maskText(uz(text))}
                  </span>
                </li>
              );
            })}
          </ul>
        </GlassCard>
      )}

      <div className="glass flex items-start gap-3 !rounded-[18px] !border-[#d7e3ff] px-5 py-4 text-[14.5px] text-ink-2" style={{ background: "linear-gradient(180deg, rgba(232,239,255,0.92), rgba(221,232,255,0.85))" }}>
        <span className="mt-0.5 text-primary">
          <IconInfo size={20} />
        </span>
        <p>{tr("Bu ma’lumot bayonnomadagi ochiq faktlardan olingan. G‘olibni komissiya belgilangan mezonlar bo‘yicha aniqlaydi.")}</p>
      </div>

      <GlassCard className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div>
          <label htmlFor="comm-comment" className="font-display text-[16px] font-bold text-ink">
            {tr("Izoh (ixtiyoriy)")}
          </label>
          <div className="relative mt-2">
            <textarea
              id="comm-comment"
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, 500))}
              maxLength={500}
              rows={4}
              disabled={!!done}
              placeholder={tr("Masalan, takliflar, vaqt yoki ishtirok haqidagi qo‘shimcha mulohaza…")}
              className="w-full resize-y rounded-2xl border border-white bg-white/80 px-4 pb-7 pt-3 text-[14.5px] text-ink placeholder:text-faint focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
            <span className="pointer-events-none absolute bottom-3 right-4 text-[12px] text-muted tabular">{comment.length} / 500</span>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-3 lg:border-l lg:border-white/80 lg:pl-6">
          {done ? (
            <div className="fade-up rounded-2xl border border-[#cfe0ff] bg-[#eef3ff] px-4 py-4" role="status">
              <div className="flex items-center gap-2 font-display text-[16px] font-bold text-ink">
                <span className="grid size-7 place-items-center rounded-full bg-primary text-white">
                  <IconCheck size={15} />
                </span>
                {done.action === "report" ? "Xabar Qo‘mitaga yuborildi" : tr("Jurnalga yozildi")}
              </div>
              <p className="mt-1 text-[13px] text-ink-2">
                {actionLabel(done.action)} · {fmtLocal(done.at)}
              </p>
            </div>
          ) : null}
          <Button className="h-12 w-full text-[15px]" onClick={() => act("report")} disabled={!!busy || !!done}>
            <IconSend size={17} /> {busy === "report" ? "Yuborilmoqda…" : tr("Qo‘mitaga xabar berish")}
          </Button>
          <Button variant="secondary" className="h-12 w-full text-[15px]" onClick={() => act("no_signal")} disabled={!!busy || !!done}>
            <IconCheck size={17} /> {busy === "no_signal" ? "Yozilmoqda…" : tr("Belgi yo‘q, davom etish")}
          </Button>
          {err && (
            <p className="text-[13px] font-semibold text-coral" role="alert">
              {err}
            </p>
          )}
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <IconInfo size={16} /> {tr("Har ikki harakat jurnalga yoziladi.")}
          </p>
        </div>
      </GlassCard>
      {toast}
    </div>
  );
}
