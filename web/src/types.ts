// Mirrors app/API_CONTRACT.md (v1). Do not diverge — the lead owns the contract.
export type Family = "narx" | "ishtirok" | "vaqt" | "boglanish";
/** UI roles. "agency" = Korrupsiyaga qarshi kurashish agentligi (uses inspector-level data on shared pages). */
export type Role = "inspector" | "commission" | "agency";
/** Roles the existing backend endpoints accept (see api.ts apiRole). */
export type ApiRole = "inspector" | "commission";

export interface SignalChip {
  code: string;
  family: Family;
  label: string;
}

export interface QueueItem {
  lot_id: string;
  trade_id: number;
  title: string;
  customer: string;
  region: string | null;
  region_name: string | null;
  sector: string | null;
  amount_som: number;
  /** 0–100 for inspector; null for commission — never render when null. */
  score: number | null;
  signals: SignalChip[];
  hours_to_contract: number | null;
  from_commission: boolean;
  has_protocol: boolean;
  /** v2 (optional until backend ships): lots bundled into one package / batch. */
  batch_size?: number;
  batch_lot_ids?: string[];
  n_participants?: number;
  protocol_date?: string;
  /** decision state of the case (backend: inspector decision); decided cases sit below open ones */
  status?: string | null;
  /** commission: number of plain facts about the bidders */
  facts_count?: number;
  facts?: unknown[];
  decision?: { action: string; at?: string } | null;
  /** inspector only (api/points.py): open points of the winner vs 2nd-place pair (max over the package) */
  points_total?: number;
  points_band?: string | null;
}

export interface RegionStat {
  code: string;
  name: string;
  deals: number;
  low_comp_share: number;
  queue_count: number;
  risky_count: number;
}

export interface Arc {
  group_id: string;
  from: string;
  to: string;
  lots: number;
  amount_som: number;
}

export interface TrendPoint {
  month: string;
  narx: number;
  ishtirok: number;
  vaqt: number;
  boglanish: number;
}

export interface Overview {
  data_as_of: string;
  kpis: {
    new_protocols_today: number;
    new_protocols_delta_pct: number | null;
    queue_size: number;
    watch_amount_som: number;
    commission_reports: number;
  };
  regions: RegionStat[];
  arcs: Arc[];
  queue_top: QueueItem[];
  signal_trend: TrendPoint[];
  totals: { lots: number; protocols: number; red_share_population: number };
  /** NOT in contract v1 (optional extension): short histories for KPI sparklines. */
  kpi_trends?: {
    months?: string[];
    protocols?: number[];
    new_protocols?: number[];
    queue?: number[];
    watch_amount?: number[];
    commission?: number[];
    commission_reports?: number[];
  };
}

export interface Health {
  status: string;
  data_as_of: string;
  lots: number;
  protocols: number;
}

export interface QueueFilters {
  region?: string | null;
  sector?: string | null;
  family?: Family | null;
  from_commission?: boolean;
}

export type Vm653CoverageRow = { n?: number; no?: number; title?: string; title_uz?: string; status?: string; note?: string };

/** GET /api/methodology — typed loosely; only the fields the UI renders. */
export interface MethodologySignal {
  code: string;
  family: Family;
  label: string;
  definition: string;
  roles?: "both" | "inspector" | string;
  weight?: number;
  hit_rate?: { lots: number; applicable: number; rate: number; in_window_lots?: number };
}

export interface Methodology {
  signals: MethodologySignal[];
  data_as_of?: string;
  lots?: number;
  protocols?: number;
  disclaimer?: string;
  commission_view?: string;
  score_rule?: string;
  queue_n?: number;
  queue_rule?: string;
  window_rationale?: string;
  contract_window_days?: number;
  near_simultaneous_min?: number;
  metrics?: {
    runtime?: { lots_10k?: number; seconds_10k?: number; full_lots?: number; full_seconds?: number; requirement?: string; passed?: boolean; text?: string };
    synthetic?: { label?: string; precision_at_20?: number; lift_at_20?: number; recall_at_20?: number; text?: string };
    /** weak labels: lots investigated by @revizor_uzb journalists (inspector payload only) */
    journalist?: {
      positives?: number;
      case_control_registry?: {
        cases?: number;
        controls?: number;
        registry_any_link?: { auc?: number; sensitivity?: number; false_positive_rate?: number };
        score_without_registry?: { auc?: number };
        score_with_registry?: { auc?: number };
        baseline_le2_bidders?: { auc?: number };
      };
    };
  };
  limitations?: string[];
  watch_threshold?: number;
  /** new 0-100 scale bands (API v2.3); falls back to 0-30 / 30-50 / 50+ */
  score_bands?: { from?: number; to?: number; min?: number; max?: number; label?: string; label_uz?: string; key?: string }[];
  /** API shape: /api/methodology → vm653.coverage (25 indicators) */
  vm653?: { title?: string; citation?: string; source_note?: string; coverage?: Vm653CoverageRow[]; summary?: Record<string, number> };
  /** legacy/mock shape, kept as a fallback */
  vm653_coverage?: Vm653CoverageRow[];
  vm653_note?: string;
}

