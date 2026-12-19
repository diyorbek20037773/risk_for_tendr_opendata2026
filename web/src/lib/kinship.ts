// Familiya va otasining ismi (sharif) bo'yicha ehtimoliy qarindoshlik belgilari — brauzerda ishlaydi, ismlar
// serverga yuborilmaydi va saqlanmaydi. Qoidalar pipeline/kinship.py bilan bir xil: birini o'zgartirsangiz, ikkinchisini ham.
// Bu ayblov emas va qarindoshlikni tasdiqlamaydi — faqat "tekshiring" degan tavsiya.

const CYR: Record<string, string> = {
  А: "A", Б: "B", В: "V", Г: "G", Д: "D", Е: "E", Ё: "YO", Ж: "J", З: "Z", И: "I", Й: "Y", К: "K", Л: "L", М: "M",
  Н: "N", О: "O", П: "P", Р: "R", С: "S", Т: "T", У: "U", Ф: "F", Х: "X", Ц: "TS", Ч: "CH", Ш: "SH", Щ: "SH", Ъ: "",
  Ы: "I", Ь: "", Э: "E", Ю: "YU", Я: "YA", Ў: "O'", Қ: "Q", Ғ: "G'", Ҳ: "H",
};
const PATRO_WORD = new Set(["O'G'LI", "OGLI", "O'GLI", "OG'LI", "UGLI", "UG'LI", "QIZI", "KIZI"]);
const FEMALE_WORD = new Set(["QIZI", "KIZI"]);
const PATRO_SUFFIX = /^(.+?)(OVICH|EVICH|YEVICH|ICH|OVNA|EVNA|YEVNA|ICHNA|INICHNA)$/;
const SURNAME_SUFFIX = /^(.{2,}?)(OVA|EVA|YEVA|OV|EV|YEV|ZODA|ZADE)$/;
const FEMALE_SURNAME = /(OVA|EVA|YEVA)$/;
const ORG_WORDS = new Set([
  "MCHJ", "XK", "OK", "FX", "DM", "AJ", "QK", "YTT", "YATT", "LLC", "OOO", "SP", "MAS'ULIYATI", "CHEKLANGAN",
  "JAMIYATI", "JAMIYAT", "XUSUSIY", "KORXONA", "KORXONASI", "FERMER", "XO'JALIGI", "GROUP", "SERVIS", "SERVICE",
  "BIZNES", "TRADE", "SAVDO", "BUILD", "STROY", "PLYUS", "PLUS", "INVEST", "LIDER", "GARDEN", "NOMIDAGI", "DAVLAT",
  "UNIVERSITETI", "TEXNIKA", "YAKKA", "TARTIBDAGI", "TADBIRKOR",
]);
const NOT_SURNAME = new Set(["DENOV", "SINOV", "O'LCHOV", "OLCHOV", "TAYYORLOV", "BAHOLOV", "QURILISHOV", "TOSHKENTOV"]);
const COMMON = [
  "KARIMOV", "RAHIMOV", "XASANOV", "HASANOV", "USMONOV", "ALIYEV", "TOSHMATOV", "YUSUPOV", "ISMOILOV", "SAIDOV",
  "RASULOV", "ERGASHEV", "QODIROV", "NAZAROV", "ABDULLAYEV", "MIRZAYEV", "SOBIROV", "XOLMATOV", "NURMATOV", "JURAYEV",
  "ROZIYEV", "AHMEDOV", "AXMEDOV", "SULTONOV", "UMAROV", "YULDASHEV", "SHARIPOV",
];

