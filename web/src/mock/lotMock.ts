// Offline fallback for LotDetail / actions. Realistic, built from the mock queue.
import type { AuditEntry, CommissionAction, DecisionAction, Family, LotDetail, QueueItem, Role, SignalCard } from "../types";
import mockQueue from "./queue.json";
import mockCommissionQueue from "./queue-commission.json";

const auditLog: AuditEntry[] = [];
const reported = new Set<string>();

export function mockAudit(lotId: string, role: Role) {
  return auditLog.filter((a) => a.lot_id === lotId && (role === "inspector" || a.role === "commission"));
}
export const mockReported = () => reported;

const DEF: Record<string, { family: Family; label: string; definition: string; weight: number; both: boolean }> = {
  perennial_runner_up: { family: "ishtirok", label: "Doim 2-o‘rinda", definition: "Firma oldingi bayonnomalarda ≥3 marta zahira g‘olib bo‘lgan va oldin hech qachon yutmagan.", weight: 25, both: true },
  always_loser_pair: { family: "ishtirok", label: "Doim yutqazadigan juftlik", definition: "Shu lotdagi ikki firma oldin ≥2 marta birga qatnashgan va har safar bir xil firma yutqazgan.", weight: 20, both: true },
  refusal_chain: { family: "ishtirok", label: "Rad etish zanjiri", definition: "G‘olib rad etib, lot boshqa firmaga o‘tgan va shu juftlik takrorlangan.", weight: 20, both: false },
  rotation: { family: "ishtirok", label: "Navbat bilan yutish", definition: "Buyurtmachida 2–4 firma navbatma-navbat yutadi.", weight: 10, both: false },
  decorative_bid: { family: "narx", label: "Bezak taklif", definition: "Firma oldingi lotlarda ≥2 marta boshlang‘ich narxning ≥99% ida taklif bergan, garchi g‘olib narxni ≥5% tushirgan bo‘lsa ham.", weight: 15, both: true },
  price_clustering: { family: "narx", label: "Narxlar to‘planishi", definition: "≥3 taklifda CV past va RD baland (Imhof skrinlari).", weight: 10, both: true },
  low_comp_no_drop: { family: "narx", label: "Narx tushmagan savdo", definition: "≤2 ishtirokchi va narx pasayishi <1%.", weight: 8, both: false },
  vat_anomaly: { family: "narx", label: "QQS anomaliyasi", definition: "Taklifda QQS / sof narx nisbati 0 dan katta va 0,01 dan kichik.", weight: 10, both: true },
  near_simultaneous: { family: "vaqt", label: "Yaqin topshirish", definition: "Takliflar ≤4 daqiqa farq bilan topshirilgan.", weight: 15, both: true },
  captured_customer: { family: "boglanish", label: "Egallangan buyurtmachi", definition: "Buyurtmachining oldingi bitimlarining ≥50% ini bitta firma yutgan.", weight: 12, both: false },
  name_similarity: { family: "boglanish", label: "Nom o‘xshashligi", definition: "Buyurtmachi va g‘olib nomida noyob so‘zlar bir xil.", weight: 8, both: false },
};

function card(code: string, fired: boolean, explanation: string, evidence: Record<string, unknown> | null, role: Role): SignalCard {
  const d = DEF[code];
  return {
    code,
    family: d.family,
    label: d.label,
    definition: d.definition,
    applicable: true,
    fired,
    explanation: fired ? explanation : "Belgi topilmadi.",
    evidence: fired ? evidence : null,
    ...(role === "inspector" ? { weight: d.weight } : {}),
  };
}