/* ---------------- v2: LotDetail ---------------- */
export type DecisionAction = "investigate" | "info_request" | "dismiss";
export type CommissionAction = "report" | "no_signal";

export interface Bid {
  firm_id: string;
  name: string;
  price: number | null;
  price_total: number | null;
  vat: number | null;
  pct_of_start: number | null;
  tech: number | null;
  final: number | null;
  submitted_at: string | null;
  is_winner: boolean;
  is_reserve: boolean;
  qualified: boolean;
  vat_anomaly: boolean;
}

export interface TimelineEvent {
  at: string | null;
  kind: "bid" | "protocol" | "deal" | "commission" | "inspector";
  label: string;
}

export interface PairHistory {
  a: string;
  b: string;
  a_id: string;
  b_id: string;
  together: number;
  a_wins: number;
  b_wins: number;
  history: { lot_id: string; date: string; a_pct: number | null; b_pct: number | null; winner: "a" | "b" }[];
}

export interface SignalCard {
  code: string;
  family: Family;
  label: string;
  definition: string;
  applicable: boolean;
  fired: boolean | null;
  explanation: string;
  evidence: Record<string, unknown> | null;
  weight?: number;
  /** VM 653-son qaror indikatorlari (API v2.3): [{n: 9, title: "..."}] */
  vm653?: (Vm653Ref | number | string)[];
  /** "Tekshirish: ..." — what the inspector should verify for this signal */
  check_uz?: string;
}

export interface Vm653Ref {
  n?: number;
  no?: number;
  id?: number | string;
  title?: string;
  title_uz?: string;
}

export interface AuditEntry {
  at: string;
  lot_id: string;
  role: Role;
  action: DecisionAction | CommissionAction;
  reason: string | null;
}

export interface LotDetail {
  lot_id: string;
  trade_id: number;
  title: string;
  customer: string;
  region: string | null;
  region_name: string | null;
  sector: string | null;
  start_amount: number | null;
  contract_amount: number | null;
  currency: string;
  amount_som: number | null;
  n_participants: number;
  price_drop: number | null;
  status: string;
  protocol_date: string;
  lot_url: string;
  has_protocol: boolean;
  valuation: string | null;
  protocol_source: string | null;
  in_window: boolean;
  hours_to_contract: number | null;
  winner: string;
  batch_size: number;
  batch_lot_ids: string[];
  bids: Bid[];
  timeline: TimelineEvent[];
  pair_history: PairHistory[];
  signals: Record<Family, SignalCard[]>;
  audit: AuditEntry[];
  disclaimer: string;
  score?: number;
  pool_rank?: number | null;
  in_queue?: boolean;
  in_watch?: boolean;
  from_commission?: boolean;
  top_reasons?: string[];
  groups?: { group_id: string; kind: "refusal" | "always_loser" }[];
  connectors?: { code: string; family: "boglanish"; label: string; status: string; explanation: string }[];
  decision?: AuditEntry | null;
  commission_action?: AuditEntry | null;
  /** commission view (v2.1): "A va B avval N marta birga qatnashgan." */
  pair_facts?: { a: string; b: string; together: number; text?: string }[];
  /** commission view: plain facts about this lot's bidders (API v2.1) */
  facts?: (string | { label?: string; text?: string; value?: string | number; family?: Family })[];
  /** open-registry comparison of winner vs reserve (API, upcoming) */
  registry?: Registry | null;
  /** server-side PDF brief (inspector); falls back to window.print() when absent */
  report_url?: string | null;
  /** inspector only (API_CONTRACT.md §14): the NeoTech agent checked this lot */
  agent?: LotAgent | null;
  /** inspector only: when the agent compared winner and reserve on orginfo.uz (registry_status = evaluated) */
  registry_evaluated_at?: string | null;
  /** inspector only: our own score before the agent's codes were added */
  score_ours?: number;
  /** true = the lot is not in our data; the agent found it (only agent fields are filled) */
  agent_only?: boolean;
  processed_at?: string | null;
  credit?: string;
  /** inspector only (api/points.py): transparent points of the winner vs 2nd-place pair */
  points?: LotPoints | null;
}

export interface PointsField {
  field: string;
  label: string;
  points: number;
  /** null = not checked (registry not fetched / pair unknown) */
  match: boolean | null;
}

