import type { LotDetail } from "../../types";
import { uz } from "../../lib/format";
import { maskText } from "../../lib/mask";
import { cx, GlassCard } from "../ui";
import { IconDoc } from "../Icons";
import { tr } from "../../lib/i18n";

/** Inspector-only "Talablar tahlili" block from NeoTech's requirements-analysis agent (lot detail `requirements`). */
export type ReqFinding = {
  source?: string | null;
  requirement_text_uz?: string | null;
  indicator_no?: number | null;
  vm653?: string | null;
  severity?: string | null;
  finding_uz?: string | null;
  check_uz?: string | null;
};
export type LotRequirements = {
  status?: string;
  n_findings?: number;
  max_severity?: string | null;
  tz_status?: string | null;
  n_requirements?: number | null;
  n_criteria?: number | null;
  credit?: string;
  findings?: ReqFinding[];
};

const SEV: Record<string, { label: string; bg: string; ink: string }> = {
  yuqori: { label: "yuqori", bg: "#feeceb", ink: "#b2392b" },
  orta: { label: "o‘rta", bg: "#fff4d6", ink: "#8a5a00" },
  past: { label: "past", bg: "#eef1f7", ink: "#4b5878" },
};
const sevKey = (s?: string | null) => (s ?? "").toLowerCase().replace(/['‘’ʻʼ`]/g, "");

/** tz_status shown only when the spec could not be read as text (OCR) or is missing. */
function tzNote(s?: string | null): string | null {
  if (!s) return null;
  const k = sevKey(s);
  if (k.includes("ocr") || k.includes("skaner")) return "Texnik topshiriq skaner (OCR kerak) — matni to‘liq o‘qilmagan.";
  if (k === "yoq" || k.includes("missing")) return "Texnik topshiriq topilmadi — faqat e’lon talablari tahlil qilindi.";
  return null;
}

export function RequirementsPanel({ d }: { d: LotDetail }) {
  const req = (d as LotDetail & { requirements?: LotRequirements | null }).requirements;
  if (!req) return null; // the lot was not analysed: no panel
  const list = req.findings ?? [];
  const note = tzNote(req.tz_status);
  return (
    <GlassCard className="flex flex-col gap-3 px-4 py-4 sm:px-6" aria-labelledby="req-title">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="grid size-9 place-items-center rounded-xl bg-[#eef3ff] text-primary">
          <IconDoc size={18} />
        </span>
        <h2 id="req-title" className="font-display text-[17px] font-extrabold text-ink">
          {tr("Talablar tahlili")}
        </h2>
        <span className="rounded-full bg-[#efe9ff] px-2.5 py-0.5 text-[12px] font-semibold text-[#4b2fb8]">{req.credit || "NeoTech agenti"}</span>
      </div>
      {note && <p className="text-[12.5px] text-muted">{tr(note)}</p>}
      {list.length === 0 ? (
        <p className="text-[13.5px] text-muted">{tr("Talablar tekshirildi — signal yo‘q")}</p>
      ) : (
        <>
          <p className="text-[13px] text-ink-2">
            {list.length} ta talabda belgi — {tr("tekshirish tavsiya etiladi")}.
          </p>
          <ul className="flex flex-col gap-2.5">
            {list.map((f, i) => {
              const s = SEV[sevKey(f.severity)] ?? SEV.past;
              return (
                <li key={i} className="rounded-2xl bg-white/70 px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full px-2 py-0.5 text-[11.5px] font-bold" style={{ background: s.bg, color: s.ink }}>
                      {tr(s.label)}
                    </span>
                    {f.indicator_no != null && (
                      <span className="rounded-full border border-[#d7e3ff] bg-[#eef3ff] px-2 py-0.5 text-[11.5px] font-semibold text-[#1d47b8]" title={f.vm653 ?? undefined}>
                        VM-653 №{f.indicator_no}
                      </span>
                    )}
                    {f.source && <span className="text-[11.5px] text-muted">{f.source}</span>}
                  </div>
                  {f.finding_uz && (
                    <p className="mt-1.5 text-[14px] font-bold leading-snug text-ink" lang="uz">
                      {maskText(uz(f.finding_uz))}
                    </p>
                  )}
                  {f.requirement_text_uz && (
                    <blockquote className={cx("mt-1.5 break-words border-l-[3px] border-[#c7d6f5] pl-2.5 text-[12.5px] italic leading-snug text-ink-2")}>
                      “{maskText(f.requirement_text_uz)}”
                    </blockquote>
                  )}
                  {f.check_uz && (
                    <p className="mt-1.5 text-[13px] leading-snug text-ink-2" lang="uz">
                      <b className="text-ink">{tr("Tekshirish")}:</b> {maskText(uz(f.check_uz))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </GlassCard>
  );
}
