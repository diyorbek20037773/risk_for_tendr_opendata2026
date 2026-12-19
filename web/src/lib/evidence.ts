import type { Bid, Family, LotDetail, PairHistory, SignalCard } from "../types";
import { fmtDec, fmtGap, toMinutes } from "./format";

/** Stable firm letters: by % of start price ascending (nulls last). "A firma", "B firma"… */
export function firmLetters(bids: Bid[]): Map<string, string> {
  const sorted = [...bids].sort((a, b) => (a.pct_of_start ?? 1e9) - (b.pct_of_start ?? 1e9));
  return new Map(sorted.map((b, i) => [b.firm_id, String.fromCharCode(65 + (i % 26))]));
}

export const fired = (cards: SignalCard[] | undefined) => (cards ?? []).filter((c) => c.fired === true);
export const familyFired = (d: LotDetail, f: Family) => fired(d.signals[f]).length > 0;

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ev = (c: SignalCard | undefined) => (c?.evidence ?? {}) as Record<string, unknown>;

/** Closest pair of submission times among bids. */
export function closestSubmissions(bids: Bid[]) {
  const t = bids
    .map((b) => ({ b, m: toMinutes(b.submitted_at) }))
    .filter((x): x is { b: Bid; m: number } => x.m !== null)
    .sort((a, b) => a.m - b.m);
  let best: { a: Bid; b: Bid; gap: number } | null = null;
  for (let i = 1; i < t.length; i++) {
    const gap = t[i].m - t[i - 1].m;
    if (!best || gap < best.gap) best = { a: t[i - 1].b, b: t[i].b, gap };
  }
  return best;
}

export function strongestPair(d: LotDetail): PairHistory | null {
  if (!d.pair_history?.length) return null;
  return [...d.pair_history].sort((a, b) => b.together - a.together)[0];
}

/**
 * Registry matches keyed by the 5 compared rows. The API sends detailed fields (same_founder, cross_role,
 * same_address_house…); older payloads use the row names directly. A row matches if any of its fields does.
 */
const REG_ALIAS: Record<string, string[]> = {
  founder: ["founder", "same_founder", "cross_role", "founder_chain"],
  director: ["director", "same_director", "cross_role"],
  address: ["address", "same_address_house", "same_address_exact"],
  phone: ["phone", "same_phone"],
  email: ["email", "same_email"],
  reg_period: ["reg_period", "reg_within_30d"],
};
export function registryRows(reg: { matches: { field: string; match: boolean; detail_uz?: string }[] } | null | undefined) {
  const out = new Map<string, { field: string; match: boolean; detail_uz?: string }>();
  if (!reg) return out;
  for (const [row, fields] of Object.entries(REG_ALIAS)) {
    const ms = reg.matches.filter((m) => fields.includes(m.field));
    if (ms.length) out.set(row, { field: row, match: ms.some((m) => m.match), detail_uz: ms.find((m) => m.match)?.detail_uz });
  }
  return out;
}
export const registryHits = (reg: Parameters<typeof registryRows>[0]) =>
  ["founder", "director", "address", "phone", "reg_period"].filter((f) => registryRows(reg).get(f)?.match).length;

