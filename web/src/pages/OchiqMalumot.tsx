// /ochiq-malumot — ochiq ma'lumotlar markazi: biz qaysi ochiq manbalarni olamiz, nimani qaytaramiz (CSV/JSON),
// ochiq API va litsenziya. Backend: api/open_data.py (/api/open/catalog).
import { useState } from "react";
import { Link } from "react-router";
import { getCatalog, type Dataset } from "../lib/openApi";
import { useAsync } from "../lib/useAsync";
import { fmtInt } from "../lib/format";
import { tr } from "../lib/i18n";
import { ErrorState, GlassCard, SkeletonRows } from "../components/ui";
import { IconArrowRight, IconChart, IconCheck, IconChevronDown, IconDoc, IconExternal, IconLink, IconNetwork, IconShield, IconUsers } from "../components/Icons";

const DS_ICON: Record<string, typeof IconDoc> = { lots: IconDoc, "risk-lots": IconShield, regions: IconChart, signals: IconNetwork };

function FlowStep({ n, title, text, items }: { n: number; title: string; text: string; items: string[] }) {
  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-white bg-white/75 p-4">
      <span className="text-[12px] font-bold uppercase tracking-[0.06em] text-primary">{tr("{n}-qadam", { n })}</span>
      <span className="mt-1 font-display text-[17px] font-bold text-ink">{title}</span>
      <span className="mt-1 text-[13.5px] leading-snug text-ink-2">{text}</span>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {items.map((i) => (
          <li key={i} className="rounded-full bg-[#eef2fb] px-2 py-[3px] text-[12px] font-semibold text-ink-2">
            {i}
          </li>
        ))}
      </ul>
    </li>
  );
}

