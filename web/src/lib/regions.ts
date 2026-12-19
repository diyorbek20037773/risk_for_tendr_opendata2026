import { getLang } from "./i18n";
export interface RegionMeta {
  code: string;
  short: string;
  full: string;
}

const REGIONS_UZ: RegionMeta[] = [
  { code: "UZ-AN", short: "Andijon", full: "Andijon viloyati" },
  { code: "UZ-BU", short: "Buxoro", full: "Buxoro viloyati" },
  { code: "UZ-FA", short: "Farg‘ona", full: "Farg‘ona viloyati" },
  { code: "UZ-JI", short: "Jizzax", full: "Jizzax viloyati" },
  { code: "UZ-NG", short: "Namangan", full: "Namangan viloyati" },
  { code: "UZ-NW", short: "Navoiy", full: "Navoiy viloyati" },
  { code: "UZ-QA", short: "Qashqadaryo", full: "Qashqadaryo viloyati" },
  { code: "UZ-QR", short: "Qoraqalpog‘iston", full: "Qoraqalpog‘iston Respublikasi" },
  { code: "UZ-SA", short: "Samarqand", full: "Samarqand viloyati" },
  { code: "UZ-SI", short: "Sirdaryo", full: "Sirdaryo viloyati" },
  { code: "UZ-SU", short: "Surxondaryo", full: "Surxondaryo viloyati" },
  { code: "UZ-TK", short: "Toshkent shahri", full: "Toshkent shahri" },
  { code: "UZ-TO", short: "Toshkent viloyati", full: "Toshkent viloyati" },
  { code: "UZ-XO", short: "Xorazm", full: "Xorazm viloyati" },
];

const RU_NAMES: Record<string, [string, string]> = {"UZ-AN": ["Андижан", "Андижанская обл."], "UZ-BU": ["Бухара", "Бухарская обл."], "UZ-FA": ["Фергана", "Ферганская обл."], "UZ-JI": ["Джизак", "Джизакская обл."], "UZ-NG": ["Наманган", "Наманганская обл."], "UZ-NW": ["Навои", "Навоийская обл."], "UZ-QA": ["Кашкадарья", "Кашкадарьинская обл."], "UZ-QR": ["Каракалпакстан", "Республика Каракалпакстан"], "UZ-SA": ["Самарканд", "Самаркандская обл."], "UZ-SI": ["Сырдарья", "Сырдарьинская обл."], "UZ-SU": ["Сурхандарья", "Сурхандарьинская обл."], "UZ-TK": ["г. Ташкент", "г. Ташкент"], "UZ-TO": ["Ташкентская обл.", "Ташкентская обл."], "UZ-XO": ["Хорезм", "Хорезмская обл."]};

/** Region names follow the UI language (API region names stay Uzbek). */
export const REGIONS: RegionMeta[] = REGIONS_UZ.map((r) => ({
  code: r.code,
  get short() {
    return getLang() === "ru" ? RU_NAMES[r.code]?.[0] ?? r.short : r.short;
  },
  get full() {
    return getLang() === "ru" ? RU_NAMES[r.code]?.[1] ?? r.full : r.full;
  },
}));
const BY_CODE = new Map(REGIONS.map((r) => [r.code, r]));
export const regionMeta = (code: string | null | undefined) => (code ? BY_CODE.get(code) : undefined);
export const regionShort = (code: string | null | undefined, fallback?: string | null) =>
  regionMeta(code)?.short ?? fallback ?? (getLang() === "ru" ? "Регион не определён" : "Viloyat aniqlanmagan");
