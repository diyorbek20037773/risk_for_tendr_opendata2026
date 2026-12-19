import { getLang } from "./i18n";
import { maskText } from "./mask";
// Uzbek number style: thousands separated by spaces, decimal comma.
const NBSP = " ";

export function fmtInt(n: number): string {
  const s = Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return n < 0 ? `−${s}` : s;
}

export function fmtDec(n: number, digits = 1): string {
  const fixed = Math.abs(n).toFixed(digits);
  const [i, d] = fixed.split(".");
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const out = d && Number(d) !== 0 ? `${int},${d}` : int;
  return n < 0 ? `−${out}` : out;
}

/** 0.357 -> "35,7%" */
export function fmtPct(share: number, digits = 1): string {
  return `${fmtDec(share * 100, digits)}%`;
}

/** 1.25e12 -> "1,25 trln so'm", 4.12e8 -> "412 mln so'm" */
const U = () =>
  getLang() === "ru"
    ? { som: "сум", trln: "трлн", mlrd: "млрд", mln: "млн", ming: "тыс.", soat: "ч", kun: "дн.", daqiqa: "мин" }
    : { som: "so‘m", trln: "trln", mlrd: "mlrd", mln: "mln", ming: "ming", soat: "soat", kun: "kun", daqiqa: "daqiqa" };

export function fmtSom(n: number, opts: { unit?: boolean } = {}): string {
  const u = U();
  const unit = opts.unit === false ? "" : `${NBSP}${u.som}`;
  const a = Math.abs(n);
  if (a >= 1e12) return `${fmtDec(n / 1e12, 2)}${NBSP}${u.trln}${unit}`;
  if (a >= 1e9) return `${fmtDec(n / 1e9, a >= 1e11 ? 0 : 1)}${NBSP}${u.mlrd}${unit}`;
  if (a >= 1e6) return `${fmtDec(n / 1e6, a >= 1e8 ? 0 : 1)}${NBSP}${u.mln}${unit}`;
  if (a >= 1e4) return `${fmtDec(n / 1e3, 0)}${NBSP}${u.ming}${unit}`;
  return `${fmtInt(n)}${unit}`;
}

const MONTHS_UZ = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];
const MONTHS_RU = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
const MONTHS_LONG_RU = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS_LONG = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

/** "2026-03" or "2026-03-01" -> "Mar" */
export function monthShort(iso: string): string {
  const m = Number(iso.slice(5, 7));
  return (getLang() === "ru" ? MONTHS_RU : MONTHS_UZ)[(m - 1 + 12) % 12] ?? iso;
}

export function monthLong(iso: string): string {
  const m = Number(iso.slice(5, 7));
  return `${MONTHS_LONG[(m - 1 + 12) % 12] ?? ""} ${iso.slice(0, 4)}`.trim();
}

/** "2026-12-01" -> "1-dekabr 2026" */
export function fmtDate(iso: string): string {
  const d = Number(iso.slice(8, 10));
  const m = Number(iso.slice(5, 7));
  if (!d || !m) return iso;
  if (getLang() === "ru") return `${d} ${MONTHS_LONG_RU[m - 1]} ${iso.slice(0, 4)}`;
  return `${d}-${MONTHS_LONG[m - 1]} ${iso.slice(0, 4)}`;
}

export function fmtHours(h: number): string {
  const u = U();
  if (h < 1) return getLang() === "ru" ? "меньше 1 ч" : "1 soatdan kam";
  if (h >= 72) return `${fmtInt(h / 24)} ${u.kun}`;
  return `${fmtInt(h)} ${u.soat}`;
}

/** Collapse whitespace in free-text fields coming from the procurement portal. */
export const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** ISO -> "01.12.2026" */
export function fmtDateDots(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return d && m && y ? `${d}.${m}.${y}` : iso;
}

/** ISO -> "11:36" */
export function fmtTime(iso: string | null | undefined): string {
  if (!iso || iso.length < 16) return "—";
  return iso.slice(11, 16);
}

/** minutes -> "4 daqiqa" | "2 soat 21 daqiqa" | "3 kun" */
export function fmtGap(min: number): string {
  const u = U();
  const m = Math.round(min);
  if (m < 60) return `${m} ${u.daqiqa}`;
  if (m < 48 * 60) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} ${u.soat} ${r} ${u.daqiqa}` : `${h} ${u.soat}`;
  }
  return `${Math.round(m / 1440)} ${u.kun}`;
}

/** Parse API timestamps ("2026-12-01T15:51:00" or "2026-12-01 15:51:00") as wall-clock minutes. */
export function toMinutes(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso.replace(" ", "T") + (iso.length <= 19 ? "Z" : ""));
  return Number.isFinite(t) ? t / 60000 : null;
}

/**
 * Uzbek decimal comma inside free text coming from the API ("0.3%" → "0,3%", "CV 0.03" → "CV 0,03").
 * Dates like "01.12.2026" are left untouched (a dot followed or preceded by another dot-number).
 */
/** true when the text is mostly Cyrillic (original procurement title) */
export const isCyrillic = (s: string | null | undefined) => /[Ѐ-ӿ]/.test(s ?? "") && (s ?? "").replace(/[^Ѐ-ӿ]/g, "").length > (s ?? "").replace(/[^A-Za-z]/g, "").length;

export function uz(text: string | null | undefined): string {
  if (!text) return "";
  return maskText(text).replace(/(?<![\d.])(\d+)\.(\d+)(?![.\d])/g, "$1,$2");
}
