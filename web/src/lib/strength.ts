/**
 * How well each signal is proven on real Uzbek cases (copy + numbers from data/metrics.json).
 * - kuchli: "kuchli signal" — checked on the journalist set (~115 lots investigated by @revizor_uzb) against matched control lots.
 * - tekshirilmoqda: works on today's data (fills the queue) but has no real labels yet.
 * - zaif: on the journalist set it barely separates cases from ordinary lots.
 */
/** Wording is legal-safe: a strong signal is never "proof" of a violation. */
export type Strength = "kuchli" | "tekshirilmoqda" | "zaif";

const MAP: Record<string, Strength> = {
  registry_link: "kuchli",
  within_package_cover: "tekshirilmoqda",
  vat_anomaly: "tekshirilmoqda",
  near_simultaneous: "tekshirilmoqda",
  // price screens: AUC ~0,54 on the journalist set
  decorative_bid: "zaif",
  price_clustering: "zaif",
  low_comp_no_drop: "zaif",
  info_leak: "zaif",
  name_similarity: "zaif",
};

export const strengthOf = (code: string): Strength => MAP[code] ?? "tekshirilmoqda";

export const STRENGTH_META: Record<Strength, { label: string; hint: string; bg: string; ink: string; dot: string }> = {
  kuchli: {
    label: "kuchli signal",
    hint: "Signal kuchi jurnalist holatlarida tekshirilgan (21% vs 1%). Bu qonunbuzarlik isboti emas.",
    bg: "#e2f7ee",
    ink: "#0f7a4f",
    dot: "#1fae74",
  },
  tekshirilmoqda: {
    label: "tekshirilmoqda",
    hint: "Bugungi ma’lumotda ishlaydi, lekin haqiqiy holatlarda hali tasdiqlanmagan",
    bg: "#fff4d6",
    ink: "#8a5a00",
    dot: "#f2b42e",
  },
  zaif: {
    label: "zaif",
    hint: "Haqiqiy holatlarda deyarli ajratmaydi (AUC ~0,54). Yordamchi belgi",
    bg: "#eef1f7",
    ink: "#4b5878",
    dot: "#9aa6c0",
  },
};
