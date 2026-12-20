import type { Registry, RegistryFirm, RegistryMatch } from "../../types";
import { fmtDateDots, uz } from "../../lib/format";
import { tr } from "../../lib/i18n";
import { getMask, maskName, maskText } from "../../lib/mask";
import { cx, StrengthBadge } from "../ui";
import { registryRows } from "../../lib/evidence";
import { IconBuilding } from "../Icons";

/** Rows compared side by side (5 core fields). Person names are never shown. */
const ROWS: { field: RegistryMatch["field"]; label: string; value: (f: RegistryFirm) => string | null }[] = [
  { field: "founder", label: "Ta’sischi", value: () => null },
  { field: "director", label: "Direktor", value: () => null },
  { field: "address", label: "Manzil", value: (f) => f.address ?? null },
  { field: "phone", label: "Telefon", value: () => null },
  { field: "reg_period", label: "Ro‘yxatdan o‘tgan sana", value: (f) => (f.reg_date ? fmtDateDots(f.reg_date) : null) },
];

function cellText(row: (typeof ROWS)[number], f: RegistryFirm, m?: RegistryMatch) {
  const v = row.value(f);
  if (v) return v;
  // personal data: only the fact of a match is shown
  if (!m) return "—";
  if (!m.match) return tr("boshqa");
  if (m.field === "phone") return tr("bir raqam");
  if (m.field === "email") return tr("bir manzil");
  return tr("bir shaxs");
}

/**
 * G'olib vs Zahira from the open registry (orginfo.uz).
 * Inspector only: Bog'liqlik (link) signals are never shown to the commission role (API strips `registry` there).
 */
export function RegistryCompare({ registry, mode, strength }: { registry: Registry | null | undefined; mode: "inspector" | "facts"; strength?: boolean }) {
  if (!registry || !registry.winner || !registry.reserve)
    return mode === "inspector" ? <p className="px-1 text-[13.5px] text-muted">{tr("Reyestr tekshiruvi: ma’lumot hali yo‘q")}</p> : null;
  const byField = registryRows(registry) as Map<string, RegistryMatch>;
  const matched = ROWS.filter((r) => byField.get(r.field)?.match).length;
  const extra = registry.matches.filter((m) => m.match && !ROWS.some((r) => r.field === m.field) && !byField.has(m.field));
  const insp = mode === "inspector";
  // mobile: matched fields first
  const ordered = [...ROWS].sort((a, b) => Number(!!byField.get(b.field)?.match) - Number(!!byField.get(a.field)?.match));

  const firmCard = (f: RegistryFirm, side: "l" | "r") => (
    <div className="glass min-w-0 !rounded-[18px] p-4">
      <div className="flex items-start gap-2.5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-white bg-gradient-to-b from-white to-[#e4ecff] text-primary">
          <IconBuilding size={20} />
        </span>
        <div className="min-w-0">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">{tr(f.label)}</div>
          <div className="truncate font-display text-[15px] font-bold text-ink" title={f.name ? maskName(f.name) : undefined} lang="uz">
            {f.name ? maskName(f.name) : <span className="font-semibold text-muted">{tr("nomi bizning ma’lumotda yo‘q")}</span>}
          </div>
          <div className="text-[12.5px] text-muted tabular">
            STIR {getMask() ? "•••" : f.stir ?? "—"}
            {f.status ? ` · ${f.status}` : ""}
          </div>
        </div>
      </div>
      <dl className="mt-3 flex flex-col gap-1.5">
        {ROWS.map((r) => {
          const m = byField.get(r.field);
          const hit = !!m?.match;
          return (
            <div
              key={r.field}
              className={cx(
                "relative grid min-h-[44px] grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 rounded-xl px-3 py-1.5 text-[13.5px]",
                hit ? (insp ? "bg-[#fff1e3] ring-1 ring-[#f7c89a]" : "bg-[#eef3ff] ring-1 ring-[#cfdcff]") : "bg-white/50 text-muted",
              )}
            >
              <dt className={cx("text-[12.5px]", hit ? "font-semibold text-ink-2" : "")}>{tr(r.label)}</dt>
              <dd className={cx("truncate", hit ? "font-semibold text-ink" : "")} lang="uz" title={cellText(r, f, m)}>
                {cellText(r, f, m)}
              </dd>
              {hit && side === "l" && (
                <span
                  className={cx(
                    "absolute -right-[22px] top-1/2 z-10 hidden size-7 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-[15px] font-extrabold text-white shadow md:grid",
                    insp ? "bg-[#f79009]" : "bg-primary",
                  )}
                  aria-hidden
                >
                  =
                </span>
              )}
            </div>
          );
        })}
      </dl>
    </div>
  );

  return (
    <section aria-labelledby="reg-title" className="glass !rounded-[22px] p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="reg-title" className="font-display text-[18px] font-bold text-ink">
          {insp ? tr("Reyestr solishtiruvi: g‘olib va 2-o‘rindagi firma") : tr("Ochiq reyestr ma’lumotlari")}
        </h2>
        <span className={cx("rounded-full px-2.5 py-0.5 text-[13px] font-bold", insp && matched > 0 ? "bg-[#fff1e3] text-[#9a4c00]" : "bg-[#eef3ff] text-[#1d47b8]")}>
          {matched}/5 {tr("maydon mos")}
        </span>
        {insp && matched >= 2 && <span className="rounded-full bg-[#feeceb] px-2.5 py-0.5 text-[13px] font-bold text-[#b2392b]">{tr("tekshiruvga tavsiya")}</span>}
        {insp && strength && <StrengthBadge strength="kuchli" />}
      </div>

      {/* desktop: two aligned cards */}
      <div className="mt-4 hidden grid-cols-2 gap-11 md:grid">
        {firmCard(registry.winner, "l")}
        {firmCard(registry.reserve, "r")}
      </div>

      {/* mobile: stacked, matched fields first */}
      <div className="mt-4 flex flex-col gap-2 md:hidden">
        {ordered.map((r) => {
          const m = byField.get(r.field);
          const hit = !!m?.match;
          return (
            <div key={r.field} className={cx("rounded-xl px-3 py-2 text-[13.5px]", hit ? (insp ? "bg-[#fff1e3] ring-1 ring-[#f7c89a]" : "bg-[#eef3ff] ring-1 ring-[#cfdcff]") : "bg-white/50 text-muted")}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{tr(r.label)}</span>
                <span className="text-[12px] font-bold">{hit ? tr("mos") : tr("mos emas")}</span>
              </div>
              <div className="mt-0.5 grid grid-cols-2 gap-2 text-[12.5px]" lang="uz">
                <span className="truncate">
                  {tr("G‘olib")}: {cellText(r, registry.winner, m)}
                </span>
                <span className="truncate">
                  {tr("2-o‘rin")}: {cellText(r, registry.reserve, m)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {(registry.matches.some((m) => m.match && m.detail_uz) || extra.length > 0) && (
        <ul className="mt-3 flex flex-col gap-1 text-[13.5px] text-ink-2" lang="uz">
          {registry.matches
            .filter((m) => m.match && m.detail_uz)
            .map((m) => (
              <li key={m.field} className="flex gap-2">
                <span className={cx("mt-1.5 size-1.5 shrink-0 rounded-full", insp ? "bg-[#f79009]" : "bg-primary")} aria-hidden />
                {maskText(uz(m.detail_uz))}
              </li>
            ))}
        </ul>
      )}

      <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[12px] font-semibold text-muted">
        {registry.source} · {fmtDateDots(registry.checked_at)}
      </p>
    </section>
  );
}