export function latin(s: string): string {
  const up = [...String(s).toUpperCase()].map((ch) => CYR[ch] ?? ch).join("");
  return up.replace(/[‘’ʻʼ`´]/g, "'").replace(/[^A-Z' -]/g, " ");
}

/** Yozilish farqlariga chidamli kalit: O'/G' -> O/G, KH/H -> X, Q -> K, YE -> E, IY -> I, takror harf bitta. */
export function key(tok: string): string {
  return tok
    .replace(/'/g, "")
    .replace(/KH/g, "X")
    .replace(/H/g, "X")
    .replace(/Q/g, "K")
    .replace(/YE/g, "E")
    .replace(/IY/g, "I")
    .replace(/(.)\1+/g, "$1");
}

function loose(tok: string): string {
  const k = key(tok);
  return k[0] + k.slice(1).replace(/[AEIOUY]/g, "");
}

const COMMON_KEYS = new Set(COMMON.map(key));

export interface Person {
  raw: string;
  surname: string | null;
  given: string | null;
  father: string | null;
  female: boolean;
}

export function parse(name: string): Person {
  const p: Person = { raw: name.trim(), surname: null, given: null, father: null, female: false };
  let toks = latin(name)
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ""))
    .filter((t) => t.length > 1 && !ORG_WORDS.has(t));
  const i = toks.findIndex((t) => PATRO_WORD.has(t));
  if (i >= 0) {
    p.female = FEMALE_WORD.has(toks[i]);
    if (i >= 1) p.father = toks[i - 1];
    toks = toks.slice(0, Math.max(i - 1, 0));
  } else {
    for (let j = 1; j < toks.length; j++) {
      const m = PATRO_SUFFIX.exec(toks[j]);
      if (m) {
        p.father = m[1];
        p.female = toks[j].endsWith("NA");
        toks = toks.slice(0, j);
        break;
      }
    }
  }
  let sj = toks.findIndex((t) => SURNAME_SUFFIX.test(t) && !NOT_SURNAME.has(t));
  if (sj < 0 && p.father && toks.length) sj = 0;
  if (sj >= 0) {
    const s = toks[sj];
    if (FEMALE_SURNAME.test(s)) {
      p.female = true;
      p.surname = s.slice(0, -1);
    } else p.surname = s;
    const rest = toks.filter((_, j) => j !== sj);
    p.given = rest[0] ?? null;
  }
  return p;
}

type Same = "exact" | "variant" | null;
function same(a: string | null, b: string | null): Same {
  if (!a || !b) return null;
  if (key(a) === key(b)) return "exact";
  if (a.length >= 5 && b.length >= 5 && loose(a) === loose(b)) return "variant";
  return null;
}
const fatherOf = (child: Person, parent: Person) => !!(child.father && parent.given && key(child.father) === key(parent.given));

export type KinLevel = "high" | "medium" | "low";
export interface KinMatch {
  level: KinLevel;
  relation: string;
  reasons: string[];
}

export function compare(a: Person, b: Person): KinMatch | null {
  if (!(a.surname || a.father) || !(b.surname || b.father)) return null;
  if (key(latin(a.raw).trim()) === key(latin(b.raw).trim())) return null; // bir xil yozuv — ehtimol bitta shaxs
  const sur = same(a.surname, b.surname);
  const fat = same(a.father, b.father);
  const reasons: string[] = [];
  if (sur) reasons.push(sur === "exact" ? "familiyasi bir xil" : "familiyasi deyarli bir xil (yozilishi farqli bo'lishi mumkin)");
  if (sur && (fatherOf(a, b) || fatherOf(b, a))) {
    reasons.push("birining otasining ismi ikkinchisining ismiga mos");
    return { level: "high", relation: "ota-bola (yoki ota-qiz) bo'lishi mumkin", reasons };
  }
  if (sur && fat) {
    reasons.push("otasining ismi bir xil");
    const relation =
      a.female && b.female ? "opa-singil bo'lishi mumkin" : !a.female && !b.female ? "aka-uka bo'lishi mumkin" : "aka-singil yoki opa-uka bo'lishi mumkin";
    return { level: sur === "exact" && fat === "exact" ? "high" : "medium", relation, reasons };
  }
  if (sur) {
    const common = COMMON_KEYS.has(key(a.surname!));
    if (common) reasons.push("bu familiya juda keng tarqalgan — ishonch past");
    return { level: common || sur === "variant" ? "low" : "medium", relation: "qarindosh bo'lishi mumkin", reasons };
  }
  if (fat === "exact" && (a.female || b.female) && a.father && a.father.length >= 4) {
    return {
      level: "low",
      relation: "aka-singil / opa-singil bo'lishi mumkin (turmushdan keyin familiya o'zgargan bo'lishi mumkin)",
      reasons: ["otasining ismi bir xil", "familiyasi har xil, kamida biri ayol"],
    };
  }
  return null;
}

export interface KinPair extends KinMatch {
  a: string;
  b: string;
  scope: "cross" | "within";
}

const LEVEL_ORDER: Record<KinLevel, number> = { high: 0, medium: 1, low: 2 };

/** A (komissiya / mas'ul shaxslar) x B (ishtirokchilar rahbar/ta'sischilari) va B ichida (ishtirokchilar o'rtasida). */
export function checkLists(listA: string[], listB: string[]): KinPair[] {
  const A = listA.map((s) => s.trim()).filter(Boolean).map(parse);
  const B = listB.map((s) => s.trim()).filter(Boolean).map(parse);
  const out: KinPair[] = [];
  for (const a of A)
    for (const b of B) {
      const m = compare(a, b);
      if (m) out.push({ ...m, a: a.raw, b: b.raw, scope: "cross" });
    }
  for (let i = 0; i < B.length; i++)
    for (let j = i + 1; j < B.length; j++) {
      const m = compare(B[i], B[j]);
      if (m) out.push({ ...m, a: B[i].raw, b: B[j].raw, scope: "within" });
    }
  return out.sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level] || (x.scope === "cross" ? -1 : 1));
}

/** Bir ro'yxatda F.I.Sh. tanilmagan qatorlar (familiya ham, otasining ismi ham topilmadi). */
export function unparsed(list: string[]): string[] {
  return list.map((s) => s.trim()).filter(Boolean).filter((s) => {
    const p = parse(s);
    return !p.surname && !p.father;
  });
}

export const KIN_CHECK =
  "FHDYo (ZAGS) yozuvlari yoki rasmiy so'rov orqali qarindoshlikni tekshiring; tasdiqlansa, a'zo manfaatlar to'qnashuvi haqida xabar berishi va qarorda qatnashmasligi kerak.";
export const KIN_LEGAL = "O'RQ-931, 3-modda (yaqin qarindoshlar); O'RQ-684, 20-modda; VM 653-son qaror, 1-ilova (11, 18-bandlar)";
