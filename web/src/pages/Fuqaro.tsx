// /fuqaro — fuqarolar va jurnalistlar uchun: ochiq ma'lumotdan topilgan lotlar, oddiy tildagi AI tushuntirishi va
// "o'zingiz tekshiring" qadamlari. Rol so'ramaydi, faqat niqoblangan ochiq faktlar (api/open_data.py).
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getCitizen, type CitizenLot } from "../lib/openApi";
import { useAsync } from "../lib/useAsync";
import { fmtDateDots, fmtInt, fmtSom, isCyrillic } from "../lib/format";
import { REGIONS, regionShort } from "../lib/regions";
import { tr, useLang } from "../lib/i18n";
import { cx, EmptyState, ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { PointsPill } from "../components/PointsPill";
import { IconArrowRight, IconCheck, IconChevronDown, IconDoc, IconExternal, IconInfo, IconLink, IconPin, IconSearch, IconShield, IconUsers } from "../components/Icons";

type Sort = "points" | "amount" | "date";

function Stat({ value, label, tone = "#1d5cff" }: { value: string; label: string; tone?: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-white bg-white/75 px-4 py-3">
      <div className="font-display text-[26px] font-extrabold leading-tight tabular" style={{ color: tone }}>
        {value}
      </div>
      <div className="mt-0.5 text-[13px] leading-snug text-ink-2">{label}</div>
    </div>
  );
}

function Step({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-[14px] font-bold text-white">{n}</span>
      <span className="min-w-0">
        <span className="block text-[14.5px] font-bold text-ink">{title}</span>
        <span className="block text-[13px] leading-snug text-ink-2">{text}</span>
      </span>
    </li>
  );
}

function LotCard({ lot, open, onToggle }: { lot: CitizenLot; open: boolean; onToggle: () => void }) {
  const lang = useLang();
  const ex = lot.explanation?.[lang] ?? lot.explanation?.uz ?? null;
  const title = (lang === "ru" || isCyrillic(lot.title) ? ex?.title : null) || lot.title || `Lot ${lot.lot_id}`;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = `${window.location.origin}/fuqaro?lot=${encodeURIComponent(lot.lot_id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt(tr("Havolani nusxalang"), url);
    }
  };
  const panelId = `lot-ex-${lot.lot_id}`;
  return (
    <li id={`lot-${lot.lot_id}`} className={cx("scroll-mt-24 rounded-2xl border bg-white/80 transition-shadow", open ? "border-[#bcd0ff] shadow-[0_14px_30px_-20px_rgba(31,91,240,0.6)]" : "border-white")}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId} className="flex w-full items-start gap-3 rounded-2xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <PointsPill total={lot.points_total} size="sm" />
            {lot.signals.slice(0, 4).map((s) => (
              <span key={s} className="rounded-full bg-[#eef2fb] px-2 py-[3px] text-[11.5px] font-semibold text-ink-2">
                {tr(s)}
              </span>
            ))}
          </div>
          <h3 className="mt-2 line-clamp-2 font-display text-[16.5px] font-bold leading-snug text-ink">{title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-ink-2">
            <span className="inline-flex min-w-0 items-center gap-1">
              <IconDoc size={14} className="shrink-0 text-muted" />
              <span className="line-clamp-1">{lot.customer}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <IconPin size={14} className="text-muted" />
              {regionShort(lot.region, lot.region_name)}
            </span>
          </p>
          <p className="mt-1 text-[13px] text-muted">
            <b className="font-bold tabular text-ink">{lot.amount_som ? fmtSom(lot.amount_som) : "—"}</b>
            {lot.n_participants ? <> · {tr("{n} ta ishtirokchi", { n: lot.n_participants })}</> : null}
            {lot.protocol_date ? <> · {fmtDateDots(lot.protocol_date)}</> : null}
          </p>
        </div>
        <IconChevronDown size={20} className={cx("mt-1 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div id={panelId} className="border-t border-[#e6ebf5] px-4 pb-4 pt-3">
          {ex ? (
            <>
              <p className="text-[14.5px] leading-relaxed text-ink">{ex.summary}</p>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <section className="rounded-xl bg-[#fff7ec] p-3">
                  <h4 className="flex items-center gap-1.5 text-[13.5px] font-bold text-[#b54708]">
                    <IconInfo size={16} /> {tr("Nega diqqatga loyiq?")}
                  </h4>
                  <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-[13.5px] leading-snug text-ink-2">
                    {ex.why.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </section>
                <section className="rounded-xl bg-[#eef8f3] p-3">
                  <h4 className="flex items-center gap-1.5 text-[13.5px] font-bold text-[#17784f]">
                    <IconCheck size={16} /> {tr("O‘zingiz qanday tekshirasiz?")}
                  </h4>
                  <ol className="mt-1.5 flex list-decimal flex-col gap-1 pl-5 text-[13.5px] leading-snug text-ink-2">
                    {ex.check.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ol>
                </section>
              </div>
              <p className="mt-2 text-[11.5px] text-muted">{tr("Matn AI yordamida faqat shu lotning ochiq faktlari asosida yozilgan. Ayblov emas — tekshirishga arziydigan signal.")}</p>
            </>
          ) : (
            <p className="text-[13.5px] text-ink-2">{tr("Bu lot uchun tushuntirish hali tayyorlanmagan. Signallar yuqorida ko‘rsatilgan.")}</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {lot.etender_url && (
              <a href={lot.etender_url} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-[13.5px] font-semibold text-white hover:bg-[#144ce6]">
                {tr("etender.uzex.uz da ochish")} <IconExternal size={14} />
              </a>
            )}
            <button type="button" onClick={share} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white bg-white px-3.5 text-[13.5px] font-semibold text-primary shadow-sm hover:bg-primary-soft/60">
              <IconLink size={15} /> {copied ? tr("Nusxalandi") : tr("Havolani ulashish")}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function Fuqaro() {
  const { data, loading, error, reload } = useAsync(getCitizen, []);
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [region, setRegion] = useState("");
  const [sort, setSort] = useState<Sort>("points");
  const [limit, setLimit] = useState(20);
  const openId = params.get("lot");
  useLang();

  const lots = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (data?.lots ?? []).filter(
      (l) =>
        (!region || l.region === region) &&
        (!term ||
          [l.title, l.customer, l.lot_id, l.explanation?.uz.title, l.explanation?.ru.title].some((s) => (s ?? "").toLowerCase().includes(term))),
    );
    const key: Record<Sort, (l: CitizenLot) => number> = {
      points: (l) => l.points_total ?? 0,
      amount: (l) => l.amount_som ?? 0,
      date: (l) => (l.protocol_date ? Date.parse(l.protocol_date) : 0),
    };
    return list.sort((a, b) => key[sort](b) - key[sort](a));
  }, [data, q, region, sort]);

  const totalAmount = useMemo(() => (data?.lots ?? []).reduce((s, l) => s + (l.amount_som ?? 0), 0), [data]);
  const regionCounts = useMemo(() => {
    const m = new Map<string, number>();
    (data?.lots ?? []).forEach((l) => l.region && m.set(l.region, (m.get(l.region) ?? 0) + 1));
    return m;
  }, [data]);

  // deep link: /fuqaro?lot=ID opens and scrolls to the lot
  useEffect(() => {
    if (!openId || !data) return;
    const i = lots.findIndex((l) => l.lot_id === openId);
    if (i >= limit) setLimit(i + 1);
    const t = window.setTimeout(() => document.getElementById(`lot-${openId}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => window.clearTimeout(t);
  }, [openId, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) => {
    const next = new URLSearchParams(params);
    if (openId === id) next.delete("lot");
    else next.set("lot", id);
    setParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-5">
      <GlassCard className="p-5 sm:p-7">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-[12.5px] font-bold text-primary">
              <IconUsers size={15} /> {tr("Fuqarolar va jurnalistlar uchun")}
            </p>
            <h1 className="mt-3 font-display text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[34px]">
              {tr("Davlat xaridlarini o‘zingiz tekshiring")}
            </h1>
            <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-ink-2">
              {tr("Biz ochiq ma’lumotlardagi davlat xaridlarini tahlil qilib, tekshirishga arziydigan lotlarni topdik. Har bir lot uchun oddiy tilda: nima g‘alati va buni ochiq manbalardan qanday tekshirish mumkin.")}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Stat value={data ? fmtInt(data.total_lots) : "—"} label={tr("lot tahlil qilindi")} />
              <Stat value={data ? fmtInt(data.lots.length) : "—"} label={tr("tekshirishga arziydi")} tone="#f04438" />
              <Stat value={data ? fmtSom(totalAmount) : "—"} label={tr("shu lotlar summasi")} tone="#b54708" />
            </div>
          </div>
          <div className="rounded-2xl border border-white bg-white/70 p-4 sm:p-5">
            <h2 className="font-display text-[16px] font-bold text-ink">{tr("Qanday foydalaniladi")}</h2>
            <ol className="mt-3 flex flex-col gap-3">
              <Step n={1} title={tr("Viloyatingizni tanlang")} text={tr("Yoki maktab, shifoxona, hokimlik nomini qidiring.")} />
              <Step n={2} title={tr("Lotni oching")} text={tr("Nega diqqatga loyiqligini oddiy tilda o‘qing.")} />
              <Step n={3} title={tr("O‘zingiz tekshiring")} text={tr("etender.uzex.uz va orginfo.uz da manbani oching, savolingiz bo‘lsa murojaat qiling.")} />
            </ol>
          </div>
        </div>
      </GlassCard>

      <GlassCard className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="fq-search" className="mb-1 block text-[13px] font-semibold text-ink-2">
              {tr("Qidirish")}
            </label>
            <div className="relative">
              <IconSearch size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input
                id="fq-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={tr("masalan: tibbiyot, maktab, 415515")}
                className="h-11 w-full rounded-xl border border-white bg-white/85 pl-10 pr-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:flex">
            <div>
              <label htmlFor="fq-region" className="mb-1 block text-[13px] font-semibold text-ink-2">
                {tr("Viloyat")}
              </label>
              <select id="fq-region" value={region} onChange={(e) => setRegion(e.target.value)} className="h-11 w-full rounded-xl border border-white bg-white/85 px-3 text-[14.5px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:w-[210px]">
                <option value="">{tr("Barcha viloyatlar")}</option>
                {REGIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.short} ({regionCounts.get(r.code) ?? 0})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fq-sort" className="mb-1 block text-[13px] font-semibold text-ink-2">
                {tr("Tartib")}
              </label>
              <select id="fq-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-11 w-full rounded-xl border border-white bg-white/85 px-3 text-[14.5px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:w-[170px]">
                <option value="points">{tr("Ball bo‘yicha")}</option>
                <option value="amount">{tr("Summa bo‘yicha")}</option>
                <option value="date">{tr("Sana bo‘yicha")}</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mt-4">
          {loading && !data ? (
            <SkeletonRows n={6} h={96} />
          ) : error && !data ? (
            <ErrorState message={error.message} onRetry={reload} />
          ) : lots.length === 0 ? (
            <EmptyState
              title={tr("Hech narsa topilmadi")}
              hint={tr("Boshqa so‘z bilan qidiring yoki viloyat filtrini olib tashlang.")}
              action={
                <button type="button" onClick={() => { setQ(""); setRegion(""); }} className="h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold text-white">
                  {tr("Filtrlarni tozalash")}
                </button>
              }
            />
          ) : (
            <>
              <p className="mb-2 text-[13px] text-muted">{tr("{n} ta lot", { n: fmtInt(lots.length) })}</p>
              <ul className="flex flex-col gap-2.5">
                {lots.slice(0, limit).map((l) => (
                  <LotCard key={l.lot_id} lot={l} open={openId === l.lot_id} onToggle={() => toggle(l.lot_id)} />
                ))}
              </ul>
              {lots.length > limit && (
                <button type="button" onClick={() => setLimit((n) => n + 20)} className="mt-3 h-11 w-full rounded-xl bg-white/85 text-[14px] font-semibold text-primary shadow-sm hover:bg-white">
                  {tr("Yana ko‘rsatish")} ({fmtInt(lots.length - limit)})
                </button>
              )}
            </>
          )}
        </div>
      </GlassCard>

      <GlassCard className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-[13.5px] leading-snug text-ink-2">
          <IconShield size={18} className="mt-0.5 shrink-0 text-primary" />
          <span>
            {tr("Firmalar “Firma A / Firma B” ko‘rinishida, shaxs ismlari ko‘rsatilmaydi. Bu ayblov emas — tekshirishga arziydigan signal.")}
            {data?.explanations_meta && <> {tr("Tushuntirishlar: {m}, {d}.", { m: data.explanations_meta.model, d: data.explanations_meta.generated_at.slice(0, 10) })}</>}
          </span>
        </p>
        <Link to="/ochiq-malumot" className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-[14px] font-semibold text-white hover:bg-[#144ce6]">
          {tr("Ma’lumotni yuklab olish")} <IconArrowRight size={16} />
        </Link>
      </GlassCard>
    </div>
  );
}
