import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAsync, useElementWidth, useReducedMotion } from "../lib/useAsync";
import { tr } from "../lib/i18n";
import { cx, ErrorState, GlassCard } from "./ui";
import { IconShield, IconX } from "./Icons";

/*
 * "Ma'lumot oqimi" on Bosh sahifa. Every tile is either
 *   Ishlayapti — data flows today and feeds a working signal (the result is printed on the tile), or
 *   Ulanmagan  — not connected yet; tapping opens a plain card: Nima olamiz / Bu nima beradi / Kimdan.
 * Source list: public/integrations/catalog.json (Integratsiya katalogi, NeoTech/Risk) + two open sources we use today
 * (orginfo.uz, Telegram). Plain-language copy lives in PLAIN below; numbers come from data/metrics.json.
 */

/* ---------------- data ---------------- */
type CatStatus = "real" | "sintetik" | "real+sintetik" | "rejada";
interface CatSource {
  id: string;
  agency: string;
  status: CatStatus;
  fields: string[];
  need?: string;
  need_reason?: string;
  legal?: string;
  icon_hint?: string;
}
interface Catalog {
  sources: CatSource[];
  pitch_line?: string;
}

let cache: Promise<Catalog> | null = null;
function loadCatalog(): Promise<Catalog> {
  if (!cache)
    cache = fetch("/integrations/catalog.json")
      .then((r) => {
        if (!r.ok) throw new Error(`catalog.json: ${r.status}`);
        return r.json() as Promise<Catalog>;
      })
      .catch((e) => {
        cache = null;
        throw e;
      });
  return cache;
}

type Status = "ishlayapti" | "ulanmagan";
interface Plain {
  /** tile name (short, no invented abbreviations) */
  name: string;
  /** full agency name for "Kimdan" */
  from: string;
  /** concrete fields, plain words */
  get: string;
  /** working: "Signal: result" printed on the tile */
  result?: string;
  /** working: the result in one or two sentences */
  resultLong?: string;
  /** not connected: which signal or decision it enables, one sentence */
  gives?: string;
  /** not connected: 3-4 word teaser on the tile */
  teaser?: string;
  /** extra plain note (e.g. what is still missing) */
  note?: string;
  icon?: string;
}

/** Sources whose data flows into the app today. */
const WORKING = new Set(["orginfo", "telegram", "uzex", "icppa"]);

