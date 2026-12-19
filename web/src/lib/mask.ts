import { useSyncExternalStore } from "react";

/**
 * "Demo niqobi": masks every supplier firm name (legal entities too) as "Firma A/B/C…", consistently per page.
 * Default OFF; the presenter turns it on for stage. Names are registered with an explicit label where the page
 * already uses letters (price chart, group ring), otherwise assigned in order of first appearance.
 */
const KEY = "risk.demoMask";
let on = (() => {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();
const subs = new Set<() => void>();

export const getMask = () => on;
export function setMask(v: boolean) {
  on = v;
  try {
    window.localStorage.setItem(KEY, v ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
  subs.forEach((f) => f());
}
export function useMask(): boolean {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    getMask,
    getMask,
  );
}

let page = "";
const labels = new Map<string, string>(); // normalised name -> label
const raws = new Map<string, string>(); // every raw spelling seen -> label (for maskText)
/** Quotes and spacing differ between API fields ("TOPO-GEODEZIYA" MCHJ vs TOPO-GEODEZIYA MCHJ): compare without them. */
const QUOTES = /["'`«»“”„‘’ʻʼ]/g;
const norm = (s: string) => s.replace(QUOTES, "").trim().replace(/\s+/g, " ").toUpperCase();
function ensurePage() {
  const p = typeof window !== "undefined" ? window.location.pathname : "";
  if (p !== page) {
    page = p;
    labels.clear();
    raws.clear();
  }
}
const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `A${i - 25}`);

/**
 * Register page firms with explicit labels (e.g. ["SADIYA … MCHJ", "Firma A"]). Idempotent.
 * `force`: the page owns the letters (group page) — overwrite labels assigned earlier by maskName().
 */
export function registerFirms(pairs: [string, string][], force = false) {
  ensurePage();
  pairs.forEach(([n, l]) => {
    if (!n) return;
    const k = norm(n);
    if (force || !labels.has(k)) labels.set(k, l);
    raws.set(n.trim(), labels.get(k)!);
    const c = n.replace(/\s+/g, " ").trim();
    if (c !== n.trim()) raws.set(c, labels.get(k)!);
  });
}

/** Letter for the i-th firm: A…Z, then A1, A2… (never repeats, unlike i % 26). */
export const firmLetter = (i: number) => letter(i);

export function maskName(name: string | null | undefined): string {
  if (!name) return name ?? "";
  if (!on) return name;
  ensurePage();
  const k = norm(name);
  if (!labels.has(k)) labels.set(k, `Firma ${letter(labels.size)}`);
  const l = labels.get(k)!;
  raws.set(name.trim(), l);
  return l;
}

/** Legal-form words that may wrap a name in free text: MCHJ "X", "X" MChJ, OOO «X», ЧП X… */
const FORM = String.raw`(?:MCHJ|MChJ|МЧЖ|XK|QK|OK|ICHK|AJ|DUK|YaTT|YTT|OOO|ООО|ЧП|ИП|АО|LLC|Masuliyati cheklangan jamiyati|mas['‘’ʻ\x60]?uliyati cheklangan jamiyati?)`;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FORM_RE = new RegExp(String.raw`(^|\s)${FORM}(?=\s|$)`, "gi");

/** Replace registered firm names inside free text (API explanations, facts, reasons, evidence). */
export function maskText(text: string): string {
  if (!on || !text) return text;
  ensurePage();
  let t = text;
  // 1) exact spellings first (API text reuses the very same strings), longest first
  [...raws.entries()]
    .filter(([raw]) => raw.length >= 4)
    .sort((a, b) => b[0].length - a[0].length)
    .forEach(([raw, l]) => {
      if (t.includes(raw)) t = t.split(raw).join(l);
    });
  // 2) core names (quotes and legal form stripped), longest first, so 'X MCHJ', '"X" MCHJ' and 'MCHJ X' all match
  const cores = new Map<string, string>();
  for (const [raw, l] of raws) {
    const core = raw
      .replace(/mas\S?uliyati\s+cheklangan\s+jamiyati?/gi, " ")
      .replace(QUOTES, " ")
      .replace(FORM_RE, " ")
      .trim()
      .replace(/\s+/g, " ");
    if (core.length >= 4) cores.set(core, l);
  }
  [...cores.entries()]
    .sort((a, b) => b[0].length - a[0].length)
    .forEach(([core, l]) => {
      const body = core.split(" ").map(esc).join(String.raw`[\s"'\x60«»“”‘’ʻʼ]+`);
      const re = new RegExp(String.raw`(?:${FORM}\s+)?(?:["'«“‘]\s*)?${body}(?:\s*["'»”’])?(?:\s+${FORM})?`, "gi");
      t = t.replace(re, l);
    });
  return t;
}
