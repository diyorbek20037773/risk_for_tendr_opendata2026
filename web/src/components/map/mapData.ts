import { useEffect, useState } from "react";

/** Real map events from GET /api/map/events (inspector only). Every visual on the home map reads from here. */
export interface MapRegion {
  code: string;
  name: string;
  /** lots with a protocol in the last `fill_days` days, and how many of them had <= 2 bidders */
  lots_90d: number;
  low_comp_90d: number;
  low_comp_share: number | null;
  /** active pre-contract window (meta.contract_window_days) */
  window_lots: number;
  window_low_comp: number;
  window_signal_lots: number;
  queue_cases: number;
  /** suspicious groups (rings) that won lots in this region */
  rings: number;
}

export interface MapArc {
  group_id: string;
  kind: string;
  n_firms: number;
  group_lots: number;
  /** direction follows time: the group won in `from` first, later in `to` */
  from: string;
  to: string;
  lots: number;
  amount_som: number;
  direction: "time" | "none";
  first_from: string | null;
  first_to: string | null;
  firms_both: number;
  top_firms: string[];
}

export interface MapPulse {
  lot_id: string;
  region: string | null;
  score: number | null;
  from_commission: boolean;
  case_size: number;
  status?: string | null;
  title: string;
  /** "agent" = row added by the NeoTech agent (only rows with a known region are sent) */
  source?: "risk" | "agent" | string;
  /** the agent checked this row (added or enriched) */
  agent?: boolean;
}

export interface MapDay {
  date: string;
  protocols: number;
  signals: number;
  unknown_region: number;
  /** region code -> [new protocols, of them with a risk signal] */
  regions: Record<string, [number, number]>;
}

export interface MapEvents {
  data_as_of: string;
  today: string;
  window_days: number;
  window_from: string;
  window_lots: number;
  fill_days: number;
  low_comp_max: number;
  regions: MapRegion[];
  arcs: MapArc[];
  pulses: MapPulse[];
  /** cases in today's inspector queue (= KPI "Navbatda"; includes agent rows without a region) */
  queue_total?: number;
  days: MapDay[];
}

const TTL_MS = 60_000; // queue status can change after an inspector decision
let cache: { at: number; p: Promise<MapEvents> } | null = null;

export function loadMapEvents(): Promise<MapEvents> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.p;
  const p = fetch("/api/map/events?role=inspector&masked=1", { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10_000) })
    .then(async (r) => {
      // the dev proxy answers 204 + x-risk-offline when the backend is down: the map falls back to overview data
      if (r.status === 204 || r.headers.get("x-risk-offline")) throw new Error("offline");
      if (!r.ok) throw new Error(`/api/map/events: HTTP ${r.status}`);
      if (!(r.headers.get("content-type") ?? "").includes("json")) throw new Error("not json");
      return (await r.json()) as MapEvents;
    })
    .catch((e) => {
      cache = null;
      throw e;
    });
  cache = { at: now, p };
  return p;
}

export interface MapEventsState {
  data: MapEvents | null;
  /** true once the request finished (with data or with an error) */
  settled: boolean;
}

export function useMapEvents(enabled = true): MapEventsState {
  const [st, setSt] = useState<MapEventsState>({ data: null, settled: !enabled });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadMapEvents()
      .then((d) => alive && setSt({ data: d, settled: true }))
      .catch(() => alive && setSt({ data: null, settled: true }));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return st;
}

const MONTHS_UZ = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];
const MONTHS_RU = ["янв.", "февр.", "марта", "апр.", "мая", "июня", "июля", "авг.", "сент.", "окт.", "нояб.", "дек."];

/** "2026-11-27" -> "27-noyabr" (ru: "27 нояб.") */
export function dayLabel(iso: string, ru = false): string {
  const d = Number(iso.slice(8, 10));
  const m = Number(iso.slice(5, 7));
  if (!d || !m) return iso;
  return ru ? `${d} ${MONTHS_RU[m - 1]}` : `${d}-${MONTHS_UZ[m - 1]}`;
}

/** Plain-Uzbek name of the group kind. */
export function kindLabel(kind: string): string {
  if (kind === "refusal") return "rad etish zanjiri";
  if (kind === "always_loser") return "doim yutqazadigan guruh";
  if (kind === "community") return "jamoa";
  return "guruh";
}