const PLAIN: Record<string, Plain> = {
  orginfo: {
    name: "Ochiq reyestr (orginfo.uz)",
    from: "orginfo.uz — yuridik shaxslar reyestridagi ochiq sahifalar",
    get: "G‘olib va zahira firmaning ta’sischisi, direktori, manzili, telefoni va emaili.",
    result: "Reestr bog‘liqligi: 21% vs 1%",
    resultLong:
      "Jurnalistlar tekshirgan lotlarning 21% ida g‘olib va zahira firma reestrda bog‘liq chiqdi (bir manzil, ta’sischi, direktor, telefon yoki email), oddiy lotlarda — 1%. Bu ~20 baravar farq: eng kuchli signalimiz (qonunbuzarlik isboti emas).",
    note: "Hozircha 208 ta lotda tekshirilgan (jurnalist holatlari va ularga o‘xshash oddiy lotlar).",
    icon: "building",
  },
  telegram: {
    name: "Telegram: @revizor_uzb",
    from: "Telegram kanali @revizor_uzb — mustaqil jurnalist tekshiruvlari",
    get: "Lot raqami, buyurtmachi, ishtirokchi firmalar, sxema tavsifi va post havolasi.",
    result: "Jurnalist holatlari: 115 lot, tekshiruv uchun",
    resultLong:
      "Jurnalistlar topgan 115 ta lot — tizimni haqiqiy holatlarda tekshiradigan yagona to‘plamimiz. Reestr bog‘liqligi usuli aynan shu kanal jurnalistlari holatlarni qanday topishini o‘rganib olingan.",
    note: "Bu yorliqlar taxminiy: jurnalist tekshiruvi sud qarori emas.",
  },
  uzex: {
    name: "UZEX savdo operatori",
    from: "O‘zbekiston Respublika tovar-xom ashyo birjasi (UZEX) — elektron savdo operatori",
    get: "Bayonnomalardan: har bir taklifning narxi, QQS summasi, topshirilgan vaqti, g‘olib va zahira firma.",
    result: "Paket qopqog‘i, QQS, vaqt: navbatda 10 holat",
    resultLong:
      "Paket ichidagi qopqoq takliflar, QQS anomaliyasi va bir vaqtda topshirish — bugungi navbatdagi 10 holatni shular to‘ldiradi. Ular ishlaydi, lekin haqiqiy holatlarda hali tasdiqlanmagan.",
    note: "Hali ulanmagan qismi: taklif yuborilgan IP manzil, elektron imzo egasi va qurilma izi. Ulansa, bir kompyuterdan yuborilgan takliflar ko‘rinadi.",
  },
  icppa: {
    name: "Davlat xaridlari portali",
    from: "Sanoat kooperatsiyasi va davlat xaridlari agentligi — Davlat xaridlari portali (xarid.icppa.uz)",
    get: "Lot va reja-jadval, tovar kodi, viloyat va tuman, texnik topshiriq, malaka talablari.",
    result: "Xarita va bozor: 86 851 lot",
    resultLong:
      "Har bir lot qaysi viloyat va qaysi bozorga tegishli ekanini beradi. Xaritadagi past raqobat ulushi va “Egallangan buyurtmachi” belgisi shundan hisoblanadi.",
  },
  registry: {
    name: "Adliya vazirligi reyestri",
    from: "O‘zbekiston Respublikasi Adliya vazirligi — yuridik shaxslarning yagona davlat reyestri (my.gov.uz)",
    get: "Har bir firmaning ta’sischilari va ulushlari, rahbari, ro‘yxatdan o‘tgan sanasi, manzili va bular qachon o‘zgargani.",
    gives: "Eng kuchli usul — g‘olib va zahira bog‘liqligi — hozir 208 lotda qo‘lda tekshirilgan; ulansa har bir lotda avtomatik tekshiriladi.",
    teaser: "Reestr tekshiruvi hamma lotda",
  },
  tax: {
    name: "Soliq qo‘mitasi",
    from: "Soliq qo‘mitasi — elektron hisob-faktura (e-faktura) tizimi va soliq to‘lovchilar reyestri",
    get: "Elektron hisob-fakturalar (kim kimga, qancha summaga sotgan), firmaning xodimlari soni va aylanmasi, kontakt telefoni.",
    gives: "G‘olib keyin yutqazgan raqibiga pul o‘tkazsa (subpudrat) yoki firma xodimsiz “qog‘oz firma” bo‘lsa — ko‘rinadi.",
    teaser: "G‘olib → raqibga pul",
  },
  committee: {
    name: "Raqobat qo‘mitasi ishlari",
    from: "Raqobatni rivojlantirish va iste’molchilar huquqlarini himoya qilish qo‘mitasi — ko‘rilgan ishlar va qarorlar bazasi",
    get: "Qo‘mita ko‘rgan ishlar: qaysi lot va firmalar, qaror (tasdiqlangan yoki rad etilgan), jarima, sxema turi.",
    gives: "Tizim qanchalik to‘g‘ri topayotganini haqiqiy qarorlarda o‘lchaymiz va usullarni shu bo‘yicha sozlaymiz. Eng muhim manba.",
    teaser: "Aniqlikni o‘lchash",
  },
  portal_rejections: {
    name: "Rad etilgan takliflar jurnali",
    from: "Sanoat kooperatsiyasi va davlat xaridlari agentligi — Davlat xaridlari portali",
    get: "Portal affillanganlik sababli rad etgan takliflar: lot, firma, sabab (umumiy ulush, rahbar yoki qarindoshlik), sana.",
    gives: "Portalning o‘zi tasdiqlagan bog‘liqlik holatlari — usullarimizni tekshirish uchun bepul va sifatli namuna.",
    teaser: "Tasdiqlangan holatlar",
  },
  labor: {
    name: "Mehnat tizimi",
    from: "Bandlik va kambag‘allikni qisqartirish vazirligi — Yagona milliy mehnat tizimi",
    get: "Kim qaysi firmada ishlaydi: xodim, ish beruvchi, lavozim, ishga kirgan va chiqqan sana.",
    gives: "Raqobatchi firmalarda bitta buxgalter ishlasa yoki komissiya a’zosi ishtirokchi firmada ishlagan bo‘lsa — ko‘rinadi.",
  },
  customs: {
    name: "Bojxona deklaratsiyalari",
    from: "Bojxona qo‘mitasi — yuk bojxona deklaratsiyalari",
    get: "Import deklaratsiyalari: importchi, bojxona brokeri, xorijiy yetkazib beruvchi, tovar kodi, bojxona qiymati.",
    gives: "Taklif narxi import narxidan bir necha baravar yuqori bo‘lsa yoki raqiblar bitta broker orqali ishlasa — ko‘rinadi.",
  },
  banks: {
    name: "Banklar",
    from: "O‘zbekiston Respublikasi Markaziy banki va tijorat banklari",
    get: "Bank kafolati qaysi bank va filialda, qachon berilgani; shartnomadan keyingi to‘lovlar.",
    gives: "Raqiblar kafolatni bir filialdan bir vaqtda olsa yoki g‘olib yutqazganga pul o‘tkazsa — ko‘rinadi. Bank siri: alohida qonuniy asos kerak.",
  },
};

