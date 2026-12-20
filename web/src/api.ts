import type { ApiRole, CommissionAction, DecisionAction, Eda, GroupDetail, GroupSummary, Health, LotDetail, Methodology, Overview, QueueFilters, QueueItem, Role } from "./types";
import { mockCommissionReport, mockDecision, mockLot, mockReported } from "./mock/lotMock";
import { mockGroup, mockGroups } from "./mock/groupMock";
import mockOverview from "./mock/overview.json";
import mockQueue from "./mock/queue.json";
import mockCommissionQueue from "./mock/queue-commission.json";
import mockMethodology from "./mock/methodology.json";

/* ---------------- data-source store (drives the "demo ma'lumot" pill) ---------------- */
export type DataSource = "unknown" | "api" | "mock";
let source: DataSource = "unknown";
const listeners = new Set<() => void>();
function setSource(s: DataSource) {
  if (s !== source) {
    source = s;
    listeners.forEach((l) => l());
  }
}
export const dataSource = {
  get: () => source,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

/* ---------------- transport ---------------- */
// cold start of the FastAPI app can take several seconds: be patient, never silently swap to mock on a slow API
const TIMEOUT_MS = 10_000;
const HEALTH_TTL_MS = 15_000;
let healthCheck: { at: number; ok: Promise<boolean> } | null = null;

class Offline extends Error {}
const OFFLINE = Symbol("offline");

async function fetchJson<T>(path: string, retry = true): Promise<T> {
  try {
    return await fetchJsonOnce<T>(path);
  } catch (e) {
    // one patient retry on a cold / busy backend
    if (retry && e instanceof DOMException && e.name === "TimeoutError") return fetchJson<T>(path, false);
    throw e;
  }
}

async function fetchJsonOnce<T>(path: string): Promise<T> {
  const res = await fetch(path, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Vite proxy answers 204 + x-risk-offline when the backend is down (see vite.config.ts).
  if (res.status === 204 || res.headers.get("x-risk-offline")) throw new Offline("API offline");
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json")) throw new Offline("Not JSON (no API behind this origin)");
  return (await res.json()) as T;
}

function apiAvailable(): Promise<boolean> {
  const now = Date.now();
  if (healthCheck && now - healthCheck.at < HEALTH_TTL_MS) return healthCheck.ok;
  const ok = fetchJson<Health>("/api/health")
    .then((h) => h?.status === "ok")
    .catch(() => false);
  healthCheck = { at: now, ok };
  return ok;
}

/**
 * Use the real API when /api/health answers. Only when health fails (backend not running) do we switch to the
 * typed mock and show the "demo ma'lumot" pill. A slow or failing endpoint on a live API surfaces as an error
 * (with retry), never as silent demo data.
 */
async function withFallback<T>(path: string, mock: () => T): Promise<T> {
  if (await apiAvailable()) {
    const data = await fetchJson<T>(path).catch((e: unknown) => {
      if (e instanceof Offline) return OFFLINE;
      if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("API javob bermadi. Qayta urinib ko‘ring.");
      throw e;
    });
    if (data !== OFFLINE) {
      setSource("api");
      return data as T;
    }
    healthCheck = null;
  }
  setSource("mock");
  await new Promise((r) => setTimeout(r, 160));
  return mock();
}

/* ---------------- UI role -> API role (single place) ----------------
 * The existing backend endpoints only know role=inspector|commission. The anti-corruption agency
 * ("agency") works with the full inspector-level data on the shared pages (lot, search, tarmoq), so every
 * existing call maps agency -> inspector here. The role cabinets use their own endpoints (lib/roleApi.ts).
 */
export const apiRole = (r: Role): ApiRole => (r === "commission" ? "commission" : "inspector");

/* ---------------- role guard (defence in depth; backend must do this too) ---------------- */
export function sanitizeItem(item: QueueItem, r: Role): QueueItem {
  if (apiRole(r) === "inspector") return item;
  return {
    ...item,
    score: null,
    signals: (item.signals ?? []).filter((s) => s.family !== "boglanish"),
  };
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== "" && v !== false) u.set(k, String(v === true ? 1 : v));
  });
  const s = u.toString();
  return s ? `?${s}` : "";
}