export interface PointsGroup {
  key: "A" | "B" | "C" | "D";
  label: string;
  points: number;
  max: number;
  status: "matched" | "none" | "unchecked";
  matched: string[];
  fields: PointsField[];
  note: string | null;
  new_pair_info?: { winner_prior_wins: number; reserve_prior_wins: number } | null;
}

export interface PointsFirm {
  individual: boolean;
  known: boolean;
  orginfo_url: string | null;
}

export interface LotPoints {
  total: number;
  band: { key: "review" | "queue" | "watch"; label: string } | null;
  groups: PointsGroup[];
  unchecked: string[];
  registry_checked: boolean;
  registry_source: string | null;
  registry_checked_at: string | null;
  pair_known: boolean;
  firms: { winner: PointsFirm; reserve: PointsFirm };
  etender_url: string | null;
  protocol_url: string | null;
  disclaimer: string;
  cap: number;
  /** "2 firma solishtirildi: g'olib va 2-o'rindagi firma" (3rd/4th bidders are not compared) */
  compared?: { n: number; n_participants: number | null; text: string } | null;
  /** how many firms in our registry share the matched address / phone / email (counts only, no raw values) */
  frequency?: {
    n_firms: number;
    as_of: string | null;
    cross_role: "winner_director" | "reserve_director" | "both" | null;
    items: { field: string; n: number; n_firms: number; shared: boolean; text: string; note: string | null }[];
  } | null;
  registry_as_of?: string | null;
  protocol_date?: string | null;
  next_step?: { group: "A" | "B" | "C" | "D"; text: string } | null;
  /** graph node ids for /tarmoq?pair=a,b */
  net_pair?: { a: string; b: string; url: string } | null;
}

export interface LotAgentSignal {
  code: string;
  family: Family | string | null;
  text_uz: string | null;
  check_uz: string | null;
  vm653: string | null;
  /** mapped to our signal code (null = shown as text only, not scored) */
  our_code: string | null;
  our_label: string | null;
  our_weight: number | null;
}

export interface LotAgent {
  status: "agent_recommended" | "agent_watch" | string;
  agent_score: number | null;
  registry_status: string | null;
  registry_note_uz: string | null;
  processed_at: string | null;
  mode: string | null;
  credit: string;
  /** our rule applied to the agent's codes */
  score: number;
  score_raw: number;
  our_codes: string[];
  /** codes that enter the queue / lot score (recommended: all mapped; watch: only an evaluated registry link) */
  counted_codes: string[];
  signals: LotAgentSignal[];
  evidence_uz: string[];
  checks_uz: string[];
  source_urls: string[];
  registry_link: boolean;
  registry_hits_uz: string[];
  registry_text_uz: string | null;
  registry_evaluated_at: string | null;
  winner_stir: string | null;
  reserve_stir: string | null;
  in_our_data: boolean;
}

/* ---------------- v2: groups ---------------- */
export type GroupKind = "refusal" | "always_loser" | "rotation";

export interface GroupSummary {
  group_id: string;
  kind: GroupKind;
  n_firms: number;
  lots: number;
  amount_som: number;
  regions?: string[];
}

export interface GroupEdge {
  from: string;
  to: string;
  from_name: string;
  to_name: string;
  lots: number;
  amount_som: number;
  lot_ids: string[];
  reciprocal: boolean;
  in_cycle: boolean;
  /** "refusal" (rejected -> reserve winner) | "cobid_loss" (bid together, `from` won) */
  type?: string;
}

export interface GroupDetail {
  group_id: string;
  kind: GroupKind;
  n_firms: number;
  firms: { id: string; name: string; lots_out: number; lots_in: number; net_id?: string | null }[];
  edges: GroupEdge[];
  cycles: string[][];
  total_amount_som: number;
  n_lots: number;
  lots: {
    lot_id: string;
    date: string | null;
    title: string | null;
    customer: string | null;
    region: string | null;
    region_name: string | null;
    amount_som: number | null;
    from_name: string | null;
    to_name: string | null;
  }[];
  regions: string[];
  explanation: string;
  note: string;
  disclaimer: string;
}

/* ---------------- /api/eda (shape parsed defensively; see Tahlil.tsx) ---------------- */
export type Eda = Record<string, unknown>;

/* ---------------- registry comparison (LotDetail.registry) ---------------- */
export interface RegistryFirm {
  label: string;
  name: string;
  stir?: string | null;
  reg_date?: string | null;
  status?: string | null;
  address?: string | null;
  oked?: string | null;
}
export interface RegistryMatch {
  field: "founder" | "director" | "address" | "phone" | "email" | "reg_period" | "chain";
  match: boolean;
  detail_uz?: string;
}
export interface Registry {
  source: string;
  checked_at: string;
  winner: RegistryFirm;
  reserve: RegistryFirm;
  matches: RegistryMatch[];
}
