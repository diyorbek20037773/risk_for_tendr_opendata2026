import { useEffect, useState } from "react";
import type { MatchField } from "./riskApi";
import type { RIconKey } from "./RiskIcons";

/** One accent red for risk across the page. */
export const RED = "#F61718";
export const RED_SOFT = "var(--risk-high-soft)";

export const MATCH_META: Record<MatchField, { icon: RIconKey; label: string; short: string }> = {
  same_address_house: { icon: "address", label: "bir manzil", short: "manzil" },
  same_founder: { icon: "user", label: "bir ta’sischi", short: "ta’sischi" },
  same_director: { icon: "director", label: "bir rahbar", short: "rahbar" },
  cross_role: { icon: "roles", label: "rollar kesishgan", short: "rollar" },
  founder_chain: { icon: "link", label: "ta’sischilar zanjiri", short: "zanjir" },
  same_phone: { icon: "phone", label: "bir telefon", short: "telefon" },
  same_email: { icon: "mail", label: "bir email", short: "email" },
  reg_within_30d: { icon: "calendar", label: "30 kun ichida ochilgan", short: "30 kun" },
  new_winner: { icon: "new", label: "yangi g‘olib firma", short: "yangi firma" },
};

/** Card / filter chip groups (clearest types; founder, director, phone, email grouped). */
export type ChipKey = "address" | "roles" | "owner" | "new_pair";
export const CHIP_META: Record<ChipKey, { icon: RIconKey; label: string }> = {
  address: { icon: "address", label: "bir manzil" },
  roles: { icon: "roles", label: "rahbar ↔ ta’sischi" },
  owner: { icon: "user", label: "egasi / aloqa" },
  new_pair: { icon: "new", label: "yangi juftlik" },
};
export function chipsOf(l: { link_matches: MatchField[]; new_pair: boolean | null }): ChipKey[] {
  const m = new Set(l.link_matches);
  const out: ChipKey[] = [];
  if (m.has("same_address_house")) out.push("address");
  if (m.has("cross_role")) out.push("roles");
  if (["same_founder", "same_director", "founder_chain", "same_phone", "same_email"].some((f) => m.has(f as MatchField))) out.push("owner");
  if (l.new_pair) out.push("new_pair");
  return out;
}
export const pct = (x: number) => `${Math.round(x * 100)}%`;

export const LINK_FIELDS: MatchField[] = ["same_address_house", "same_founder", "same_director", "cross_role", "founder_chain", "same_phone", "same_email"];

/** Registry fields compared, in the order the side-by-side table shows them. */
export const FIELD_ROWS: { field: MatchField; title: string; hint: string }[] = [
  { field: "same_founder", title: "Ta’sischi", hint: "umumiy ta’sischi bormi" },
  { field: "same_director", title: "Rahbar", hint: "bir xil rahbar" },
  { field: "cross_role", title: "Rollar", hint: "biri rahbar, boshqasida ta’sischi" },
  { field: "founder_chain", title: "Egalik zanjiri", hint: "uchinchi firma orqali" },
  { field: "same_address_house", title: "Yuridik manzil", hint: "bir uy raqami" },
  { field: "same_phone", title: "Telefon", hint: "bir raqam" },
  { field: "same_email", title: "Email", hint: "bir manzil" },
  { field: "reg_within_30d", title: "Ro‘yxatdan o‘tgan sana", hint: "30 kun ichida (kontekst)" },
  { field: "new_winner", title: "G‘olib yoshi", hint: "tenderdan <180 kun oldin ochilgan (kontekst)" },
];

/** Animated count-up (requestAnimationFrame); jumps straight to the value with prefers-reduced-motion. */
export function useCountUp(target: number | null | undefined, reduced: boolean, ms = 1400): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (target === null || target === undefined) return;
    if (reduced) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(Math.round(target * e));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduced, ms]);
  return v;
}

export const shortTitle = (s: string, n = 90) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
