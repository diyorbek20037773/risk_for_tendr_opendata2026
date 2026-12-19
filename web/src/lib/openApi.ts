// /api/open/* — ochiq ma'lumotlar (rol so'ramaydi). Backend: api/open_data.py
export interface Explanation {
  title: string;
  summary: string;
  why: string[];
  check: string[];
}

export interface CitizenLot {
  lot_id: string;
  trade_id: number | null;
  title: string | null;
  customer: string | null;
  region: string | null;
  region_name: string | null;
  amount_som: number | null;
  protocol_date: string | null;
  n_participants: number | null;
  points_total: number | null;
  points_band: string | null;
  signals: string[];
  new_pair: boolean;
  weekend: boolean;
  etender_url: string | null;
  explanation?: { uz: Explanation; ru: Explanation } | null;
}

export interface License {
  name: string;
  url: string;
}

export interface CitizenResponse {
  data_as_of: string;
  total_lots: number;
  explanations_meta: { model: string; generated_at: string; note: string } | null;
  lots: CitizenLot[];
  license: License;
  attribution: string;
  disclaimer: string;
}

export interface Dataset {
  id: string;
  title: string;
  description: string;
  rows: number;
  updated: string;
  license: License;
  downloads: Record<string, string>;
  fields: string[];
  privacy: string;
}

export interface Catalog {
  title: string;
  data_as_of: string;
  license: License;
  attribution: string;
  disclaimer: string;
  datasets: Dataset[];
  explanations: { count: number; meta: { model: string; generated_at: string } | null; url: string };
  sources: { name: string; what: string; url: string; rows?: number }[];
  api: { path: string; what: string }[];
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  if (!(res.headers.get("content-type") ?? "").includes("json")) throw new Error("API javob bermadi");
  return (await res.json()) as T;
}

export const getCitizen = () => get<CitizenResponse>("/api/open/citizen");
export const getCatalog = () => get<Catalog>("/api/open/catalog");