/** Already checked by the procurement portal itself: footnote only, no tile. */
const COVERED_NAME: Record<string, string> = {
  fhdy: "fuqarolik holati yozuvlari (qarindoshlik)",
  depository: "Markaziy depozitariy (aksiyadorlar)",
  beneficiary: "benefitsiar mulkdorlar ro‘yxati",
  mib: "Majburiy ijro byurosi (qarzdorlar)",
};

/**
 * Tiles not drawn: "complaints" duplicates the portal (it already carries complaints) and the Qo'mita case base;
 * covered sources (above) are checked by the portal itself.
 */
const DROPPED = new Set(["complaints"]);

interface Source {
  id: string;
  status: Status;
  plain: Plain;
  legal?: string;
  icon_hint?: string;
}

const ORGINFO: Source = { id: "orginfo", status: "ishlayapti", plain: PLAIN.orginfo, icon_hint: "building", legal: "ochiq manba" };
const TELEGRAM: Source = { id: "telegram", status: "ishlayapti", plain: PLAIN.telegram, legal: "ochiq manba — jurnalist tekshiruvlari" };

function toSource(s: CatSource): Source {
  const p = PLAIN[s.id] ?? { name: s.agency.split("—")[0].trim(), from: s.agency, get: s.fields.join(", "), gives: s.need_reason };
  return { id: s.id, status: WORKING.has(s.id) ? "ishlayapti" : "ulanmagan", plain: p, legal: s.legal, icon_hint: s.icon_hint };
}

/* ---------------- logos ---------------- */
/** Logo files; FHDY reuses Adliya. No logo → icon tile. */
const LOGO_FILES: Record<string, string[]> = {
  uzex: ["uzex"],
  icppa: ["icppa"],
  registry: ["mygov", "adliya"],
  labor: ["mehnat"],
  tax: ["soliq"],
  customs: ["bojxona"],
  banks: ["cbu"],
  committee: ["raqobat"],
  portal_rejections: ["mygov"],
};
const LOGO_VER = "v=3";
const logoCache = new Map<string, Promise<string | null>>();
function findLogo(id: string): Promise<string | null> {
  if (!logoCache.has(id)) {
    const cands = (LOGO_FILES[id] ?? []).flatMap((b) => [`/integrations/logos/${b}.svg?${LOGO_VER}`, `/integrations/logos/${b}.png?${LOGO_VER}`]);
    const p = (async () => {
      for (const c of cands) {
        try {
          const r = await fetch(c, { method: "HEAD" });
          if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) return c;
        } catch {
          /* try next */
        }
      }
      return null;
    })();
    logoCache.set(id, p);
  }
  return logoCache.get(id)!;
}

const GREEN = "#1fae74";

const aspectCache = new Map<string, number>();
/** Resolves the logo file and its natural aspect ratio (cached). */
function useLogo(id: string): { src: string | null | undefined; aspect: number } {
  const [st, setSt] = useState<{ src: string | null | undefined; aspect: number }>({ src: undefined, aspect: 1 });
  useEffect(() => {
    let alive = true;
    findLogo(id).then((src) => {
      if (!alive) return;
      if (!src) return setSt({ src: null, aspect: 1 });
      const known = aspectCache.get(src);
      if (known) return setSt({ src, aspect: known });
      const img = new Image();
      img.onload = () => {
        const asp = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1;
        aspectCache.set(src, asp);
        if (alive) setSt({ src, aspect: asp });
      };
      img.onerror = () => alive && setSt({ src: null, aspect: 1 });
      img.src = src;
    });
    return () => {
      alive = false;
    };
  }, [id]);
  return st;
}

/** White glass tile; logo at ~60% of the tile (wide marks keep the same height so they read the same size). */
function Logo({ s, size = 44 }: { s: Source; size?: number }) {
  const { src, aspect } = useLogo(s.id);
  if (s.id === "telegram") return <TelegramLogo size={size} />;
  if (src === undefined) return <span className="shrink-0 rounded-xl bg-white/70" style={{ width: size, height: size }} aria-hidden />;
  if (!src) return <Monogram s={s} size={size} />;
  const inner = Math.round(size * 0.62);
  const w = aspect > 1.25 ? Math.min(Math.round(size * 1.35), Math.round(inner * aspect) + size - inner) : size;
  return (
    <span className={cx("grid shrink-0 place-items-center rounded-xl border border-white bg-white shadow-[0_6px_14px_-8px_rgba(31,90,224,0.45),inset_0_1px_0_#fff]", s.status === "ulanmagan" && "opacity-80 grayscale-[35%]")} style={{ width: w, height: size }}>
      <img src={src} alt="" className="object-contain" style={{ height: inner, maxWidth: w - (size - inner) }} draggable={false} />
    </span>
  );
}

