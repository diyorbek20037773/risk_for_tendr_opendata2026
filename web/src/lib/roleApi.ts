// Role cabinets (/): one backend per body, each lot explained in terms of that body's legal mandate.
// Backend: GET /api/role/{who}/lots, /api/role/{who}/lots/{lot_id}, /api/role/commission/customers,
// /api/role/antimonopoly/indicators. Live only — no invented demo data.
import type { Role } from "../types";

export type Who = "agency" | "antimonopoly" | "commission";

/** UI role -> cabinet endpoint. */
export const WHO: Record<Role, Who> = { agency: "agency", inspector: "antimonopoly", commission: "commission" };

export interface LegalBasis {
  title: string;
  number: string | null;
  date: string | null;
  url: string | null;
  verified: boolean;
}

export interface RoleBody {
  name: string;
  short: string;
  legal_basis: LegalBasis[];
}

export interface RoleFunction {
  id: string;
  title: string;
  description: string;
  legal_ref: string | null;
  url: string | null;
  verified: boolean;
  n_lots: number;
}

export type Aspect = "requirements" | "affiliation" | "conflict";
export type Level = "high" | "medium" | "low";

export interface RoleFinding {
  function_id: string;
  function_title: string;
  legal_ref: string | null;
  indicator: number | null;
  aspect: Aspect | null;
  code: string;
  title: string;
  explanation: string;
  evidence: string[];
  check: string | null;
}

export interface RoleItem {
  lot_id: string;
  trade_id: number | string | null;
  title: string;
  customer: string | null;
  region_name: string | null;
  amount_som: number | null;
  protocol_date: string | null;
  etender_url: string | null;
  winner: string | null;
  reserve: string | null;
  n_participants: number | null;
  level: Level;
  score: number | null;
  /** bayonnoma ma'lumot sanasidan 12 oydan eski (o'z darajasi ichida oxirida) */
  archive?: boolean;
  findings: RoleFinding[];
}

export interface RoleLotsResponse {
  role: string;
  body: RoleBody;
  functions: RoleFunction[];
  total: number;
  /** antimonopoly/commission: past darajadagi, yashirilgan lotlar soni */
  hidden_low?: number;
  /** ko'rsatilayotgan daraja (server tanlagan yoki so'ralgan) */
  level?: Level | "all";
  /** joriy filtrlar bo'yicha har bir darajadagi lotlar soni (svetofor) */
  levels?: Record<Level, number>;
  levels_archive?: Record<Level, number>;
  data_as_of: string | null;
  disclaimer: string | null;
  items: RoleItem[];
}

export interface CustomerOption {
  key: string;
  name: string;
  n_lots: number;
  n_flagged: number;
}

export interface Vm653Indicator {
  n: number;
  title: string;
  status: string;
  signals: string[];
  n_lots: number;
}

export interface RoleLotsParams {
  limit?: number;
  offset?: number;
  region?: string | null;
  q?: string | null;
  function?: string | null;
  customer?: string | null;
  indicator?: number | null;
  includeLow?: boolean;
  /** "" yoki yo'q = server birinchi bo'sh bo'lmagan darajani tanlaydi */
  level?: Level | "all" | "" | null;
}

export class RoleApiError extends Error {}

const TIMEOUT_MS = 15_000;

function qs(params: Record<string, string | number | null | undefined>) {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== "") u.set(k, String(v));
  });
  const s = u.toString();
  return s ? `?${s}` : "";
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: "application/json" }, signal: sig });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") throw new RoleApiError("API javob bermadi. Qayta urinib ko‘ring.");
    throw e;
  }
  // the Vite dev proxy answers 204 + x-risk-offline when the backend is down (vite.config.ts)
  if (res.status === 204 || res.headers.get("x-risk-offline")) throw new RoleApiError("API ulanmagan. Backend ishga tushirilganini tekshiring.");
  if (res.status === 404) throw new RoleApiError(`Ma’lumot topilmadi (${path.split("?")[0]})`);
  if (!res.ok) throw new RoleApiError(`${path.split("?")[0]}: HTTP ${res.status}`);
  if (!(res.headers.get("content-type") ?? "").includes("json")) throw new RoleApiError("API javobi JSON emas");
  return (await res.json()) as T;
}

export function getRoleLots(who: Who, p: RoleLotsParams = {}, signal?: AbortSignal): Promise<RoleLotsResponse> {
  return getJson<RoleLotsResponse>(
    `/api/role/${who}/lots${qs({ limit: p.limit ?? 50, offset: p.offset ?? 0, region: p.region, q: p.q, function: p.function, customer: p.customer, indicator: p.indicator, include_low: p.includeLow ? 1 : null, level: p.level || null })}`,
    signal,
  );
}

export function getRoleLot(who: Who, lotId: string, signal?: AbortSignal): Promise<RoleItem> {
  return getJson<RoleItem>(`/api/role/${who}/lots/${encodeURIComponent(lotId)}`, signal);
}

export function getCommissionCustomers(q: string, limit = 20, signal?: AbortSignal): Promise<CustomerOption[]> {
  return getJson<CustomerOption[]>(`/api/role/commission/customers${qs({ q: q.trim(), limit })}`, signal);
}

let indicatorsCache: Promise<Vm653Indicator[]> | null = null;
/** 25 VM-653 indicators with coverage status (cached for the session; a failure is not cached). */
export function getVm653Indicators(): Promise<Vm653Indicator[]> {
  indicatorsCache ??= getJson<Vm653Indicator[]>("/api/role/antimonopoly/indicators").catch((e) => {
    indicatorsCache = null;
    throw e;
  });
  return indicatorsCache;
}

export type IndicatorStatus = "full" | "partial" | "integration" | "none";

/** Backend may send "full"/"partial"/… or the Uzbek words; normalise both. */
export function indicatorStatus(s: string | null | undefined): IndicatorStatus {
  const v = (s ?? "").toLowerCase();
  if (v.startsWith("full") || v.includes("to‘liq") || v.includes("toliq") || v.includes("to'liq") || v.includes("to’liq")) return "full";
  if (v.startsWith("partial") || v.includes("qisman")) return "partial";
  if (v.startsWith("integr") || v.includes("ulanish")) return "integration";
  return "none";
}