/** The showcase lot (same id as the live demo lot): full protocol, cover bid, 2-minute gap, 6/6 pair history. */
function showcase(q: QueueItem, role: Role): LotDetail {
  const A = "Firma A MCHJ";
  const B = "Firma B MCHJ";
  const C = "Firma C MCHJ";
  const start = 424_000_000;
  const pct = (p: number) => Math.round((start * p) / 100);
  const fired = (c: string) => ["perennial_runner_up", "always_loser_pair", "decorative_bid", "near_simultaneous", "low_comp_no_drop"].includes(c);
  const ev: Record<string, [string, Record<string, unknown> | null]> = {
    perennial_runner_up: [`${B} oldingi 5 ta bayonnomada zahira g‘olib bo‘lgan, lekin birorta ham lotni yutmagan.`, { firms: [{ firm: B, prior_reserve: 5, prior_wins: 0 }] }],
    always_loser_pair: [`${A} va ${B} oldin 6 marta birga qatnashgan, har safar ${B} yutqazgan (6 tadan 6).`, { pairs: [{ winner: A, loser: B, together: 6 }] }],
    decorative_bid: [`${B} taklifi boshlang‘ich narxning 99,96% ida; oldingi 4 lotda ham ≥99% da turgan.`, { firm: B, pct_of_start: 99.96, prior_cover_bids: 4 }],
    near_simultaneous: [`${B} va ${C} takliflari 4 daqiqa farq bilan topshirilgan (chegara 4 daqiqa).`, { first: B, second: C, first_at: "2026-12-01 11:32:00", second_at: "2026-12-01 11:36:00", gap_min: 4, threshold_min: 4 }],
    low_comp_no_drop: ["Faqat 3 ishtirokchi, narx 2,8% ga tushgan (oldingi 12 oyda raqobatli lotlarda median 21,6%).", { n_participants: 3, price_drop: 0.028, benchmark_drop_4plus: 0.216 }],
  };
  const codes: Record<Family, string[]> = {
    narx: ["decorative_bid", "price_clustering", "low_comp_no_drop", "vat_anomaly"],
    ishtirok: ["perennial_runner_up", "always_loser_pair", "refusal_chain", "rotation"],
    vaqt: ["near_simultaneous"],
    boglanish: ["captured_customer", "name_similarity"],
  };
  const signals = Object.fromEntries(
    (Object.keys(codes) as Family[]).map((f) => [
      f,
      role === "commission" && f === "boglanish"
        ? []
        : codes[f].filter((c) => role === "inspector" || DEF[c].both).map((c) => card(c, fired(c), ev[c]?.[0] ?? "", ev[c]?.[1] ?? null, role)),
    ]),
  ) as Record<Family, SignalCard[]>;
  const history = ["2026-11-27", "2026-11-14", "2026-10-30", "2026-10-09", "2026-09-22", "2026-08-15"].map((date, i) => ({
    lot_id: `2611001250${8841 + i * 37}`,
    date,
    a_pct: 99.9 - i * 0.05,
    b_pct: 96.8 - i * 0.4,
    winner: "b" as const,
  }));
  return base(q, role, {
    start_amount: start,
    contract_amount: pct(97.2),
    amount_som: pct(97.2),
    n_participants: 3,
    price_drop: 0.028,
    has_protocol: true,
    valuation: "Ball usuli",
    winner: A,
    bids: [
      { firm_id: "F-40027960", name: A, price: pct(97.2), price_total: pct(97.2), vat: 0, pct_of_start: 97.2, tech: 68.4, final: 96.1, submitted_at: "2026-11-30T16:05:00", is_winner: true, is_reserve: false, qualified: true, vat_anomaly: false },
      { firm_id: "F-5E5803DB", name: B, price: pct(99.96), price_total: pct(99.96), vat: 0, pct_of_start: 99.96, tech: 52.1, final: 82.3, submitted_at: "2026-12-01T11:32:00", is_winner: false, is_reserve: true, qualified: true, vat_anomaly: false },
      { firm_id: "F-91AC22E0", name: C, price: pct(98.4), price_total: pct(98.4), vat: 0, pct_of_start: 98.4, tech: 49.7, final: 79.9, submitted_at: "2026-12-01T11:36:00", is_winner: false, is_reserve: false, qualified: true, vat_anomaly: false },
    ],
    timeline: [
      { at: "2026-11-30T16:05:00", kind: "bid", label: `Taklif topshirildi: ${A}` },
      { at: "2026-12-01T11:32:00", kind: "bid", label: `Taklif topshirildi: ${B}` },
      { at: "2026-12-01T11:36:00", kind: "bid", label: `Taklif topshirildi: ${C}` },
      { at: "2026-12-01T14:10:00", kind: "protocol", label: "Bayonnoma shakllantirildi" },
    ],
    pair_history: [{ a: A, b: B, a_id: "F-40027960", b_id: "F-5E5803DB", together: 6, a_wins: 6, b_wins: 0, history: history.map((h) => ({ ...h, winner: "a" as const })) }],
    signals,
    top_reasons: [ev.perennial_runner_up[0], ev.always_loser_pair[0], ev.near_simultaneous[0]],
    groups: [{ group_id: "R01", kind: "always_loser" }],
  });
}

