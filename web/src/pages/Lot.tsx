import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useRole } from "../context/RoleContext";
import { ApiError, getLot, NotFoundError, postCommissionReport, postDecision } from "../api";
import { useAsync } from "../lib/useAsync";
import type { AuditEntry, CommissionAction, DecisionAction, Family, LotDetail } from "../types";
import { FAMILIES } from "../lib/risk";
import { clean, fmtDateDots, fmtInt, fmtTime, isCyrillic, uz } from "../lib/format";
import { regionMeta } from "../lib/regions";
import { familyFired, firmLetters, fired, registryHits, strongestPair } from "../lib/evidence";
import { Button, ButtonLink, cx, EmptyState, ErrorState, GlassCard, IconTile, RiskRing, scoreBand, SkeletonRows, StrengthBadge } from "../components/ui";
import { PriceChart } from "../components/lot/PriceChart";
import { SubmitTimeline } from "../components/lot/SubmitTimeline";
import { RegistryCompare } from "../components/lot/RegistryCompare";
import { getMask, maskName, maskText, registerFirms } from "../lib/mask";
import { strengthOf } from "../lib/strength";
import { AgentLotChip, AgentOnlyLot, AgentPanel } from "../components/lot/AgentLot";
import { actionLabel, AuditLog, Card, FamilyTiles, NoProtocol, PairFacts, SignalDetails, useToast, vmRefs, Vm653Chips } from "../components/lot/parts";
import { getMethodologyCached } from "../api";
import {
  IconArrowLeft,
  IconBuilding,
  IconCalendar,
  IconCheck,
  IconClock,
  IconCoins,
  IconDoc,
  IconExternal,
  IconFlag,
  IconInfo,
  IconLink,
  IconPin,
  IconPlay,
  IconPrint,
  IconSend,
  IconUsers,
  IconX,
} from "../components/Icons";
import { tr } from "../lib/i18n";

