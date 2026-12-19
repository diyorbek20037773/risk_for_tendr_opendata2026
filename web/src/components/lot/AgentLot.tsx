import { Link } from "react-router";
import type { LotAgent, LotDetail } from "../../types";
import { clean, fmtDateDots, fmtInt, fmtTime, isCyrillic, uz } from "../../lib/format";
import { regionMeta } from "../../lib/regions";
import { maskText, useMask } from "../../lib/mask";
import { strengthOf } from "../../lib/strength";
import { tr } from "../../lib/i18n";
import { cx, GlassCard, RiskRing, StrengthBadge } from "../ui";
import { AgentGlyph } from "../AgentChip";
import { IconArrowLeft, IconBuilding, IconCalendar, IconCoins, IconExternal, IconInfo, IconLink, IconPin, IconUsers } from "../Icons";

/* Agent data on the lot page (inspector only; the API never sends `agent` to the commission). */

const STIR_RX = /(?<!\d)\d{9}(?!\d)/g;

/** Demo mask: registered firm names -> "Firma A…", 9-digit STIRs hidden. */
function useAgentText() {
  const masked = useMask();
  return (s: string | null | undefined) => {
    const t = maskText(uz(s ?? ""));
    return masked ? t.replace(STIR_RX, "•••") : t;
  };
}

const when = (iso: string | null | undefined) => (iso ? `${fmtDateDots(iso)} ${fmtTime(iso)}` : "—");

/** "Agent" chip for the lot header. */
export function AgentLotChip({ a, found }: { a: LotAgent; found?: boolean }) {
  const rec = a.status === "agent_recommended";
  const hint = [a.credit || "Risk AI agent: NeoTech", rec ? tr("tekshiruvga tavsiya etdi") : tr("kuzatuvda qoldirdi"), a.mode === "replay" ? tr("qayta o‘ynatish rejimi") : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1 text-[12.5px] font-semibold leading-none",
        found || rec ? "border-[#7c5cf0]/30 bg-[#efe9ff] text-[#4b2fb8]" : "border-[#d9e2f3] bg-white/90 text-[#4b2fb8]",
      )}
      title={hint}
    >
      <AgentGlyph size={13} />
      {found ? tr("Agent topgan lot") : rec ? tr("Agent tavsiyasi") : tr("Agent tekshirdi")}
      <span className="sr-only">: {hint}</span>
    </span>
  );
}

function SourceLinks({ urls }: { urls: string[] }) {
  const masked = useMask();
  if (!urls.length) return null;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {urls.map((u, i) => {
        let host = u;
        try {
          host = new URL(u).hostname.replace(/^www\./, "");
        } catch {
          /* keep raw */
        }
        return masked && /\d{9}/.test(u) ? (
          <span key={i} className="text-[12.5px] text-muted">
            {host} ({tr("STIR yashirilgan")})
          </span>
        ) : (
          <a key={i} href={u} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
            {host} <IconExternal size={12} />
            <span className="sr-only">({tr("yangi oynada")})</span>
          </a>
        );
      })}
    </div>
  );
}