function base(q: QueueItem, role: Role, extra: Partial<LotDetail>): LotDetail {
  const insp = role === "inspector";
  const d: LotDetail = {
    lot_id: q.lot_id,
    trade_id: q.trade_id,
    title: q.title,
    customer: q.customer,
    region: q.region,
    region_name: q.region_name,
    sector: q.sector,
    start_amount: null,
    contract_amount: q.amount_som,
    currency: "So‘m",
    amount_som: q.amount_som,
    n_participants: 2,
    price_drop: null,
    status: q.has_protocol ? "Bayonnoma shakllantirilgan (shartnomadan oldin)" : "Ovoz berish kutilmoqda",
    protocol_date: "2026-12-01T14:10:00",
    lot_url: `https://etender.uzex.uz/lot/${q.trade_id}`,
    has_protocol: false,
    valuation: null,
    protocol_source: null,
    in_window: true,
    hours_to_contract: q.hours_to_contract,
    winner: "—",
    batch_size: q.batch_size ?? 1,
    batch_lot_ids: q.batch_lot_ids ?? [q.lot_id],
    bids: [],
    timeline: [],
    pair_history: [],
    signals: { narx: [], ishtirok: [], vaqt: [], boglanish: [] },
    audit: mockAudit(q.lot_id, role),
    disclaimer: "Bu signal, ayblov emas. Yakuniy qarorni inson qabul qiladi.",
    ...extra,
  };
  if (insp) {
    d.score = q.score ?? undefined;
    d.from_commission = q.from_commission || reported.has(q.lot_id);
    d.connectors = [{ code: "ip_phone_founder", family: "boglanish", label: "IP, telefon, ta’sischi", status: "ulanish_kerak", explanation: "Bu ma’lumot yopiq. Qo‘mita ulasa ishlaydi." }];
    d.decision = [...auditLog].reverse().find((a) => a.lot_id === q.lot_id && a.role === "inspector") ?? null;
  } else {
    d.commission_action = [...auditLog].reverse().find((a) => a.lot_id === q.lot_id && a.role === "commission") ?? null;
  }
  return d;
}

/** Lots without a showcase: signals from the queue chips only, no protocol data. */
function generic(q: QueueItem, role: Role): LotDetail {
  const signals: Record<Family, SignalCard[]> = { narx: [], ishtirok: [], vaqt: [], boglanish: [] };
  q.signals.forEach((s) => {
    if (role === "commission" && s.family === "boglanish") return;
    const d = DEF[s.code];
    signals[s.family].push({
      code: s.code,
      family: s.family,
      label: s.label,
      definition: d?.definition ?? s.label,
      applicable: true,
      fired: true,
      explanation: `${s.label}: batafsil dalil API ulanganda ko‘rinadi.`,
      evidence: null,
      ...(role === "inspector" && d ? { weight: d.weight } : {}),
    });
  });
  return base(q, role, { signals });
}

export function mockLot(lotId: string, role: Role): LotDetail | null {
  const all = [...(mockQueue as QueueItem[]), ...(mockCommissionQueue as QueueItem[])];
  const q = all.find((x) => x.lot_id === lotId || x.batch_lot_ids?.includes(lotId));
  if (!q) return null;
  const item = { ...q, lot_id: lotId };
  return lotId === "26110012525462" ? showcase(item, role) : generic(item, role);
}

export function mockDecision(lotId: string, decision: DecisionAction, reason: string) {
  const e: AuditEntry = { at: new Date().toISOString(), lot_id: lotId, role: "inspector", action: decision, reason };
  auditLog.push(e);
  return { ok: true, lot_id: lotId, decision, at: e.at, audit_entry: e };
}

export function mockCommissionReport(lotId: string, action: CommissionAction, comment?: string) {
  const e: AuditEntry = { at: new Date().toISOString(), lot_id: lotId, role: "commission", action, reason: comment ?? null };
  auditLog.push(e);
  if (action === "report") reported.add(lotId);
  return { ok: true, lot_id: lotId, action, at: e.at, message: action === "report" ? "Qo‘mitaga yuborildi" : "Jurnalga yozildi" };
}