/* ---------------- endpoints ---------------- */
export async function getOverview(r: Role): Promise<Overview> {
  const role = apiRole(r);
  const data = await withFallback<Overview>(`/api/overview${qs({ role })}`, () => {
    const o = clone(mockOverview as Overview);
    if (role === "commission") {
      o.kpis = { ...o.kpis, queue_size: (mockCommissionQueue as QueueItem[]).length, commission_reports: mockReported().size, watch_amount_som: 0 };
      o.regions = [];
      o.arcs = [];
      o.queue_top = (mockCommissionQueue as QueueItem[]).slice(0, 5);
      delete o.kpi_trends;
    }
    return o;
  });
  return { ...data, queue_top: (data.queue_top ?? []).map((q) => sanitizeItem(q, role)) };
}

/* stale-while-revalidate queue store: /navbat renders cached rows instantly, refreshes in the background */
const queueStore = new Map<string, QueueItem[]>();
const queueInflight = new Map<string, Promise<QueueItem[]>>();
const queuePath = (role: ApiRole, f: QueueFilters) =>
  `/api/queue${qs({ role, region: f.region, sector: f.sector, family: f.family, from_commission: f.from_commission ? 1 : undefined })}`;

export function peekQueue(r: Role, f: QueueFilters = {}): QueueItem[] | null {
  return queueStore.get(queuePath(apiRole(r), f)) ?? null;
}

/** Fire-and-forget warm-up (called from the home page). */
export function prefetchQueue(role: Role) {
  void getQueue(role).catch(() => undefined);
}

export function invalidateQueue() {
  queueStore.clear();
}

export function getQueue(r: Role, f: QueueFilters = {}): Promise<QueueItem[]> {
  const role = apiRole(r);
  const path = queuePath(role, f);
  const running = queueInflight.get(path);
  if (running) return running;
  const p = fetchQueue(role, f, path)
    .then((d) => {
      queueStore.set(path, d);
      return d;
    })
    .finally(() => queueInflight.delete(path));
  queueInflight.set(path, p);
  return p;
}

async function fetchQueue(role: ApiRole, f: QueueFilters, path: string): Promise<QueueItem[]> {
  const data = await withFallback<QueueItem[]>(path, () => {
    let base = clone((role === "commission" ? mockCommissionQueue : mockQueue) as QueueItem[]);
    if (role === "inspector") {
      // offline hand-off: lots the commission reported jump to the top with the "Komissiyadan" badge
      const rep = mockReported();
      const fromComm = (mockCommissionQueue as QueueItem[])
        .filter((q) => rep.has(q.lot_id))
        .map((q) => ({ ...q, score: 64, from_commission: true, has_protocol: true, hours_to_contract: 46 }));
      base = [...fromComm, ...base.map((q) => (rep.has(q.lot_id) ? { ...q, from_commission: true } : q))];
      base.sort((a, b) => Number(b.from_commission && rep.has(b.lot_id)) - Number(a.from_commission && rep.has(a.lot_id)));
    }
    return base.filter(
      (q) =>
        (!f.region || q.region === f.region) &&
        (!f.sector || q.sector === f.sector) &&
        (!f.family || q.signals.some((s) => s.family === f.family)) &&
        (!f.from_commission || q.from_commission),
    );
  });
  return data.map((q) => sanitizeItem(q, role));
}

/** Resolves a lot from the queue (LotDetail is contract v2; until then the placeholder uses this). */
export async function findLot(role: Role, lotId: string): Promise<QueueItem | null> {
  const all = await getQueue(role);
  return all.find((q) => q.lot_id === lotId) ?? null;
}

export async function getMethodology(r: Role): Promise<Methodology> {
  const role = apiRole(r);
  const data = await withFallback<Methodology>(`/api/methodology${qs({ role })}`, () => clone(mockMethodology as Methodology));
  if (role === "inspector") return data;
  // commission: no weights, no inspector-only / customer–firm signals
  return {
    ...data,
    score_rule: undefined,
    queue_rule: undefined,
    limitations: undefined,
    metrics: data.metrics ? { runtime: data.metrics.runtime } : undefined,
    signals: (data.signals ?? []).filter((s) => s.family !== "boglanish" && s.roles !== "inspector").map((s) => ({ ...s, weight: undefined, hit_rate: undefined })),
  };
}

