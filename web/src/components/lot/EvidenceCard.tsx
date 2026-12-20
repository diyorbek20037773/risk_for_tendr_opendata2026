import { Link } from "react-router";
import type { LotDetail, LotPoints, PointsGroup } from "../../types";
import { maskName, useMask } from "../../lib/mask";
import { fmtDateDots } from "../../lib/format";
import { tr } from "../../lib/i18n";
import { cx, GlassCard } from "../ui";
import { BAND_META, pointsBand } from "../PointsPill";
import { IconCheck, IconChevronDown, IconClock, IconDoc, IconInfo, IconLink, IconNetwork, IconPin, IconUsers } from "../Icons";

/* Evidence-first lot top (inspector): source links, the winner ↔ 2nd-place evidence card and the points badge.
   Points come from the API (api/points.py); nothing is computed or invented here. */

type Side = { letter: string; name: string | null; individual: boolean };

function sides(d: LotDetail, letters: Map<string, string>): { a: Side; b: Side } {
  const w = d.bids.find((x) => x.is_winner);
  const r = d.bids.find((x) => x.is_reserve && !x.is_winner);
  const p = d.points;
  return {
    a: { letter: (w && letters.get(w.firm_id)) || "A", name: w?.name ?? d.registry?.winner?.name ?? null, individual: !!p?.firms.winner.individual },
    b: { letter: (r && letters.get(r.firm_id)) || "B", name: r?.name ?? d.registry?.reserve?.name ?? null, individual: !!p?.firms.reserve.individual },
  };
}

/* ---------------- source links ---------------- */
const linkCls =
  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-white bg-white/80 px-3 text-[13px] font-semibold text-primary shadow-[0_4px_12px_-8px_rgba(25,45,110,0.4)] hover:bg-white";

export function SourceLinks({ d, letters }: { d: LotDetail; letters: Map<string, string> }) {
  const p = d.points;
  const { a, b } = sides(d, letters);
  const etender = p?.etender_url ?? d.lot_url;
  return (
    <nav aria-label={tr("Manbalar")} className="no-print -mt-2 flex flex-wrap items-center gap-2">
      <span className="mr-0.5 text-[12.5px] font-semibold uppercase tracking-wide text-muted">{tr("Manbalar")}</span>
      {etender && (
        <a href={etender} target="_blank" rel="noreferrer" className={linkCls}>
          {tr("UZEX lotini ochish")} <span aria-hidden>↗</span>
        </a>
      )}
      {p?.protocol_url && (
        <a href={p.protocol_url} target="_blank" rel="noreferrer" className={linkCls}>
          {tr("Bayonnoma")} <span aria-hidden>↗</span>
        </a>
      )}
      {p?.firms.winner.orginfo_url && (
        <a href={p.firms.winner.orginfo_url} target="_blank" rel="noreferrer" className={linkCls} title={tr("orginfo.uz — ochiq reestr, STIR bo‘yicha qidiruv")} aria-label={tr("Firma {l} kartasini ko‘rish (orginfo.uz)", { l: a.letter })}>
          <LetterDot l={a.letter} /> {tr("Firma kartasini ko‘rish")} <span aria-hidden>↗</span>
        </a>
      )}
      {p?.firms.reserve.orginfo_url && (
        <a href={p.firms.reserve.orginfo_url} target="_blank" rel="noreferrer" className={linkCls} title={tr("orginfo.uz — ochiq reestr, STIR bo‘yicha qidiruv")} aria-label={tr("Firma {l} kartasini ko‘rish (orginfo.uz)", { l: b.letter })}>
          <LetterDot l={b.letter} /> {tr("Firma kartasini ko‘rish")} <span aria-hidden>↗</span>
        </a>
      )}
    </nav>
  );
}

const LetterDot = ({ l }: { l: string }) => (
  <span aria-hidden className="grid size-5 place-items-center rounded-full bg-primary-soft text-[11px] font-bold text-primary">
    {l}
  </span>
);

/* ---------------- points badge (replaces the old 0–100 ring) ---------------- */
export function PointsBadge({ total }: { total: number }) {
  const band = pointsBand(total);
  const m = band ? BAND_META[band] : null;
  return (
    <div
      className="flex shrink-0 items-center gap-2.5 rounded-2xl border bg-white/90 py-2 pl-3 pr-3.5"
      style={{ borderColor: m?.ring ?? "#e1e7f2", boxShadow: m ? `0 10px 24px -16px ${m.dot}` : undefined }}
      role="img"
      aria-label={`${total} ball${m ? `, ${tr(m.label)}` : ""}`}
    >
      <span className="font-display text-[30px] font-extrabold leading-none text-ink tabular sm:text-[34px]">{total}</span>
      <span className="flex flex-col leading-tight">
        <span className="text-[12px] font-semibold text-muted">{tr("ball")} / 100</span>
        {m ? (
          <span className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-bold" style={{ color: m.ink }}>
            <span className="size-2 rounded-full" style={{ background: m.dot }} aria-hidden />
            {tr(m.label)}
          </span>
        ) : (
          <span className="mt-0.5 text-[12.5px] font-semibold text-faint">{tr("daraja yo‘q")}</span>
        )}
      </span>
    </div>
  );
}