const ICONS: Record<string, ReactNode> = {
  building: <path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V21M15 10h3.5A1.5 1.5 0 0 1 20 11.5V21M2.5 21h19M8 8h3M8 12h3M8 16h3" />,
  scale: <path d="M12 3v18M5 21h14M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z" />,
  doc: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4" />,
  ban: <path d="M12 3a9 9 0 1 0 .01 0M5.6 5.6l12.8 12.8" />,
  bank: <path d="M3 9 12 4l9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />,
};

function Monogram({ s, size = 36 }: { s: Source; size?: number }) {
  const icon = s.icon_hint ? ICONS[s.icon_hint] : undefined;
  const on = s.status === "ishlayapti";
  return (
    <span
      className="grid shrink-0 place-items-center rounded-xl border border-white text-ink shadow-[0_6px_14px_-8px_rgba(31,90,224,0.45)]"
      style={{ background: on ? "linear-gradient(150deg,#fff,#e2f5ec)" : "linear-gradient(150deg,#fff,#eef1f7)", width: size, height: size }}
      aria-hidden
    >
      {icon ? (
        <svg width={size * 0.52} height={size * 0.52} viewBox="0 0 24 24" fill="none" stroke={on ? "#16946a" : "#75819f"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {icon}
        </svg>
      ) : (
        <IconShield size={Math.round(size * 0.5)} />
      )}
    </span>
  );
}

function TelegramLogo({ size }: { size: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-xl border border-white bg-white shadow-[0_6px_14px_-8px_rgba(31,90,224,0.45)]" style={{ width: size, height: size }} aria-hidden>
      <svg width={size * 0.66} height={size * 0.66} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="12" fill="#2AABEE" />
        <path d="M5.4 11.7 17 7.2c.55-.2 1.03.13.85.95l-2 9.4c-.15.67-.55.83-1.1.52l-3.05-2.25-1.47 1.42c-.16.16-.3.3-.62.3l.22-3.1 5.64-5.1c.25-.22-.05-.34-.38-.12l-6.97 4.39-3-.94c-.65-.2-.66-.65.14-.97z" fill="#fff" />
      </svg>
    </span>
  );
}

function StatusChip({ st }: { st: Status }) {
  return st === "ishlayapti" ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#e2f7ee] px-1.5 py-px text-[10.5px] font-bold text-[#0f7a4f]">
      <span className="size-1.5 rounded-full bg-[#1fae74]" aria-hidden />
      {tr("Ishlayapti")}
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#eef1f7] px-1.5 py-px text-[10.5px] font-bold text-[#4b5878]">
      <span className="size-1.5 rounded-full border border-[#9aa6c0]" aria-hidden />
      {tr("Ulanmagan")}
    </span>
  );
}

/* ---------------- section ---------------- */
type Item = { kind: "source"; s: Source } | { kind: "later"; list: Source[] };
const itemKey = (it: Item) => (it.kind === "source" ? it.s.id : "later");

function buildItems(cat: Catalog) {
  const tiles = cat.sources.filter((s) => !COVERED_NAME[s.id] && !DROPPED.has(s.id));
  const later = tiles.filter((s) => s.need === "keyinroq").map(toSource);
  const main = tiles.filter((s) => s.need !== "keyinroq").map(toSource);
  const work = main.filter((s) => s.status === "ishlayapti");
  const off = main.filter((s) => s.status !== "ishlayapti");
  // strongest source first (top of the ring), then the other working ones, then not connected
  const items: Item[] = [{ kind: "source", s: ORGINFO }, ...work.map((s) => ({ kind: "source" as const, s })), { kind: "source", s: TELEGRAM }, ...off.map((s) => ({ kind: "source" as const, s }))];
  if (later.length) items.push({ kind: "later", list: later });
  const covered = cat.sources.filter((s) => COVERED_NAME[s.id]).map((s) => COVERED_NAME[s.id]);
  const nWork = work.length + 2; // + orginfo + telegram
  const nOff = off.length + later.length;
  return { items, later, covered, nWork, nOff };
}