/* ---------------- v2: lot detail + actions ---------------- */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class NotFoundError extends Error {}

export async function getLot(r: Role, lotId: string): Promise<LotDetail> {
  const role = apiRole(r);
  const path = `/api/lots/${encodeURIComponent(lotId)}${qs({ role })}`;
  if (await apiAvailable()) {
    try {
      const res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 404) throw new NotFoundError("Lot topilmadi");
      if (res.ok && (res.headers.get("content-type") ?? "").includes("json")) {
        setSource("api");
        return sanitizeLot((await res.json()) as LotDetail, role);
      }
    } catch (e) {
      if (e instanceof NotFoundError) throw e;
      if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("API javob bermadi. Qayta urinib ko‘ring.");
      throw e;
    }
  }
  setSource("mock");
  await new Promise((r) => setTimeout(r, 160));
  const m = mockLot(lotId, role);
  if (!m) throw new NotFoundError("Lot topilmadi");
  return m;
}

/** Defence in depth: commission never gets score / customer–firm signals / inspector-only fields. */
function sanitizeLot(d: LotDetail, role: ApiRole): LotDetail {
  if (role === "inspector") return d;
  const { score: _s, pool_rank: _p, in_queue: _q, in_watch: _w, from_commission: _f, top_reasons: _t, groups: _g, connectors: _c, decision: _d, ...rest } = d;
  void _s; void _p; void _q; void _w; void _f; void _t; void _g; void _c; void _d;
  return {
    ...rest,
    // The commission payload omits signals/audit entirely; default them so the page never crashes.
    signals: {
      narx: d.signals?.narx ?? [],
      ishtirok: d.signals?.ishtirok ?? [],
      vaqt: d.signals?.vaqt ?? [],
      boglanish: [],
    },
    timeline: (d.timeline ?? []).filter((t) => t.kind !== "inspector"),
    audit: (d.audit ?? []).filter((a) => a.role === "commission"),
  };
}

async function postJson<T>(path: string, body: unknown, mock: () => T): Promise<T> {
  if (await apiAvailable()) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status !== 204 && !res.headers.get("x-risk-offline")) {
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const j = await res.json();
          msg = typeof j?.detail === "string" ? j.detail : Array.isArray(j?.detail) ? j.detail.map((x: { msg?: string }) => x.msg).join("; ") : msg;
        } catch {
          /* non-JSON error body */
        }
        throw new ApiError(res.status, msg);
      }
      setSource("api");
      return (await res.json()) as T;
    }
  }
  setSource("mock");
  await new Promise((r) => setTimeout(r, 250));
  return mock();
}

export function postDecision(lotId: string, decision: DecisionAction, reason: string) {
  invalidateQueue();
  return postJson(`/api/lots/${encodeURIComponent(lotId)}/decision${qs({ role: "inspector" })}`, { decision, reason }, () => mockDecision(lotId, decision, reason));
}

export function postCommissionReport(lotId: string, action: CommissionAction, comment?: string) {
  invalidateQueue();
  const body = comment ? { action, comment } : { action };
  return postJson(`/api/lots/${encodeURIComponent(lotId)}/commission-report${qs({ role: "commission" })}`, body, () => mockCommissionReport(lotId, action, comment));
}

/* ---------------- v2: groups (inspector only) ---------------- */
export function getGroups(kind?: string): Promise<GroupSummary[]> {
  return withFallback<GroupSummary[]>(`/api/groups${qs({ role: "inspector", kind, limit: 200 })}`, () => mockGroups().filter((g) => !kind || g.kind === kind));
}

export async function getGroup(id: string): Promise<GroupDetail> {
  const path = `/api/groups/${encodeURIComponent(id)}${qs({ role: "inspector" })}`;
  if (await apiAvailable()) {
    try {
      const res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 404) throw new NotFoundError("Guruh topilmadi");
      if (res.ok && (res.headers.get("content-type") ?? "").includes("json")) {
        setSource("api");
        return (await res.json()) as GroupDetail;
      }
    } catch (e) {
      if (e instanceof NotFoundError) throw e;
      if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("API javob bermadi. Qayta urinib ko‘ring.");
      throw e;
    }
  }
  setSource("mock");
  await new Promise((r) => setTimeout(r, 160));
  return mockGroup(id);
}