/* ---------------- evidence card ---------------- */
const GROUP_ICON: Record<PointsGroup["key"], typeof IconUsers> = { A: IconUsers, B: IconLink, C: IconPin, D: IconClock };

function FirmHead({ s, role, masked }: { s: Side; role: string; masked: boolean }) {
  const name = s.name ? maskName(s.name) : null;
  const showName = !masked && !!name && name !== `Firma ${s.letter}`;
  return (
    <div className="min-w-0 flex-1 rounded-2xl border border-white bg-white/75 px-3 py-2.5 shadow-[0_4px_12px_-8px_rgba(25,45,110,0.35)]">
      <div className="text-[14.5px] font-bold leading-snug text-ink">
        Firma {s.letter} <span className="whitespace-nowrap font-semibold text-muted">— {tr(role)}</span>
      </div>
      {showName && (
        <div className="mt-0.5 truncate text-[12.5px] text-ink-2" title={name ?? undefined} lang="uz">
          {name}
        </div>
      )}
      {s.individual && <div className="mt-0.5 text-[12px] text-faint">{tr("yakka tadbirkor (YTT)")}</div>}
    </div>
  );
}

const cap = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

type FreqItem = NonNullable<NonNullable<LotPoints["frequency"]>["items"]>[number];

function Matched({ g, a, b, freq }: { g: PointsGroup; a: Side; b: Side; freq: FreqItem[] }) {
  if (g.status === "unchecked")
    return (
      <span className="inline-flex w-fit items-center gap-1 rounded-full bg-[#fff4e0] px-2 py-0.5 text-[12.5px] font-semibold text-[#b54708]" title={tr("Reestr bu lot uchun olinmagan: 0 emas, baholanmagan")}>
        {tr("tekshirilmagan")}
      </span>
    );
  const pending = g.fields.filter((f) => f.match === null);
  const np = g.new_pair_info;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {g.matched.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {g.fields
            .filter((f) => f.match === true)
            .map((f) => (
              <li key={f.field} className="inline-flex items-center gap-1 rounded-full bg-[#feeceb] px-2 py-0.5 text-[12.5px] font-semibold text-[#9d2219]">
                <IconCheck size={12} /> {tr(f.label)}
                {g.key === "D" && <span className="font-medium opacity-70">+{f.points}</span>}
              </li>
            ))}
        </ul>
      ) : (
        <span className="text-[14px] font-semibold text-faint" aria-label={tr("mos kelmadi")}>
          —
        </span>
      )}
      {g.key === "D" && np && (
        <span className="text-[12.5px] text-ink-2">
          Firma {a.letter} oldin <b className="tabular">{np.winner_prior_wins}</b> marta, Firma {b.letter} oldin <b className="tabular">{np.reserve_prior_wins}</b> marta yutgan
        </span>
      )}
      {pending.length > 0 && (
        <span className="text-[12px] text-faint">
          {tr("tekshirilmagan")}: {pending.map((f) => tr(f.label)).join(", ")}
        </span>
      )}
      {freq.map((f) => (
        <span key={f.field} className="text-[12.5px] leading-snug text-ink-2">
          {cap(tr(f.text))}
          {f.note && <span className="block text-[12px] italic text-muted">{tr(f.note)}</span>}
        </span>
      ))}
      {g.note && <span className="text-[12px] italic text-muted">{tr(g.note)}</span>}
    </div>
  );
}

/** /tarmoq?pair=A,B&from=<lot_id> — Tarmoq opens on the pair and offers the way back to this lot. */
function withFrom(url: string, lotId: string) {
  return /[?&]from=/.test(url) ? url : `${url}${url.includes("?") ? "&" : "?"}from=${encodeURIComponent(lotId)}`;
}

type Bid = LotDetail["bids"][number];