/** The agent's signals with our method-strength badge (mapped codes) or "ballga kirmaydi". */
function AgentSignals({ a }: { a: LotAgent }) {
  const text = useAgentText();
  if (!a.signals.length) return <p className="text-[13.5px] text-muted">{tr("Agent bu lotda belgi topmagan.")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {a.signals.map((s, i) => {
        const counted = !!s.our_code && a.counted_codes.includes(s.our_code);
        return (
          <li key={`${s.code}-${i}`} className="rounded-xl bg-white/70 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <b className="text-[13.5px] text-ink">{s.our_label ?? s.code}</b>
              {s.our_code ? <StrengthBadge strength={strengthOf(s.our_code)} /> : <span className="rounded-full bg-[#eef1f7] px-2 py-0.5 text-[11.5px] font-semibold text-ink-2">{tr("ballga kirmaydi")}</span>}
              {s.our_code && !counted && <span className="text-[11.5px] text-muted">{tr("kuzatuvda: ballga qo‘shilmagan")}</span>}
            </div>
            {s.text_uz && (
              <p className="mt-1 text-[13.5px] leading-snug text-ink-2" lang="uz">
                {text(s.text_uz)}
              </p>
            )}
            {s.vm653 && <p className="mt-0.5 text-[12px] text-muted">{s.vm653}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function Lists({ a }: { a: LotAgent }) {
  const text = useAgentText();
  return (
    <div className="grid gap-4 text-[13.5px] leading-snug md:grid-cols-2">
      {a.evidence_uz.length > 0 && (
        <div className="min-w-0">
          <h3 className="mb-1 font-semibold text-ink">{tr("Dalillar")}</h3>
          <ul className="list-disc space-y-1 pl-4 text-ink-2" lang="uz">
            {a.evidence_uz.map((t, i) => (
              <li key={i}>{text(t)}</li>
            ))}
          </ul>
        </div>
      )}
      {a.checks_uz.length > 0 && (
        <div className="min-w-0">
          <h3 className="mb-1 font-semibold text-ink">{tr("Nimani tekshirish kerak")}</h3>
          <ul className="list-disc space-y-1 pl-4 text-ink-2" lang="uz">
            {a.checks_uz.map((t, i) => (
              <li key={i}>{text(t)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function RegistryLine({ a }: { a: LotAgent }) {
  if (a.registry_link)
    return (
      <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] text-ink-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-[#e3f6ee] px-2 py-[3px] text-[12px] font-semibold text-[#11734c]">
          <IconLink size={12} /> {tr("Reestr bog‘lanishi")}
        </span>
        <StrengthBadge strength="kuchli" />
        <span lang="uz">{a.registry_hits_uz.join(", ")}</span>
        <span className="text-muted">· {tr("reestr tekshirilgan")}: {when(a.registry_evaluated_at)}</span>
      </p>
    );
  if (a.registry_note_uz) return <p className="text-[13px] text-[#8a5300]">{a.registry_note_uz}</p>;
  if (a.registry_evaluated_at)
    return (
      <p className="text-[13px] text-muted">
        {tr("Reestr tekshirildi, bog‘lanish topilmadi")} · {when(a.registry_evaluated_at)}
      </p>
    );
  return null;
}

/** Panel for a lot that exists in our data and was also checked by the agent. */
export function AgentPanel({ d }: { d: LotDetail }) {
  const a = d.agent;
  if (!a) return null;
  const rec = a.status === "agent_recommended";
  const raised = d.score_ours !== undefined && d.score !== undefined && d.score > d.score_ours;
  return (
    <GlassCard className="flex flex-col gap-3 border-l-4 !border-l-[#7c5cf0] px-5 py-4 sm:px-6" aria-labelledby="agent-panel-title">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="agent-panel-title" className="flex flex-wrap items-center gap-2 font-display text-[17px] font-extrabold text-ink">
            <span className="grid size-8 place-items-center rounded-full bg-[#efe9ff] text-[#4b2fb8]">
              <AgentGlyph size={16} />
            </span>
            {rec ? tr("Agent: tekshirishga arziydi") : tr("Agent bu lotni tekshirdi")}
          </h2>
          <p className="mt-1 text-[12.5px] text-muted">
            {a.credit || "Risk AI agent: NeoTech"} · {tr("tekshirilgan")}: {when(a.processed_at)}
            {a.mode === "replay" && <> · {tr("qayta o‘ynatish rejimi")}</>}
          </p>
        </div>
        <div className="shrink-0 text-[12.5px] leading-tight text-muted sm:text-right">
          {raised ? (
            <span>
              {tr("Ball")}: {tr("bizning signallar")} <b className="tabular text-ink">{d.score_ours}</b> → {tr("agent bilan")} <b className="font-display text-[17px] tabular text-ink">{d.score}</b>
            </span>
          ) : (
            <span>
              {tr("agent balli")} <b className="tabular text-ink">{a.agent_score ?? "—"}</b>
            </span>
          )}
        </div>
      </div>
      <RegistryLine a={a} />
      <AgentSignals a={a} />
      <Lists a={a} />
      <SourceLinks urls={a.source_urls} />
      <p className="text-[12px] text-muted">{tr("Agent signallari bizning og‘irliklar bilan qayta hisoblangan; navbatdagi ball bilan bir xil.")}</p>
    </GlassCard>
  );
}

/** Full view for a lot that is not in our data: everything comes from the agent's case. */
export function AgentOnlyLot({ d }: { d: LotDetail }) {
  const a = d.agent;
  const masked = useMask();
  const text = useAgentText();
  const region = regionMeta(d.region)?.full ?? d.region_name ?? tr("Viloyat aniqlanmagan");
  const title = clean(d.title) || `Lot ${d.lot_id}`;
  return (
    <div className="flex flex-col gap-5">
      <p className="-mb-3 text-right text-[12px] text-muted">{tr("Prototip — natijalar xavf signali, ayblov emas")}</p>
      <GlassCard className="relative p-4 sm:p-6 lg:p-7">
        <Link to="/navbat" className="mb-3 inline-flex items-center gap-1.5 rounded-lg text-[14px] font-semibold text-primary hover:underline">
          <IconArrowLeft size={16} /> {tr("Navbat")}
        </Link>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-4 lg:gap-x-8">
          <div className="hidden sm:block">
            <RiskRing score={d.score ?? 0} size={120} stroke={11} />
          </div>
          <div className="sm:hidden">
            <RiskRing score={d.score ?? 0} size={72} stroke={7} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {a && <AgentLotChip a={a} found />}
              <span className="text-[12.5px] font-semibold uppercase tracking-wide text-muted">Lot {d.lot_id}</span>
            </div>
            <h1 className="mt-1.5 line-clamp-3 break-words font-display text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-ink sm:text-[28px]" title={title} lang={isCyrillic(title) ? "uz-Cyrl" : "uz"}>
              {title}
            </h1>
            {d.customer && (
              <div className="mt-2 flex items-center gap-2 text-[15px] text-ink-2">
                <IconBuilding size={18} className="shrink-0 text-muted" />
                <span className="line-clamp-2" lang="uz">
                  {clean(d.customer)}
                </span>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-ink-2">
              <span className="flex items-center gap-1.5">
                <IconPin size={16} className="text-muted" /> {region}
              </span>
              <span className="flex items-center gap-1.5">
                <IconCoins size={16} className="text-muted" />
                <b className="tabular text-ink">{d.amount_som ? `${fmtInt(d.amount_som)} so‘m` : "—"}</b>
              </span>
              {d.protocol_date && (
                <span className="flex items-center gap-1.5">
                  <IconCalendar size={16} className="text-muted" /> <span className="tabular">{fmtDateDots(d.protocol_date)}</span>
                </span>
              )}
              {!!d.n_participants && (
                <span className="flex items-center gap-1.5">
                  <IconUsers size={16} className="text-muted" /> {d.n_participants} {tr("ishtirokchi")}
                </span>
              )}
              {d.lot_url && (
                <a href={d.lot_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[13.5px] font-semibold text-primary hover:underline">
                  {tr("Portalda")} <IconExternal size={14} />
                </a>
              )}
            </div>
            {a && (a.winner_stir || a.reserve_stir) && (
              <div className="mt-2 flex flex-wrap gap-x-4 text-[13px] text-muted">
                {a.winner_stir && (
                  <span>
                    {tr("G‘olib")}: <b className="text-ink-2">{masked ? "Firma A" : `STIR ${a.winner_stir}`}</b>
                  </span>
                )}
                {a.reserve_stir && (
                  <span>
                    {tr("2-o‘rin")}: <b className="text-ink-2">{masked ? "Firma B" : `STIR ${a.reserve_stir}`}</b>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </GlassCard>

      <div className="glass flex items-start gap-3 !rounded-[18px] px-5 py-3.5 text-[14px] text-ink-2">
        <IconInfo size={18} className="mt-0.5 shrink-0 text-primary" />
        <p>
          {tr("Bu lot bizning ma’lumotlar to‘plamida yo‘q: uni avtomatik agent topgan.")} {tr("Ball agent signallaridan bizning qoida bilan hisoblangan")} ({tr("agent balli")} {a?.agent_score ?? "—"}).{" "}
          {tr("Tekshirilgan")}: {when(d.processed_at ?? a?.processed_at)}
          {a?.mode === "replay" && <> · {tr("qayta o‘ynatish rejimi")}</>}
        </p>
      </div>

      {a ? (
        <>
          <GlassCard className="flex flex-col gap-3 px-5 py-4 sm:px-6">
            <h2 className="font-display text-[17px] font-extrabold text-ink">{tr("Agent signallari")}</h2>
            <RegistryLine a={a} />
            <AgentSignals a={a} />
          </GlassCard>
          {(a.evidence_uz.length > 0 || a.checks_uz.length > 0) && (
            <GlassCard className="px-5 py-4 sm:px-6">
              <Lists a={a} />
            </GlassCard>
          )}
          {a.source_urls.length > 0 && (
            <GlassCard className="flex flex-col gap-2 px-5 py-4 sm:px-6">
              <h2 className="font-display text-[16px] font-bold text-ink">{tr("Manbalar")}</h2>
              <SourceLinks urls={a.source_urls} />
            </GlassCard>
          )}
        </>
      ) : null}

      <p className="text-[12.5px] leading-relaxed text-muted">
        {text(d.disclaimer)} {a?.credit || d.credit || "Risk AI agent: NeoTech"}.{" "}
        <Link to="/agent" className="font-semibold text-primary hover:underline">
          {tr("Agent jurnali")}
        </Link>
      </p>
    </div>
  );
}