/* ---------------- search (GET /api/search?q=) ---------------- */
export interface SearchLot {
  lot_id: string;
  title: string;
  customer?: string | null;
  region_name?: string | null;
  amount_som?: number | null;
}
export interface SearchFirm {
  id?: string;
  name: string;
  group_id?: string | null;
  groups?: string[];
  lots?: number;
}
export interface SearchResult {
  lots: SearchLot[];
  firms: SearchFirm[];
}

const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019\u02bb\u02bc`']/g, "'");

/** Live endpoint when available; otherwise (404 / offline) a client-side search over the cached queue. */
export async function search(q: string, r: Role, signal?: AbortSignal): Promise<SearchResult> {
  const role = apiRole(r);
  const term = q.trim();
  if (term.length < 2) return { lots: [], firms: [] };
  if (await apiAvailable()) {
    try {
      const res = await fetch(`/api/search${qs({ q: term, role })}`, { headers: { Accept: "application/json" }, signal });
      if (res.ok && (res.headers.get("content-type") ?? "").includes("json")) {
        const j = (await res.json()) as Partial<SearchResult> | SearchLot[];
        if (Array.isArray(j)) return { lots: j, firms: [] };
        return { lots: j.lots ?? [], firms: role === "inspector" ? (j.firms ?? []) : [] };
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw e;
    }
  }
  const pool = peekQueue(role) ?? (await getQueue(role).catch(() => [] as QueueItem[]));
  const t = norm(term);
  const lots = pool
    .filter((x) => norm(`${x.title} ${x.customer} ${x.lot_id} ${(x.batch_lot_ids ?? []).join(" ")}`).includes(t))
    .slice(0, 6)
    .map((x) => ({ lot_id: x.lot_id, title: x.title, customer: x.customer, region_name: x.region_name, amount_som: x.amount_som }));
  return { lots, firms: [] };
}

/* ---------------- /api/eda ---------------- */
export class NotReadyError extends Error {}

/** Live only: EDA is computed by the backend; no invented demo numbers. 404 → NotReadyError. */
export async function getEda(): Promise<Eda> {
  if (!(await apiAvailable())) {
    setSource("mock");
    throw new NotReadyError("API ulanmagan");
  }
  const res = await fetch("/api/eda", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404 || res.status === 204) throw new NotReadyError("/api/eda hali tayyor emas");
  if (!res.ok) throw new Error(`/api/eda: HTTP ${res.status}`);
  setSource("api");
  return (await res.json()) as Eda;
}

let methodologyCache: { role: ApiRole; p: Promise<Methodology> } | null = null;
/** Cached methodology (score bands, thresholds, VM-653) for the lot page. */
export function getMethodologyCached(r: Role): Promise<Methodology> {
  const role = apiRole(r);
  if (!methodologyCache || methodologyCache.role !== role) {
    const p = getMethodology(role).catch((e) => {
      methodologyCache = null;
      throw e;
    });
    methodologyCache = { role, p };
  }
  return methodologyCache.p;
}


/* ---------------- /api/network (inspector only) — Tarmoq tahlili: NeoTech (Risk) ---------------- */
export type NetNodeType = "supplier" | "customer" | "category" | "region";
export type NetEdgeType = "contract" | "cobid" | "handoff" | "sells" | "located";
export type NetLevel = "qizil" | "yashil";

export interface NetNode {
  id: string;
  type: NetNodeType;
  label: string;
  stir?: string | null;
  risk_score: number;
  risk_level: NetLevel;
  /** Louvain community id: descriptive only ("jamoa"), never a finding. */
  cluster: number;
  size: number;
  pagerank: number;
  betweenness: number;
  lots?: number;
  red_lots?: number;
  contract_amount?: number;
  region?: string | null;
  masked?: boolean;
  is_center?: boolean;
}

export interface NetLink {
  source: string;
  target: string;
  type: NetEdgeType;
  weight: number;
  count?: number;
  amount?: number;
  red?: number;
  jaccard?: number | null;
  never_beat?: boolean;
}

export interface NetGraph {
  nodes: NetNode[];
  links: NetLink[];
  metrics: { nodes: number; edges: number; clusters: number; density: number; total_nodes?: number; total_edges?: number; total_clusters?: number };
  /** false when the graph files are not loaded on the server */
  available?: boolean;
  truncated?: boolean;
  center?: string;
  depth?: number;
  disclaimer?: string;
  credit?: string;
}

export interface NetPartner {
  id: string;
  type: NetNodeType;
  label: string;
  weight: number;
  edge_type: NetEdgeType;
  risk_level?: NetLevel;
  count?: number;
  amount?: number;
  cluster?: number;
  direction?: "in" | "out";
  jaccard?: number | null;
  never_beat?: boolean;
}

export interface NetProfile {
  id: string;
  type: NetNodeType;
  type_uz?: string;
  label: string;
  stir?: string | null;
  risk_score: number;
  risk_level: NetLevel;
  cluster: number;
  masked?: boolean;
  region?: string | null;
  metrics: {
    pagerank?: number | null;
    betweenness?: number | null;
    pagerank_pct?: number | null;
    degree?: number;
    weighted_degree?: number | null;
    lots?: number;
    lots_etender?: number;
    contract_amount?: number | null;
    red_lots?: number;
    scored_lots?: number;
    red_share?: number | null;
    handoffs?: number;
    protocol_bids?: number;
    protocol_wins?: number;
  };
  radar: { axis: string; key: string; value: number; hint?: string }[];
  partners: NetPartner[];
  nearest_clusters: { cluster: number; size: number; shared_links: number }[];
  cluster_info?: { size: number; red_share: number | null; density: number | null; total_amount: number | null } | null;
  timeline: { month: string; amount: number | null; lots: number; red: number }[];
  last_lots: { lot_id: string; title: string; date: string | null; amount_som: number | null; score: number | null; counterparty: string | null }[];
  signals: { key: string; value: number | null; text: string }[];
  explanations: string[];
  disclaimer?: string;
  credit?: string;
}

export interface NetFilters {
  types: NetNodeType[];
  risk: "all" | NetLevel;
  min_weight: number;
}

const EMPTY_NET: NetGraph = { nodes: [], links: [], metrics: { nodes: 0, edges: 0, clusters: 0, density: 0 }, available: false };

/** Overview graph. Offline (no API) -> empty graph with available=false; the page explains it. mask=1 always. */
export function getNetwork(f: NetFilters): Promise<NetGraph> {
  const path = `/api/network${qs({ role: "inspector", types: f.types.join(","), risk: f.risk, min_weight: f.min_weight > 1 ? f.min_weight : undefined, limit_nodes: 300, mask: 1 })}`;
  return withFallback<NetGraph>(path, () => clone(EMPTY_NET));
}

async function getLive<T>(path: string, notFound: string): Promise<T> {
  if (!(await apiAvailable())) {
    setSource("mock");
    throw new NotReadyError("API ulanmagan: tarmoq faqat jonli ma’lumotda ishlaydi");
  }
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("API javob bermadi. Qayta urinib ko‘ring.");
    throw e;
  }
  if (res.status === 404) throw new NotFoundError(notFound);
  if (res.status === 204 || res.headers.get("x-risk-offline")) throw new NotReadyError("API ulanmagan");
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  setSource("api");
  return (await res.json()) as T;
}

export function getNetNode(id: string): Promise<NetProfile> {
  return getLive<NetProfile>(`/api/network/node/${encodeURIComponent(id)}${qs({ role: "inspector", mask: 1 })}`, "Tarmoqda bunday tugun topilmadi");
}

export function getNetEgo(id: string, depth: 1 | 2): Promise<NetGraph> {
  return getLive<NetGraph>(`/api/network/ego/${encodeURIComponent(id)}${qs({ role: "inspector", depth, limit_nodes: 160, mask: 1 })}`, "Tarmoqda bunday tugun topilmadi");
}