export function DataFlowSection() {
  const { data: cat, error, reload } = useAsync(() => loadCatalog(), []);
  const [open, setOpen] = useState<Source | null>(null);
  const [laterOpen, setLaterOpen] = useState(false);
  const built = useMemo(() => (cat ? buildItems(cat) : null), [cat]);

  return (
    <section id="malumot-oqimi" aria-labelledby="oqim-title" className="order-4 scroll-mt-6 lg:order-4">
      <GlassCard className="overflow-hidden p-4 sm:p-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 id="oqim-title" className="font-display text-[22px] font-extrabold tracking-[-0.01em] text-ink sm:text-[24px]">
              {tr("Ma’lumot oqimi")}
            </h2>
            <p className="text-[14px] text-ink-2">{tr("Qaysi manbalar bugun ishlayapti va qaysilari hali ulanmagan. Ulanmagan manbani bosing — nima berishini ko‘rasiz.")}</p>
            {cat?.pitch_line && (
              <p className="mt-1 max-w-[760px] text-[13.5px] font-semibold text-[#1d47b8]" lang="uz">
                {tr("Portal tekshirayotganini takrorlamaymiz — yashirin bog‘lanishlarni qo‘shamiz")}
              </p>
            )}
          </div>
          {built && (
            <div className="flex flex-wrap gap-1.5 text-[13px] font-semibold lg:justify-end">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e2f7ee] px-2.5 py-1 text-[#0f7a4f]">
                <span className="size-2 rounded-full bg-[#1fae74]" aria-hidden /> {tr("Ishlayapti")}: {built.nWork}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef1f7] px-2.5 py-1 text-[#4b5878]">
                <span className="size-2 rounded-full border border-[#9aa6c0]" aria-hidden /> {tr("Ulanmagan")}: {built.nOff}
              </span>
            </div>
          )}
        </div>

        {error && !cat ? (
          <ErrorState message={error.message} onRetry={reload} />
        ) : !built ? (
          <div className="skeleton mt-4 h-[420px]" />
        ) : (
          <>
            <Hub items={built.items} onOpen={setOpen} onLater={() => setLaterOpen(true)} />
            {built.covered.length > 0 && (
              <p className="mt-3 text-[12.5px] text-muted" lang="uz">
                {tr("Portalning o‘zi allaqachon tekshiradi, shuning uchun bu yerda yo‘q")}: {built.covered.join(", ")}.
              </p>
            )}
            <p className="mt-1 flex flex-wrap justify-between gap-2 text-[12px] text-muted">
              <span>{tr("Logotiplar tegishli tashkilotlarga tegishli; prototip namoyishi uchun")}</span>
              <span>{tr("Integratsiya katalogi: NeoTech (Risk)")}</span>
            </p>
          </>
        )}
      </GlassCard>
      {laterOpen && built && (
        <LaterDrawer
          list={built.later}
          onClose={() => setLaterOpen(false)}
          onOpen={(s) => {
            setLaterOpen(false);
            setOpen(s);
          }}
        />
      )}
      {open && <SourceCard s={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/* ---------------- plain card ---------------- */
function SourceCard({ s, onClose }: { s: Source; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    closeRef.current?.focus();
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  const p = s.plain;
  const on = s.status === "ishlayapti";
  const Block = ({ k, children, tone }: { k: string; children: ReactNode; tone?: "green" }) => (
    <section className={cx("rounded-2xl border px-4 py-3", tone === "green" ? "border-[#cdeedd] bg-[#effaf4]" : "border-white bg-white/75")}>
      <h4 className={cx("text-[12.5px] font-bold uppercase tracking-wide", tone === "green" ? "text-[#0f7a4f]" : "text-muted")}>{k}</h4>
      <div className="mt-1 text-[14.5px] leading-snug text-ink" lang="uz">
        {children}
      </div>
    </section>
  );
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#13234b]/20 backdrop-blur-[2px]" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-labelledby="src-title" className="glass-strong fade-up flex h-full w-full max-w-[440px] flex-col !rounded-none p-5 sm:!rounded-l-[26px] sm:p-6">
        <div className="flex items-start gap-3">
          <Logo s={s} size={48} />
          <div className="min-w-0 flex-1">
            <h3 id="src-title" className="font-display text-[19px] font-extrabold leading-snug text-ink" lang="uz">
              {tr(p.name)}
            </h3>
            <div className="mt-1">
              <StatusChip st={s.status} />
            </div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-ink-2 hover:text-ink">
            <IconX size={18} />
          </button>
        </div>
        <div className="mt-4 flex flex-col gap-2.5 overflow-y-auto pr-1">
          {on ? (
            <>
              <Block k={tr("Natija")} tone="green">
                <b className="block">{p.result}</b>
                {p.resultLong && <span className="mt-1 block text-[14px] text-ink-2">{p.resultLong}</span>}
              </Block>
              <Block k={tr("Nima olamiz")}>{p.get}</Block>
            </>
          ) : (
            <>
              <Block k={tr("Nima olamiz")}>{p.get}</Block>
              <Block k={tr("Bu nima beradi")}>{p.gives}</Block>
            </>
          )}
          <Block k={tr("Kimdan")}>{p.from}</Block>
          {p.note && <p className="rounded-2xl bg-[#fff8e6] px-4 py-3 text-[13.5px] leading-snug text-[#7a5200]" lang="uz">{p.note}</p>}
          {!on && <p className="px-1 text-[13px] text-muted">{tr("Hozir bu ma’lumot tizimga kelmaydi. Ulanish uchun idora bilan kelishuv kerak.")}</p>}
        </div>
      </aside>
    </div>
  );
}

/* ---------------- hub & spokes (one rAF loop; dots flow only from working sources) ---------------- */
function TileBody({ it, stacked }: { it: Item; stacked?: boolean }) {
  if (it.kind === "later") {
    return (
      <>
        <LaterThumb list={it.list} size={stacked ? 38 : 42} />
        <span className={cx("min-w-0", stacked ? "text-center" : "flex-1")}>
          <span className="block text-[12.5px] font-bold leading-tight text-ink">{tr("Keyinchalik ({n})", { n: it.list.length })}</span>
          <span className={cx("mt-1 flex", stacked && "justify-center")}>
            <StatusChip st="ulanmagan" />
          </span>
          <span className="mt-0.5 block text-[11.5px] leading-tight text-muted">{it.list.map((s) => tr(s.plain.name)).join(", ")}</span>
        </span>
      </>
    );
  }
  const s = it.s;
  const on = s.status === "ishlayapti";
  const line = on ? s.plain.result : s.plain.teaser;
  return (
    <>
      <Logo s={s} size={stacked ? 38 : 42} />
      <span className={cx("min-w-0", stacked ? "text-center" : "flex-1")}>
        <span className="line-clamp-2 text-[12.5px] font-bold leading-[1.2] text-ink" lang="uz">
          {tr(s.plain.name)}
        </span>
        <span className={cx("mt-1 flex", stacked && "justify-center")}>
          <StatusChip st={s.status} />
        </span>
        {line && (
          <span className={cx("mt-0.5 line-clamp-2 block text-[11.5px] leading-tight", on ? "font-semibold text-[#0f7a4f]" : "text-muted")} lang="uz">
            {line}
          </span>
        )}
      </span>
    </>
  );
}

function LaterThumb({ list, size = 42 }: { list: Source[]; size?: number }) {
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      {list.slice(0, 3).map((s, i) => (
        <span key={s.id} className="absolute" style={{ left: i * (size * 0.22), top: i * (size * 0.12), zIndex: 3 - i }}>
          <Logo s={s} size={Math.round(size * 0.62)} />
        </span>
      ))}
    </span>
  );
}

const hasFlow = (it: Item) => it.kind === "source" && it.s.status === "ishlayapti";
const tileLabel = (it: Item) =>
  it.kind === "source"
    ? `${tr(it.s.plain.name)}: ${it.s.status === "ishlayapti" ? `${tr("Ishlayapti")}. ${it.s.plain.result ?? ""}` : `${tr("Ulanmagan")}. ${tr("Batafsil")}`}`
    : `${tr("Keyinchalik ({n})", { n: it.list.length })}: ${tr("Ulanmagan")}`;

function Hub({ items, onOpen, onLater }: { items: Item[]; onOpen: (s: Source) => void; onLater: () => void }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const reduced = useReducedMotion();
  const compact = width > 0 && width < 760;
  const W = width;
  const tileW = Math.round(Math.min(214, Math.max(168, W * 0.2)));
  const tileH = 88;
  const H = 540;
  const cx0 = W / 2;
  const cy0 = H / 2;
  const coreR = 54;

  const layout = useMemo(() => {
    if (!W || compact) return [];
    const n = items.length;
    const rx = W / 2 - tileW / 2 - 6;
    const ry = H / 2 - tileH / 2 - 6;
    return items.map((it, i) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      const x = cx0 + rx * Math.cos(a);
      const y = cy0 + ry * Math.sin(a);
      const dx = cx0 - x;
      const dy = cy0 - y;
      const len = Math.hypot(dx, dy) || 1;
      const ex = cx0 - (dx / len) * (coreR + 6);
      const ey = cy0 - (dy / len) * (coreR + 6);
      // start at the tile edge facing the core
      const tx = Math.abs(dx) / (tileW / 2) > Math.abs(dy) / (tileH / 2) ? (tileW / 2) * Math.sign(dx) : (dx / Math.abs(dy || 1)) * (tileH / 2);
      const ty = Math.abs(dx) / (tileW / 2) > Math.abs(dy) / (tileH / 2) ? (dy / Math.abs(dx || 1)) * (tileW / 2) : (tileH / 2) * Math.sign(dy);
      const sx = x + tx;
      const sy = y + ty;
      const c = [(sx + ex) / 2 + (-dy / len) * len * 0.1, (sy + ey) / 2 + (dx / len) * len * 0.1];
      const d = `M${sx.toFixed(1)},${sy.toFixed(1)} Q${c[0].toFixed(1)},${c[1].toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;
      return { it, key: itemKey(it), x, y, d };
    });
  }, [W, compact, items, tileW, cx0, cy0]);
  const all = layout;

  const pathRefs = useRef(new Map<string, SVGPathElement>());
  const dotRefs = useRef(new Map<string, SVGCircleElement>());
  const coreRing = useRef<SVGCircleElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);

  // single rAF loop, DOM transforms only; paused off-screen / hidden tab
  useEffect(() => {
    if (reduced || compact || !all.length) return;
    const flows = all
      .filter((l) => hasFlow(l.it))
      .map((l, idx) => {
        const path = pathRefs.current.get(l.key);
        const dots = [0, 1, 2].map((j) => dotRefs.current.get(`${l.key}:${j}`));
        if (!path || dots.some((d) => !d)) return null;
        const len = path.getTotalLength();
        const N = 120;
        const pts = Array.from({ length: N + 1 }, (_, k) => path.getPointAtLength((len * k) / N));
        const travel = l.key === "orginfo" ? 1.6 : 3.2;
        const period = travel + 0.9 + ((idx * 0.37) % 1.1);
        return { dots: dots as SVGCircleElement[], pts, travel, period, offset: idx * 0.83, last: 0 };
      })
      .filter((f): f is NonNullable<typeof f> => !!f);
    let raf = 0;
    let running = false;
    let onScreen = true;
    const t0 = performance.now();
    const at = (pts: DOMPoint[], u: number) => pts[Math.max(0, Math.min(pts.length - 1, Math.round(u * (pts.length - 1))))];
    const restart = (el: Element | null | undefined, cls: string) => {
      if (!el) return;
      el.classList.remove(cls);
      void (el as HTMLElement).getBoundingClientRect();
      el.classList.add(cls);
    };
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      for (const f of flows) {
        const ph = (t + f.offset) % f.period;
        if (ph < f.travel) {
          const u = ph / f.travel;
          const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2; // easeInOutQuad
          f.dots.forEach((d, j) => {
            const p = at(f.pts, Math.max(0, e - j * 0.035));
            d.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
            d.style.opacity = String(j === 0 ? 1 : 0.45 - j * 0.12);
          });
        } else {
          f.dots.forEach((d) => (d.style.opacity = "0"));
        }
        if (f.last < f.travel && ph >= f.travel) restart(coreRing.current, "df-pulse");
        f.last = ph;
      }
      raf = requestAnimationFrame(frame);
    };
    const sync = () => {
      const should = onScreen && !document.hidden;
      if (should && !running) {
        running = true;
        raf = requestAnimationFrame(frame);
      } else if (!should && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    };
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      sync();
    });
    if (sectionRef.current) io.observe(sectionRef.current);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [all, reduced, compact]);

  const click = (it: Item) => (it.kind === "source" ? onOpen(it.s) : onLater());

  return (
    <div ref={ref} className="mt-4 w-full">
      {compact ? (
        <CompactHub items={items} onClick={click} reduced={reduced} />
      ) : (
        width > 0 && (
          <div ref={sectionRef} className="relative" style={{ width: W, height: H }}>
            <svg width={W} height={H} className="absolute inset-0 overflow-visible" role="img" aria-label={tr("Davlat tizimlaridan Risk yadrosiga ma’lumot oqimi: yashil — ishlayapti, kulrang uzuq chiziq — ulanmagan")}>
              <defs>
                <radialGradient id="df-core" cx="50%" cy="40%" r="60%">
                  <stop offset="0" stopColor="#ffffff" />
                  <stop offset=".55" stopColor="#dbe6ff" />
                  <stop offset="1" stopColor="#9db8ff" />
                </radialGradient>
                <filter id="df-soft" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="16" />
                </filter>
                <filter id="df-glow" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="3" />
                </filter>
              </defs>
              <circle cx={cx0} cy={cy0} r={coreR + 60} fill="#b9ccff" opacity=".32" filter="url(#df-soft)" />
              {all.map((l) => {
                const flow = hasFlow(l.it);
                const col = flow ? "#8fd6bb" : "#c8d0e0";
                return (
                  <g key={l.key}>
                    {flow && <path d={l.d} fill="none" stroke={col} strokeWidth="9" opacity=".3" filter="url(#df-glow)" />}
                    <path
                      ref={(el) => {
                        if (el) pathRefs.current.set(l.key, el);
                      }}
                      d={l.d}
                      fill="none"
                      stroke={col}
                      strokeWidth={flow ? 2.6 : 1.6}
                      strokeDasharray={flow ? undefined : "4 6"}
                      opacity={0.9}
                    />
                    {flow &&
                      !reduced &&
                      [2, 1, 0].map((j) => (
                        <circle
                          key={j}
                          ref={(el) => {
                            if (el) dotRefs.current.set(`${l.key}:${j}`, el);
                          }}
                          r={j === 0 ? 4 : 3 - j * 0.6}
                          fill={GREEN}
                          stroke={j === 0 ? "#fff" : "none"}
                          strokeWidth={1.5}
                          style={{ opacity: 0 }}
                        />
                      ))}
                  </g>
                );
              })}
              <circle ref={coreRing} cx={cx0} cy={cy0} r={coreR} fill="none" stroke="#2f6bff" strokeWidth="2" opacity="0" style={{ transformOrigin: `${cx0}px ${cy0}px` }} />
              <circle cx={cx0} cy={cy0} r={coreR} fill="url(#df-core)" stroke="#fff" strokeWidth="3" />
              <g transform={`translate(${cx0 - 18} ${cy0 - 30})`}>
                <svg width="36" height="40" viewBox="0 0 34 38" aria-hidden>
                  <path d="M17 1.5 2.5 6.6v10.2c0 9.3 6.1 16.6 14.5 19.7 8.4-3.1 14.5-10.4 14.5-19.7V6.6L17 1.5Z" fill="#1f4fd8" />
                  <path d="m11 18.5 4.2 4.2 7.8-8.4" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </g>
              <text x={cx0} y={cy0 + 28} textAnchor="middle" fontSize="16" fontWeight={800} fill="#13234b" style={{ fontFamily: "var(--font-display)" }}>
                Risk
              </text>
            </svg>
            {all.map((l) => (
              <button
                key={l.key}
                type="button"
                data-tile={l.key}
                onClick={() => click(l.it)}
                className={cx(
                  "glass-strong absolute flex items-center gap-2.5 !rounded-2xl px-2.5 py-2 text-left transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-primary",
                  hasFlow(l.it) ? "ring-1 ring-[#bfe8d4]" : "!bg-white/55",
                )}
                style={{ left: l.x - tileW / 2, top: l.y - tileH / 2, width: tileW, height: tileH }}
                aria-label={tileLabel(l.it)}
              >
                <TileBody it={l.it} />
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

/** Phones / narrow cards: core on top, all tiles visible in two groups. */
function CompactHub({ items, onClick, reduced }: { items: Item[]; onClick: (it: Item) => void; reduced: boolean }) {
  const all = items;
  const groups: [string, Item[]][] = [
    [tr("Ishlayapti"), all.filter(hasFlow)],
    [tr("Ulanmagan"), all.filter((it) => !hasFlow(it))],
  ];
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative grid size-24 place-items-center rounded-full border-[3px] border-white bg-[radial-gradient(circle_at_50%_40%,#fff,#dbe6ff_55%,#9db8ff)] shadow-[0_0_40px_rgba(47,107,255,0.35)]">
        {!reduced && <span className="df-pulse-loop absolute inset-0 rounded-full border-2 border-primary" aria-hidden />}
        <div className="text-center">
          <IconShield size={26} className="mx-auto text-primary" />
          <div className="font-display text-[14px] font-extrabold text-ink">Risk</div>
        </div>
      </div>
      {groups.map(([title, list]) => (
        <div key={title} className="w-full">
          <h3 className="mb-2 text-[12.5px] font-bold uppercase tracking-wide text-muted">
            {title} · {list.reduce((n, it) => n + (it.kind === "later" ? it.list.length : 1), 0)}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {list.map((it, i) => (
              <button
                key={itemKey(it)}
                type="button"
                data-tile={itemKey(it)}
                onClick={() => onClick(it)}
                aria-label={tileLabel(it)}
                className={cx("glass-strong relative flex min-w-0 flex-col items-center gap-1 !rounded-2xl px-2 py-2.5 text-center", hasFlow(it) ? "ring-1 ring-[#bfe8d4]" : "!bg-white/55")}
              >
                {!reduced && hasFlow(it) && <span className="df-dot absolute right-2 top-2 size-1.5 rounded-full" style={{ background: GREEN, animationDelay: `${(i % 6) * 0.45}s` }} aria-hidden />}
                <TileBody it={it} stacked />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function LaterDrawer({ list, onClose, onOpen }: { list: Source[]; onClose: () => void; onOpen: (s: Source) => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#13234b]/20 p-4 backdrop-blur-[2px]" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="later-title" className="glass-strong fade-up w-full max-w-[440px] p-5">
        <div className="flex items-center justify-between">
          <h3 id="later-title" className="font-display text-[18px] font-extrabold text-ink">
            {tr("Keyinchalik ({n})", { n: list.length })}
          </h3>
          <button type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-10 place-items-center rounded-full bg-white text-ink-2">
            <IconX size={18} />
          </button>
        </div>
        <p className="mt-1 text-[13.5px] text-ink-2">{tr("Foydali, lekin birinchi navbatda emas. Bosing — nima berishini ko‘rasiz.")}</p>
        <ul className="mt-3 flex flex-col gap-2">
          {list.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => onOpen(s)} className="flex w-full items-center gap-3 rounded-2xl bg-white/80 px-3 py-2.5 text-left hover:bg-white">
                <Logo s={s} size={38} />
                <span className="min-w-0">
                  <span className="block text-[14px] font-bold text-ink" lang="uz">
                    {tr(s.plain.name)}
                  </span>
                  <span className="block text-[13px] text-ink-2" lang="uz">
                    {s.plain.gives}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