function DatasetCard({ d }: { d: Dataset }) {
  const [open, setOpen] = useState(false);
  const I = DS_ICON[d.id] ?? IconDoc;
  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-white bg-white/80 p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary">
          <I size={22} />
        </span>
        <div className="min-w-0">
          <h3 className="font-display text-[16.5px] font-bold leading-snug text-ink">{tr(d.title)}</h3>
          <p className="mt-0.5 text-[13px] text-muted">
            <b className="tabular text-ink-2">{fmtInt(d.rows)}</b> {tr("qator")} · {tr("yangilangan")}: {d.updated} · {d.license.name}
          </p>
        </div>
      </div>
      <p className="mt-2 text-[13.5px] leading-snug text-ink-2">{tr(d.description)}</p>
      <p className="mt-2 flex items-start gap-1.5 text-[12.5px] leading-snug text-[#17784f]">
        <IconShield size={15} className="mt-0.5 shrink-0" /> {tr(d.privacy)}
      </p>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-2 inline-flex items-center gap-1 self-start text-[13px] font-semibold text-primary">
        {tr("Ustunlar")} ({d.fields.length}) <IconChevronDown size={15} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <ul className="mt-1.5 flex flex-wrap gap-1">
          {d.fields.map((f) => (
            <li key={f}>
              <code className="rounded-md bg-[#f2f4fa] px-1.5 py-0.5 text-[12px] text-ink-2">{f}</code>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        {Object.entries(d.downloads).map(([fmt, href]) => (
          <a key={fmt} href={href} download className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-[13.5px] font-semibold uppercase text-white hover:bg-[#1a4fd6]">
            <IconDoc size={15} /> {fmt}
          </a>
        ))}
      </div>
    </li>
  );
}

export default function OchiqMalumot() {
  const { data, loading, error, reload } = useAsync(getCatalog, []);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      /* clipboard blocked: the text stays selectable on the page */
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <GlassCard className="p-5 sm:p-7">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-[12.5px] font-bold text-primary">
          <IconDoc size={15} /> {tr("Ochiq ma’lumotlar")}
        </p>
        <h1 className="mt-3 font-display text-[28px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[34px]">
          {tr("Ochiq ma’lumotni oldik, tushunarli qilib qaytardik")}
        </h1>
        <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-ink-2">
          {tr("Davlat xaridlari haqidagi ochiq ma’lumotlar tarqoq va o‘qish qiyin. Risk ularni bir joyga yig‘adi, tozalaydi, signallar bilan boyitadi va hamma uchun bepul yuklab olinadigan to‘plam hamda API sifatida qaytaradi.")}
        </p>
        <ol className="mt-5 grid gap-3 md:grid-cols-3">
          <FlowStep n={1} title={tr("Olamiz")} text={tr("Ochiq manbalar: bitimlar, bayonnomalar, firmalar reestri.")} items={["etender.uzex.uz", "xarid.icppa.uz", "orginfo.uz"]} />
          <FlowStep n={2} title={tr("Tahlil qilamiz")} text={tr("Tozalash, viloyat va soha bo‘yicha normallashtirish, 18 ta signal, reestr solishtiruvi, AI tushuntirish.")} items={[tr("signallar"), tr("tarmoq"), "AI"]} />
          <FlowStep n={3} title={tr("Qaytaramiz")} text={tr("CSV/JSON to‘plamlar, ochiq API va fuqarolar sahifasi — CC BY 4.0 litsenziyasi bilan.")} items={["CSV", "JSON", "API"]} />
        </ol>
      </GlassCard>

      <section aria-labelledby="ds-title">
        <div className="mb-3 flex flex-col gap-1 px-1 sm:flex-row sm:items-end sm:justify-between">
          <h2 id="ds-title" className="font-display text-[21px] font-bold text-ink">
            {tr("Yuklab olinadigan to‘plamlar")}
          </h2>
          {data && <p className="text-[13px] text-muted">{tr("Ma’lumot holati: {d}", { d: data.data_as_of })}</p>}
        </div>
        {loading && !data ? (
          <SkeletonRows n={4} h={120} />
        ) : error && !data ? (
          <GlassCard>
            <ErrorState message={error.message} onRetry={reload} />
          </GlassCard>
        ) : data ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {data.datasets.map((d) => (
              <DatasetCard key={d.id} d={d} />
            ))}
          </ul>
        ) : null}
      </section>

      {data && (
        <div className="grid gap-5 lg:grid-cols-2">
          <GlassCard className="p-5">
            <h2 className="flex items-center gap-2 font-display text-[19px] font-bold text-ink">
              <IconLink size={20} className="text-primary" /> {tr("Ochiq API")}
            </h2>
            <p className="mt-1 text-[13.5px] text-ink-2">{tr("Kalit yoki ro‘yxatdan o‘tish shart emas. Javoblar JSON formatida.")}</p>
            <ul className="mt-3 flex flex-col divide-y divide-[#e6ebf5]">
              {data.api.map((a) => {
                const full = `${origin}${a.path}`;
                return (
                  <li key={a.path} className="flex items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <code className="block truncate text-[13px] font-semibold text-ink">GET {a.path}</code>
                      <span className="block text-[12.5px] text-muted">{tr(a.what)}</span>
                    </div>
                    {!a.path.includes("{") && (
                      <button type="button" onClick={() => copy(full)} className="h-9 shrink-0 rounded-lg border border-white bg-white px-2.5 text-[12.5px] font-semibold text-primary shadow-sm" aria-label={`${tr("Nusxalash")}: ${a.path}`}>
                        {copied === full ? <IconCheck size={15} /> : tr("Nusxalash")}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-[#13234b] p-3 text-[12px] leading-relaxed text-[#dfe7ff]">
              {`curl ${origin}/api/open/risk-lots.json\ncurl -o lotlar.csv ${origin}/api/open/lots.csv`}
            </pre>
          </GlassCard>

          <GlassCard className="flex flex-col gap-4 p-5">
            <div>
              <h2 className="flex items-center gap-2 font-display text-[19px] font-bold text-ink">
                <IconUsers size={20} className="text-primary" /> {tr("Manbalar")}
              </h2>
              <ul className="mt-2 flex flex-col gap-2">
                {data.sources.map((s) => (
                  <li key={s.name} className="flex items-start justify-between gap-3 rounded-xl bg-white/70 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold text-ink">{s.name}</span>
                      <span className="block text-[12.5px] text-ink-2">{tr(s.what)}</span>
                    </span>
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="mt-0.5 shrink-0 text-primary" aria-label={`${s.name} — ${tr("saytni ochish")}`}>
                      <IconExternal size={16} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-[#cdeedd] bg-[#effaf4] p-3 text-[13px] leading-snug text-ink-2">
              <b className="text-ink">{tr("Litsenziya")}: </b>
              <a href={data.license.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary hover:underline">
                {data.license.name}
              </a>
              . {tr("Erkin foydalaning, manbani ko‘rsating:")} <span className="italic">{data.attribution}</span>
            </div>
            <div className="rounded-xl bg-white/70 p-3 text-[13px] leading-snug text-ink-2">
              <b className="text-ink">{tr("AI tushuntirishlar")}: </b>
              {tr("{n} ta lot uchun oddiy tildagi tushuntirish (o‘zbek va rus tilida).", { n: data.explanations.count })}{" "}
              <code className="text-[12px]">{data.explanations.url}</code>
            </div>
          </GlassCard>
        </div>
      )}

      <GlassCard className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[14px] text-ink-2">{tr("Dasturchi emasmisiz? Xuddi shu ma’lumotni oddiy tilda ko‘ring.")}</p>
        <Link to="/fuqaro" className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-[14px] font-semibold text-white hover:bg-[#1a4fd6]">
          {tr("Fuqarolar sahifasi")} <IconArrowRight size={16} />
        </Link>
      </GlassCard>
    </div>
  );
}