/** Role of a non-compared bidder, as the protocol states it (rank by final score, else by price). */
function protocolRoles(bids: Bid[]): Map<string, string> {
  const ranked = bids
    .filter((b) => b.qualified && (b.final !== null || b.pct_of_start !== null))
    .sort((x, y) => (y.final ?? -1) - (x.final ?? -1) || (x.pct_of_start ?? 1e9) - (y.pct_of_start ?? 1e9));
  const out = new Map<string, string>();
  bids.forEach((b) => {
    const i = ranked.indexOf(b);
    out.set(b.firm_id, i >= 0 ? tr("{n}-o‘rin (bayonnoma)", { n: i + 1 }) : b.qualified ? tr("taklif bahosi bayonnomada yo‘q") : tr("talablarga mos deb topilmagan (bayonnoma)"));
  });
  return out;
}

/** "Lotda N ishtirokchi. G‘olib va 2-o‘rindagi firma reestr bo‘yicha solishtirilgan." + the rest, collapsed. */
function Participants({ d, letters, masked }: { d: LotDetail; letters: Map<string, string>; masked: boolean }) {
  const p = d.points;
  const n = p?.compared?.n_participants ?? d.n_participants ?? (d.bids.length || null);
  if (!n) return null;
  const others = d.bids.filter((b) => !b.is_winner && !b.is_reserve);
  const k = Math.max(0, n - 2);
  const roles = protocolRoles(d.bids);
  return (
    <div className="mt-2 text-[12.5px] leading-snug text-muted">
      <p className="flex items-start gap-1.5" data-testid="participants-line">
        <IconUsers size={14} className="mt-px shrink-0" />
        <span>
          {tr("Lotda {n} ishtirokchi.", { n })} {tr("G‘olib va 2-o‘rindagi firma reestr bo‘yicha solishtirilgan.")}
        </span>
      </p>
      {k > 0 && (
        <details className="group mt-1.5 rounded-xl border border-white bg-white/60 px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-primary marker:hidden">
            {tr("Qolgan {k} ishtirokchi", { k })}
            <IconChevronDown size={14} className="transition-transform group-open:rotate-180" />
          </summary>
          {others.length > 0 ? (
            <ul className="mt-1.5 flex flex-col gap-1">
              {others.map((b) => {
                const label = `Firma ${letters.get(b.firm_id) ?? "?"}`;
                const name = maskName(b.name);
                return (
                  <li key={b.firm_id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-ink-2">
                    <b className="font-semibold text-ink">{label}</b>
                    {!masked && name && name !== label && (
                      <span className="min-w-0 max-w-full truncate" lang="uz" title={name}>
                        {name}
                      </span>
                    )}
                    <span className="text-muted">— {roles.get(b.firm_id)}</span>
                    <span className="rounded-full bg-[#fff4e0] px-1.5 py-px text-[11.5px] font-semibold text-[#b54708]">{tr("reestr tekshirilmagan")}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1.5 text-ink-2">
              {tr("Bayonnoma takliflari bizning ma’lumotda yo‘q: rollari ko‘rsatilmaydi.")}{" "}
              <span className="rounded-full bg-[#fff4e0] px-1.5 py-px text-[11.5px] font-semibold text-[#b54708]">{tr("reestr tekshirilmagan")}</span>
            </p>
          )}
        </details>
      )}
    </div>
  );
}

export function EvidenceCard({ d, letters }: { d: LotDetail; letters: Map<string, string> }) {
  const masked = useMask();
  const p: LotPoints | null | undefined = d.points;
  if (!p) return null;
  const { a, b } = sides(d, letters);
  const band = pointsBand(p.total);
  const m = band ? BAND_META[band] : null;
  const regUnchecked = p.unchecked.filter((k) => k !== "D");
  return (
    <GlassCard className="p-4 sm:p-5 lg:p-6" aria-labelledby="ev-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ev-title" className="font-display text-[19px] font-bold leading-snug text-ink sm:text-[21px]">
            {tr("Dalil: g‘olib va 2-o‘rindagi firma")}
          </h2>
          <p className="text-[13px] text-muted">{tr("Har bir guruhda eng katta ball olinadi, guruhlar qo‘shiladi (maks. 100).")}</p>
        </div>
        <PointsBadge total={p.total} />
      </div>

      {/* two firms, masked per the demo mask */}
      <div className="mt-4 flex items-stretch gap-2 sm:gap-3">
        <FirmHead s={a} role="g‘olib" masked={masked} />
        <span className="self-center text-[18px] font-bold text-primary" aria-hidden>
          ↔
        </span>
        <FirmHead s={b} role="2-o‘rin" masked={masked} />
      </div>
      <Participants d={d} letters={letters} masked={masked} />

      {/* one row per group */}
      <ul className="mt-3 divide-y divide-[#e4eaf5] rounded-2xl border border-white bg-white/55">
        {p.groups.map((g) => {
          const Icon = GROUP_ICON[g.key];
          const hit = g.points > 0;
          return (
            <li key={g.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 px-3 py-3 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)_72px] sm:px-4">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className={cx("grid size-8 shrink-0 place-items-center rounded-xl", hit ? "bg-[#feeceb] text-[#c8392a]" : "bg-[#eef1f7] text-muted")}>
                  <Icon size={16} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-bold uppercase tracking-wide text-faint">{g.key}</span>
                  <span className="block text-[14.5px] font-bold leading-snug text-ink">{tr(g.label)}</span>
                </span>
              </div>
              <div className="col-span-2 row-start-2 pl-[42px] sm:col-span-1 sm:row-start-auto sm:pl-0 sm:pt-0.5">
                <Matched g={g} a={a} b={b} freq={(p.frequency?.items ?? []).filter((f) => g.fields.some((x) => x.field === f.field))} />
              </div>
              <div className="col-start-2 row-start-1 text-right sm:col-start-auto sm:row-start-auto">
                <div className={cx("font-display text-[20px] font-extrabold leading-none tabular", hit ? "text-[#c8392a]" : g.status === "unchecked" ? "text-[#b8862f]" : "text-faint")}>
                  {hit ? `+${g.points}` : g.status === "unchecked" ? "?" : "0"}
                </div>
                <div className="mt-0.5 text-[11px] text-faint tabular">maks. {g.max}</div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* total */}
      <div
        className="mt-3 flex flex-col gap-1 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        style={{ background: m ? m.bg : "#f1f4fa", boxShadow: m ? `inset 0 0 0 1px ${m.ring}` : "inset 0 0 0 1px #e1e7f2" }}
      >
        <p className="font-display text-[17px] font-extrabold text-ink sm:text-[18px]">
          {tr("Jami")}: <span className="tabular">{p.total}</span> {tr("ball")} →{" "}
          {m ? <span style={{ color: m.ink }}>{tr(m.label)}</span> : <span className="text-muted">{tr("daraja yo‘q (20 dan kam)")}</span>}
        </p>
        <p className="text-[13.5px] font-semibold text-ink-2">{tr("Tekshirishga arziydi — ayblov emas")}</p>
      </div>

      {/* next step (strongest matched group) + the pair in the network */}
      {(p.next_step || p.net_pair) && (
        <div className="mt-3 flex flex-col gap-2.5 rounded-2xl border border-white bg-white/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          {p.next_step ? (
            <p className="min-w-0 text-[14px] leading-snug text-ink-2">
              <b className="text-ink">{tr("Keyingi qadam:")}</b> {tr(p.next_step.text)}
            </p>
          ) : (
            <span />
          )}
          {p.net_pair && (
            <Link
              to={withFrom(p.net_pair.url, d.lot_id)}
              className="no-print inline-flex h-10 w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary-soft px-3.5 text-[13.5px] font-semibold text-primary hover:bg-[#dce7ff]"
            >
              <IconNetwork size={15} /> {tr("Bu ikki firmaning boshqa lotlari")}
            </Link>
          )}
        </div>
      )}

      <div className="mt-2.5 flex flex-col gap-1 text-[12.5px] leading-snug text-muted">
        {regUnchecked.length > 0 ? (
          <p className="flex items-start gap-1.5 font-semibold text-[#b54708]">
            <IconInfo size={14} className="mt-px shrink-0" />
            {tr("Reestr bu lot uchun tekshirilmagan: {g} guruhlari baholanmagan (0 emas).", { g: regUnchecked.join(", ") })}
          </p>
        ) : p.registry_checked ? (
          <p className="flex items-start gap-1.5">
            <IconDoc size={14} className="mt-px shrink-0" />
            <span>
              {tr("Reestr ma’lumoti {d} da olingan", { d: fmtDateDots(p.registry_as_of ?? p.registry_checked_at) })} ({(p.registry_source ?? "orginfo.uz").replace(/\s*\(.*\)\s*$/, "")}) ·{" "}
              {tr("tender sanasi ({d}) uchun tasdiqlanmagan", { d: fmtDateDots(p.protocol_date ?? d.protocol_date) })}. {tr("Faqat qaysi maydon mosligi ko‘rsatiladi.")}
              {p.frequency?.n_firms ? ` ${tr("Reestr qamrovi: {n} firma.", { n: p.frequency.n_firms })}` : ""}
            </span>
          </p>
        ) : null}
        {!p.pair_known && <p>{tr("2-o‘rindagi firma aniqlanmagan: juftlik belgilari hisoblanmadi.")}</p>}
        <p>{tr("Narx, vaqt va boshqa signallar ball bermaydi — ular pastda, «Qo‘shimcha ma’lumot» bo‘limida.")}</p>
      </div>
    </GlassCard>
  );
}