export default function LotPage() {
  const { lotId = "" } = useParams();
  const { role } = useRole();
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

function MetaItem({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-[14px] text-ink-2">
      <span className="shrink-0 text-muted">{icon}</span>
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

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
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<DecisionAction | null>(null);
  const [decision, setDecision] = useState<AuditEntry | null>(d.decision ?? null);
  const [audit, setAudit] = useState<AuditEntry[]>(d.audit ?? []);
  const [toast, showToast] = useToast();
  const [sheet, setSheet] = useState<DecisionAction | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const firedFamilies = FAMILIES.filter((f) => familyFired(d, f)).length;
  const narxFired = familyFired(d, "narx");
  // the strongest, proven evidence (registry link winner ↔ reserve) goes first when present
  const regCard = fired(d.signals.boglanish).find((c) => c.code === "registry_link");
  const regFirst = !!regCard || !!d.registry?.matches.some((m) => m.match);
  const famOrder: Family[] = regFirst ? ["boglanish", ...FAMILIES.filter((f) => f !== "boglanish")] : FAMILIES;
  const reasons = useMemo(() => {
    const list = [...(d.top_reasons ?? [])];
    if (!regCard) return list;
    const i = list.findIndex((r) => r === regCard.explanation || uz(r) === uz(regCard.explanation));
    if (i > 0) list.unshift(...list.splice(i, 1));
    return list;
  }, [d.top_reasons, regCard]);
  const pair = strongestPair(d);
  const pr = fired(d.signals.ishtirok).find((c) => c.code === "perennial_runner_up");
  const loserName = pair ? (pair.a_wins >= pair.b_wins ? pair.b : pair.a) : null;
  const firmStat = (pr?.evidence?.firms as { firm: string; prior_reserve: number; prior_wins: number }[] | undefined)?.find((f) => f.firm === loserName);
  const reserveStat = firmStat ? { reserve: firmStat.prior_reserve, wins: firmStat.prior_wins } : null;
  const region = regionMeta(d.region)?.full ?? d.region_name ?? "Viloyat aniqlanmagan";

  const setOpen = (f: Family, v: boolean) =>
    setOpenState((s) => {
      const n = new Set(s);
      if (v) n.add(f);
      else n.delete(f);
      return n;
    });
  const pickFamily = (f: Family) => {
    setOpen(f, true);
    requestAnimationFrame(() => document.getElementById(`sig-${f}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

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
      showToast("Jurnalga yozildi");
    } catch (e) {
      setErr(e instanceof ApiError ? `Yuborilmadi: ${e.message}` : "Yuborilmadi. Tarmoqni tekshirib, qayta urinib ko‘ring.");
    } finally {
      setBusy(null);
    }
  };

  const decisionPill = decision ? (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold", decision.action === "investigate" ? "bg-primary text-white" : "bg-[#eef1f7] text-ink-2")}>
      {decision.action === "investigate" ? <IconPlay size={12} /> : <IconX size={13} />}
      {actionLabel(decision.action)} · {fmtLocal(decision.at)}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-white/80 px-3 py-1 text-[13px] font-medium text-ink-2">{d.status}</span>
  );

  return (
    <div className="flex flex-col gap-5 pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-0">
      <PrintHeader d={d} />
      <p className="-mb-3 text-right text-[12px] text-muted">{tr("Prototip — natijalar xavf signali, ayblov emas")}</p>

      {/* 1. Header */}
      <GlassCard className="relative p-4 sm:p-6 lg:p-7">
        <Link to="/navbat" className="no-print mb-3 inline-flex items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline lg:hidden">
          <IconArrowLeft size={16} /> {tr("Navbat")}
        </Link>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-5 lg:grid-cols-[auto_minmax(0,1fr)_270px] lg:items-center lg:gap-10">
          <div className="flex flex-col items-start gap-4">
            <Link to="/navbat" className="no-print hidden items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline lg:inline-flex">
              <IconArrowLeft size={16} /> {tr("Navbat")}
            </Link>
            <div className="relative hidden lg:block">
              <div className="absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.9),rgba(255,255,255,0))]" aria-hidden />
              <div className="relative">
                <RiskRing score={d.score} size={196} stroke={16} />
                <div className="pointer-events-none absolute inset-[16px] rounded-full bg-[radial-gradient(circle_at_32%_26%,rgba(255,255,255,0.85),rgba(255,255,255,0)_55%)]" aria-hidden />
              </div>
            </div>
            <div className="lg:hidden">
              <RiskRing score={d.score} size={72} stroke={7} />
            </div>
            <BandLegend score={d.score} rank={d.pool_rank ?? null} inQueue={!!d.in_queue} poolSize={(d as { pool_size?: number }).pool_size} />
          </div>

          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">
              Lot {d.lot_id} · {tr("Shartnoma predmeti")}
              {isCyrillic(d.title) && <span className="ml-1.5 rounded bg-[#eef1f7] px-1.5 py-px text-[11px] normal-case tracking-normal" title={tr("Portal tilidagi asl nom")}>{tr("asl nom")}</span>}
            </div>
            <h1 className="mt-1 line-clamp-3 break-words font-display lg:line-clamp-2 text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[30px]" title={clean(d.title)}>
              <span lang="uz">{clean(d.title)}</span>
            </h1>
            <div className="mt-2 flex items-center gap-2 text-[15px] text-ink-2">
              <IconBuilding size={18} className="shrink-0 text-muted" />
              <span className="line-clamp-2"><span lang="uz">{clean(d.customer)}</span></span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 sm:divide-x sm:divide-[#d9e2f3] [&>*]:sm:pl-4 [&>*:first-child]:sm:pl-0">
              <MetaItem icon={<IconPin size={17} />}>{region}</MetaItem>
              <MetaItem icon={<IconCoins size={17} />}>
                <span className="tabular font-semibold text-ink">{d.amount_som !== null ? `${fmtInt(d.amount_som)} so‘m` : "—"}</span>
              </MetaItem>
              <MetaItem icon={<IconCalendar size={17} />}>
                <span className="tabular">{fmtDateDots(d.protocol_date)}</span>
              </MetaItem>
              {d.hours_to_contract !== null && (
                <MetaItem icon={<IconClock size={17} />}>Shartnomagacha {d.hours_to_contract >= 72 ? `${Math.round(d.hours_to_contract / 24)} kun` : `${Math.round(d.hours_to_contract)} soat`}</MetaItem>
              )}
              <a href={d.lot_url} target="_blank" rel="noreferrer" className="no-print inline-flex items-center gap-1 text-[13.5px] font-semibold text-primary hover:underline">
                {tr("Portalda")} <IconExternal size={14} />
              </a>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-[#d7e3ff] bg-[#eef3ff] px-3 py-1 text-[13px] font-semibold text-[#1d47b8] lg:inline-flex">
                <IconInfo size={14} /> 4 ta signal oilasidan {firedFamilies} tasida belgi bor
              </span>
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
            </div>
          </div>

          <div className="no-print col-span-2 hidden flex-col gap-2.5 lg:col-span-1 lg:flex">
            <Button className="h-12 w-full text-[15px]" onClick={() => submit("investigate")} disabled={!!busy}>
              <IconPlay size={14} /> {busy === "investigate" ? "Yuborilmoqda…" : tr("Tekshiruvga o‘tkazish")}
            </Button>
            <Button variant="secondary" className="h-12 w-full text-[15px]" onClick={() => submit("dismiss")} disabled={!!busy}>
              <IconX size={16} /> {busy === "dismiss" ? "Yuborilmoqda…" : tr("Asossiz deb yopish")}
            </Button>
            <Button variant="secondary" className="h-12 w-full text-[15px]" onClick={() => openReport(d)}>
              <IconPrint size={17} /> {tr("Ma’lumotnoma (PDF)")}
            </Button>
          </div>
        </div>
      </GlassCard>

      <NextStep d={d} firedFamilies={firedFamilies} />

      <div className="glass flex items-center gap-3 !rounded-[18px] px-4 py-3 lg:hidden">
        <IconTile size={40}>
          <IconInfo size={20} />
        </IconTile>
        <p className="font-display text-[16px] font-bold leading-snug text-ink">
          4 ta signal oilasidan <span className="text-primary">{firedFamilies} tasida</span> {tr("belgi bor")}
        </p>
      </div>

      {reasons.length > 0 && (
        <GlassCard className="px-5 py-4 sm:px-6">
          <h2 className="font-display text-[16px] font-bold text-ink">{tr("Asosiy sabablar")}</h2>
          <ol className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 lg:grid-cols-3">
            {reasons.map((r, i) => {
              const src = FAMILIES.flatMap((f) => d.signals[f] ?? []).find((c) => c.fired && (c.explanation === r || uz(c.explanation) === uz(r)));
              return (
                <li key={i} className="flex gap-2.5 text-[14px] leading-snug text-ink-2">
                  <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-primary-soft text-[12px] font-bold text-primary">{i + 1}</span>
                  <span>
                    {src && <StrengthBadge strength={strengthOf(src.code)} className="mr-1.5 align-[1px]" />}
                    <span lang="uz">{maskText(uz(r))}</span>
                    {src && vmRefs(src.vm653).length > 0 && (
                      <span className="ml-1.5 inline-block align-middle">
                        <Vm653Chips list={src.vm653} />
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </GlassCard>
      )}

      <AgentPanel d={d} />

      <div className="no-print flex flex-wrap gap-2 lg:hidden">
        <Button variant="secondary" className="h-10 flex-1" onClick={() => openReport(d)}>
          <IconPrint size={16} /> {tr("Ma’lumotnoma (PDF)")}
        </Button>
      </div>

      {/* 2. Family tiles */}
      <FamilyTiles d={d} families={FAMILIES} onPick={pickFamily} />

      {regFirst && <RegistryCompare registry={d.registry} mode="inspector" strength />}

      {(d.groups ?? []).slice(0, 1).map((g) => (
        <Link key={g.group_id} to={`/guruh/${g.group_id}`} className="glass no-print flex items-center gap-3 !rounded-[18px] px-4 py-3 lg:hidden">
          <span className="grid size-10 place-items-center rounded-full bg-primary-soft text-primary">
            <IconUsers size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block text-[15px] text-ink">Guruh {g.group_id}</b>
            <span className="block text-[12.5px] text-muted">{g.kind === "refusal" ? "Rad etish zanjiri" : "Doim yutqazadigan juftlik"}</span>
          </span>
          <IconArrowLeft size={18} className="rotate-180 text-primary" />
        </Link>
      ))}

      {/* mobile sticky decision bar */}
      <div className="no-print glass-strong fixed inset-x-3 bottom-3 z-40 flex gap-2 !rounded-[22px] p-2 lg:hidden" style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}>
        <Button className="h-12 flex-[1.6] text-[15px]" onClick={() => setSheet("investigate")} disabled={!!busy}>
          <IconPlay size={13} /> {tr("Tekshiruvga o‘tkazish")}
        </Button>
        <Button variant="secondary" className="h-12 flex-1 text-[15px]" onClick={() => setSheet("dismiss")} disabled={!!busy}>
          <IconX size={16} /> {tr("Yopish")}
        </Button>
      </div>

      {/* mobile decision bottom sheet */}
      {sheet && (
        <div className="no-print fixed inset-0 z-50 flex items-end bg-[#13234b]/25 backdrop-blur-[2px] lg:hidden" onClick={(e) => e.target === e.currentTarget && setSheet(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="sheet-title" className="glass-strong fade-up w-full !rounded-b-none !rounded-t-[26px] px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#cfd8ea]" aria-hidden />
            <h2 id="sheet-title" className="font-display text-[19px] font-extrabold text-ink">
              {sheet === "investigate" ? "Tekshiruvga o‘tkazish" : tr("Asossiz deb yopish")}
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
            <p className={cx("mt-1 text-[13px]", err ? "font-semibold text-coral" : "text-muted")}>{err ?? tr("Sabab majburiy, jurnalga yoziladi.")}</p>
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

      {/* 3. Evidence row */}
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

      {!regFirst && <RegistryCompare registry={d.registry} mode="inspector" />}

      {/* signal details */}
      <section aria-labelledby="sig-title">
        <h2 id="sig-title" className="mb-3 font-display text-[19px] font-bold text-ink">
          {tr("Signallar tafsiloti")}
        </h2>
        <SignalDetails d={d} families={famOrder} open={open} setOpen={setOpen} inspector hideText={new Set((d.top_reasons ?? []).map((r) => uz(r)))} />
      </section>

      {/* 4. Decision + audit */}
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
            placeholder={tr("Masalan: juftlik 6 marta takrorlangan va takliflar 4 daqiqa farq bilan topshirilgan — tekshiruv kerak.")}
            className={cx(
              "mt-2 w-full resize-y rounded-2xl border bg-white/80 px-4 py-3 text-[14.5px] text-ink placeholder:text-faint focus:bg-white focus:outline-none focus-visible:ring-2",
              err ? "border-coral focus-visible:ring-coral" : "border-white focus-visible:ring-primary",
            )}
          />
          <div id="reason-help" className="mt-1 flex items-center justify-between text-[12.5px]">
            <span className={err ? "font-semibold text-coral" : "text-muted"}>{err ?? tr("Sabab majburiy, jurnalga yoziladi.")}</span>
            <span className="text-muted tabular">{reason.trim().length} / 10+</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2.5">
            <Button onClick={() => submit("investigate")} disabled={!!busy}>
              <IconPlay size={13} /> {tr("Tekshiruvga o‘tkazish")}
            </Button>
            <Button variant="secondary" onClick={() => submit("dismiss")} disabled={!!busy}>
              <IconX size={15} /> {tr("Asossiz deb yopish")}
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

type Band = { key: string; range: string; label: string; color: string; from: number; to: number };
const BAND_COLORS = ["#2bb3a8", "#f2a33a", "#ec5f4f", "#c2410c"];

/** Bands + watch threshold come from /api/methodology (new 0-100 scale); defaults until the API sends them. */
function useBands(): { bands: Band[] | null; threshold?: number } {
  const { data } = useAsync(() => getMethodologyCached("inspector"), []);
  const raw = data?.score_bands;
  if (!raw || !raw.length) return { bands: null, threshold: data?.watch_threshold };
  const bands = raw.map((b, i) => {
    const from = b.from ?? b.min ?? 0;
    const to = b.to ?? b.max ?? 100;
    return { key: b.key ?? String(i), from, to, range: to >= 100 ? `${from}+` : `${from}–${to}`, label: b.label_uz ?? b.label ?? "", color: BAND_COLORS[Math.min(i, BAND_COLORS.length - 1)] };
  });
  return { bands, threshold: data?.watch_threshold };
}

function BandLegend({ score, rank, inQueue, poolSize }: { score?: number; rank: number | null; inQueue: boolean; poolSize?: number }) {
  const api = useBands();
  if (score === undefined || score === null) return null;
  const apiCur = api.bands?.find((b) => score >= b.from && score < (b.to >= 100 ? Infinity : b.to))?.key;
  const cur = api.bands ? apiCur ?? "" : scoreBand(score).key;
  const bands = api.bands ?? [
    { key: "low", range: "0–30", label: "past", color: "#2bb3a8" },
    { key: "mid", range: "30–50", label: "o‘rta", color: "#f2a33a" },
    { key: "high", range: "50+", label: "yuqori", color: "#ec5f4f" },
  ];
  return (
    <div className="hidden w-[196px] lg:block">
      <div className="mb-1 text-center text-[12.5px] font-semibold uppercase tracking-wide text-muted">{tr("Ball shkalasi")}</div>
      <div className="flex gap-1" role="list" aria-label={tr("Ball oraliqlari")}>
        {bands.map((b) => (
          <span
            key={b.key}
            role="listitem"
            className={cx("flex-1 rounded-lg px-1 py-1.5 text-center text-[13px] leading-tight", b.key === cur ? "bg-white font-bold text-ink shadow-sm" : "text-ink-2")}
            style={b.key === cur ? { boxShadow: `inset 0 -2px 0 ${b.color}` } : undefined}
          >
            {b.range}
            <br />
            {b.label}
          </span>
        ))}
      </div>
      {api.threshold !== undefined && (
        <p className="mt-1.5 text-center text-[12.5px] text-muted">kuzatuv chegarasi: {api.threshold}</p>
      )}
      {rank !== null && (
        <p className="mt-2 text-center text-[13px] font-semibold text-ink-2">
          {inQueue ? "Navbatda" : "Ro‘yxatda"} {rank}-o‘rin
          {poolSize ? <span className="font-normal text-muted"> · yuqori {Math.max(1, Math.round((rank / poolSize) * 100))}%</span> : null}
        </p>
      )}
    </div>
  );
}

const FIRST_STEP: Record<Family, string> = {
  ishtirok: "Ikki firmaning ta’sischi, direktor va manzilini ochiq reyestrda solishtiring.",
  narx: "Takliflarni boshlang‘ich narx va o‘xshash lotlardagi narx bilan solishtiring.",
  vaqt: "Takliflar yuborilgan IP va qurilma ma’lumotini savdo operatoridan so‘rang.",
  boglanish: "Buyurtmachi va g‘olib o‘rtasidagi oldingi bitimlarni ko‘rib chiqing.",
};

/** One plain-language card: what the board says + the first concrete check. */
function NextStep({ d, firedFamilies }: { d: LotDetail; firedFamilies: number }) {
  const fams = FAMILIES.filter((f) => familyFired(d, f));
  const regMatches = registryHits(d.registry);
  const firstCard = FAMILIES.flatMap((f) => d.signals[f] ?? []).find((c) => c.fired && c.check_uz);
  const regFired = fired(d.signals.boglanish).some((c) => c.code === "registry_link");
  const step = regMatches >= 2 || (regFired && regMatches >= 1)
    ? `Reyestrda ${regMatches}/5 maydon mos — g‘olib va zahira affillanganligini tekshiring.`
    : firstCard?.check_uz
      ? uz(firstCard.check_uz)
      : fams[0]
        ? FIRST_STEP[fams[0]]
        : "Belgi kam: lotni kuzatuvda qoldirish mumkin.";
  const verdict = firedFamilies === 0
    ? "Kuchli belgi topilmadi."
    : `4 ta signal oilasidan ${firedFamilies} tasida belgi bor${d.top_reasons?.[0] ? `: ${uz(d.top_reasons[0]).replace(/\.$/, "")}.` : "."}`;
  return (
    <GlassCard className="flex flex-col gap-3 border-l-4 !border-l-primary px-5 py-4 sm:flex-row sm:items-center sm:px-6">
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-[17px] font-extrabold text-ink">{tr("Nima qilish kerak")}</h2>
        <p className="mt-1 text-[14.5px] leading-snug text-ink-2" lang="uz">
          {maskText(verdict)}
        </p>
      </div>
      <div className="min-w-0 rounded-2xl bg-[#eef3ff] px-4 py-3 sm:max-w-[46%]">
        <div className="text-[12.5px] font-semibold uppercase tracking-wide text-[#1d47b8]">{tr("Birinchi qadam")}</div>
        <p className="mt-0.5 text-[14.5px] font-semibold leading-snug text-ink" lang="uz">
          {maskText(step)}
        </p>
      </div>
    </GlassCard>
  );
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

function MetaCell({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-1 py-2 lg:px-5">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-primary shadow-[0_4px_12px_-6px_rgba(25,45,110,0.35)]">{icon}</span>
      <div className="min-w-0">
        <div className="text-[12.5px] text-muted">{label}</div>
        <div className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{children}</div>
      </div>
    </div>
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
      <div className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/90 text-primary shadow-[0_8px_20px_-10px_rgba(25,45,110,0.4)] sm:size-16">
          <IconUsers size={28} />
        </span>
        <h1 className="font-display text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[32px]">
          {tr("Ishtirokchilar haqida faktlar")} <span className="font-semibold text-ink-2">{tr("· ovoz berishdan oldin")}</span>
        </h1>
      </div>

      <GlassCard className="grid grid-cols-1 gap-1 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-5 lg:divide-x lg:divide-[#dfe6f3]">
        <MetaCell icon={<IconDoc size={20} />} label={tr("Lot nomi")}>
          <span title={clean(d.title)}><span lang="uz">{clean(d.title)}</span></span>
        </MetaCell>
        <MetaCell icon={<IconBuilding size={20} />} label={tr("Buyurtmachi")}>
          <span title={clean(d.customer)}><span lang="uz">{clean(d.customer)}</span></span>
        </MetaCell>
        <MetaCell icon={<IconPin size={20} />} label={tr("Hudud")}>
          {region}
        </MetaCell>
        <MetaCell icon={<IconCalendar size={20} />} label={tr("Muddati")}>
          <span className="tabular">{fmtDateDots(d.protocol_date)}</span>
        </MetaCell>
        <MetaCell icon={<IconCoins size={20} />} label={tr("Boshlang‘ich narx")}>
          <span className="tabular">{d.start_amount !== null ? `${fmtInt(d.start_amount)} so‘m` : "—"}</span>
        </MetaCell>
      </GlassCard>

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
