/* GET /api/risks, /api/risks/{lot_id} (api/risks.py) and the agent replay feed. Inspector only. */

export type MatchField =
  | "same_address_house"
  | "same_founder"
  | "same_director"
  | "cross_role"
  | "founder_chain"
  | "same_phone"
  | "same_email"
  | "reg_within_30d"
  | "new_winner";

export interface RiskFirm {
  firm_id: string | null;
  name: string | null;
  individual: boolean;
}

export interface RiskLot {
  lot_id: string;
  trade_id: number | null;
  title: string;
  customer: string;
  region: string | null;
  region_name: string | null;
  region_source: "lot" | "firm_address" | null;
  amount_som: number | null;
  protocol_date: string | null;
  etender_url: string;
  n_participants: number | null;
  score: number;
  origin: "tekshiruv" | "agent" | "bayonnoma";
  winner: RiskFirm;
  reserve: RiskFirm;
  district: string | null;
  exact_address: boolean | null;
  orginfo_as_of: string | null;
  management_as_of: string | null;
  source_registry: string;
  matches: MatchField[];
  link_matches: MatchField[];
  n_links: number;
  n_matches: number;
  has_link: boolean;
  lot_page: string;
  origin_label?: string;
  registry_checked: boolean;
  /** method 2: reserve never won before AND winner wins for the first time (prior-only deal history) */
  new_pair: boolean | null;
  new_pair_info: NewPairInfo | null;
  weekend: boolean;
  in_window: boolean;
  methods: Method[];
  evidence: number;
  /** api/points.py: open points (max 100) and band ("Ko'rish kerak" ≥40, "Kuzatuv" 20–39, null below 20) */
  points_total: number;
  points_band: string | null;
}

export type Method = "registry" | "new_pair";

export interface NewPairInfo {
  winner_prior_wins?: number;
  reserve_prior_wins?: number;
  winner_prior_bids?: number;
  reserve_prior_bids?: number;
  history?: { months: number; winner_wins: number[]; reserve_wins: number[]; winner_bids: number[]; reserve_bids: number[] };
}

export interface RiskDetail extends RiskLot {
  fields: { field: MatchField; label: string; match: boolean; link: boolean }[] | null;
  agent_summary_uz: string;
  checks_uz: string[];
  vm653: string[];
  credit: string;
  disclaimer: string;
}

export interface RisksResponse {
  summary: {
    lots_checked: number;
    lots_with_link: number;
    by_origin: Record<"tekshiruv" | "agent", { checked: number; with_link: number }>;
    agent_cases_total: number;
    by_type: Record<MatchField, number>;
    no_region: number;
    orginfo_as_of: string | null;
    /** data/meta.json data_as_of (YYYY-MM-DD): the replay cut-off */
    data_as_of?: string | null;
    new_pair_checked: number;
    new_pair_hits: number;
    new_pair_live: number;
    both: number;
    risk_lots: number;
    deals_history: number;
    protocols: number;
  };
  ledger: {
    new_pair: { case_share: number; control_share: number; lift: number; label: string };
    combined: { case_share: number; control_share: number; label: string };
    address: { case_share: number; control_share: number };
    cross_role: { case_share: number; control_share: number };
    weekend: { case_share: number; control_share: number; note: string };
    source: string;
  };
  proof: { case_share: number; control_share: number; cases: number; controls: number; label: string; source: string };
  field_labels: Record<MatchField, string>;
  link_fields: MatchField[];
  context_fields: MatchField[];
  lots: RiskLot[];
  credit: string;
  disclaimer: string;
}

export interface AgentEvent {
  ts: string;
  seq: number;
  lot: string | null;
  step: "watch" | "read" | "lookup" | "compare" | "score" | "queue";
  status: "ok" | "skipped" | "error";
  message_uz: string;
}

async function getJson<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  } catch (e) {
    if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("API javob bermadi. Qayta urinib ko‘ring.");
    throw new Error("API bilan aloqa yo‘q. Qayta urinib ko‘ring.");
  }
  if (res.status === 204 || res.headers.get("x-risk-offline")) throw new Error("API ulanmagan: bu bo‘lim faqat jonli ma’lumotda ishlaydi.");
  if (res.status === 403) throw new Error("Bu bo‘lim faqat inspektor uchun.");
  if (res.status === 404) throw new Error("Bu lot reestr tekshiruvida topilmadi.");
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json")) throw new Error("API ulanmagan: bu bo‘lim faqat jonli ma’lumotda ishlaydi.");
  return (await res.json()) as T;
}

const cache = new Map<string, Promise<unknown>>();
function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const p = fn().catch((e) => {
    cache.delete(key);
    throw e;
  });
  cache.set(key, p);
  return p;
}

export const getRisks = (masked: boolean) =>
  cached(`risks:${masked}`, () => getJson<RisksResponse>(`/api/risks?role=inspector&masked=${masked ? 1 : 0}`));

export const getRisk = (lotId: string, masked: boolean) =>
  cached(`risk:${lotId}:${masked}`, () => getJson<RiskDetail>(`/api/risks/${encodeURIComponent(lotId)}?role=inspector&masked=${masked ? 1 : 0}`));

/** Real agent events in the order the agent wrote them (API returns newest first). */
export const getAgentReplay = () =>
  cached("agent-replay", async () => {
    const d = await getJson<{ events: AgentEvent[]; meta?: { credit?: string } }>("/api/agent/feed?role=inspector");
    return [...(d.events ?? [])].sort((a, b) => a.seq - b.seq);
  });