/** Real, short evidence value for a family tile. Never invented. */
export function familyValue(d: LotDetail, f: Family): string | null {
  const cards = fired(d.signals[f]);
  const by = (code: string) => cards.find((c) => c.code === code);
  if (f === "narx") {
    const losers = d.bids.filter((b) => !b.is_winner && b.pct_of_start !== null);
    const top = losers.sort((a, b) => (b.pct_of_start ?? 0) - (a.pct_of_start ?? 0))[0];
    if (top && (top.pct_of_start ?? 0) >= 99) return `${fmtDec(top.pct_of_start!, 2)}% boshlang‘ich narxdan`;
    const cl = by("price_clustering");
    if (cl && num(ev(cl).cv) !== null) return `takliflar farqi ${fmtDec(num(ev(cl).cv)! * 100, 1)}%`;
    if (by("vat_anomaly")) return "QQS 1% dan kam";
    const nd = by("low_comp_no_drop");
    if (nd && num(ev(nd).price_drop) !== null) return `narx ${fmtDec(num(ev(nd).price_drop)! * 100, 1)}% tushgan`;
    if (d.price_drop !== null && d.has_protocol) return `narx ${fmtDec(d.price_drop * 100, 1)}% tushgan`;
    return null;
  }
  if (f === "ishtirok") {
    const pair = by("always_loser_pair");
    const p = (ev(pair).pairs as { together?: number }[] | undefined)?.[0];
    if (p?.together) return `${p.together} tadan ${p.together} yutqazgan`;
    const pr = by("perennial_runner_up");
    const fm = (ev(pr).firms as { prior_reserve?: number; prior_wins?: number }[] | undefined)?.[0];
    if (fm?.prior_reserve !== undefined) return `2-o‘rinda ${fm.prior_reserve} · yutgan ${fm.prior_wins ?? 0}`;
    const rc = by("refusal_chain");
    const pt = (ev(rc).partners as { prior_refusals?: number }[] | undefined)?.[0];
    if (pt?.prior_refusals) return `${pt.prior_refusals} marta rad etib o‘tkazgan`;
    if (by("rotation")) return "navbat bilan yutish";
    const sp = strongestPair(d);
    if (sp && sp.together >= 2) return `avval ${sp.together} marta birga`;
    return null;
  }
  if (f === "vaqt") {
    const ns = by("near_simultaneous");
    if (ns && num(ev(ns).gap_min) !== null) return `${fmtGap(num(ev(ns).gap_min)!)} farq`;
    const c = closestSubmissions(d.bids);
    if (c) return `eng yaqini ${fmtGap(c.gap)}`;
    return null;
  }
  // boglanish
  if (d.registry) {
    const n = registryHits(d.registry);
    if (n > 0) return `reyestr: ${n}/5 maydon mos`;
  }
  const cc = by("captured_customer");
  if (cc && num(ev(cc).share) !== null) return `bitimlarning ${fmtDec(num(ev(cc).share)! * 100, 0)}% i bitta firmada`;
  const ns = by("name_similarity");
  const words = ev(ns).common_words as string[] | undefined;
  if (ns && words?.length) return `umumiy so‘z: ${words.slice(0, 2).join(", ")}`;
  return null;
}

/** Human-readable evidence lines for the signal details (keys known from the backend). */
export function evidenceLines(c: SignalCard): string[] {
  const e = ev(c);
  const out: string[] = [];
  if (num(e.gap_min) !== null) out.push(`Farq: ${fmtGap(num(e.gap_min)!)} (chegara ${num(e.threshold_min) ?? "—"} daqiqa)`);
  if (num(e.price_drop) !== null) out.push(`Narx pasayishi: ${fmtDec(num(e.price_drop)! * 100, 1)}%`);
  if (num(e.benchmark_drop_4plus) !== null) out.push(`Raqobatli lotlarda median: ${fmtDec(num(e.benchmark_drop_4plus)! * 100, 1)}%`);
  if (num(e.cv) !== null) out.push(`CV: ${fmtDec(num(e.cv)! * 100, 2)}% · RD: ${fmtDec(num(e.rd) ?? 0, 2)}`);
  if (num(e.share) !== null) out.push(`Ulush: ${fmtDec(num(e.share)! * 100, 0)}% (${num(e.winner_prior_wins)} / ${num(e.prior_customer_deals)})`);
  if (Array.isArray(e.common_words)) out.push(`Umumiy so‘zlar: ${(e.common_words as string[]).join(", ")}`);
  if (num(e.pct_of_start) !== null) out.push(`Taklif: boshlang‘ich narxning ${fmtDec(num(e.pct_of_start)!, 2)}%`);
  return out;
}
