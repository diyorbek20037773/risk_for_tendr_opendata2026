// "Qarindoshlik tekshiruvi": komissiya a'zolari / mas'ul shaxslar va ishtirokchilarning rahbar-ta'sischilari
// F.I.Sh. bo'yicha ehtimoliy qarindoshlik (familiya + otasining ismi). Hammasi brauzerda: ismlar serverga
// yuborilmaydi va hech qayerda saqlanmaydi (localStorage ham yo'q).
import { useId, useMemo, useState } from "react";
import { checkLists, KIN_CHECK, KIN_LEGAL, unparsed, type KinLevel, type KinPair } from "../lib/kinship";
import { tr } from "../lib/i18n";
import { cx, GlassCard } from "./ui";

// Namuna — o'ylab topilgan ismlar (real shaxslar emas)
const SAMPLE_A = ["Ergashev Bobur Akmal o‘g‘li", "Nazarova Malika Rustam qizi", "Тошпўлатов Бахтиёр Эркинович"];
const SAMPLE_B = [
  "ERGASHEV SARDOR AKMAL O'G'LI",
  "Toshpulatov Anvar Baxtiyor o'g'li",
  "Rustamov Jamshid Toir o'g'li",
  "Rustamova Nilufar Toir qizi",
  "Yo‘ldoshev Ilhom Karim o‘g‘li",
];

const LEVEL: Record<KinLevel, { label: string; cls: string }> = {
  high: { label: "Yuqori ehtimol", cls: "bg-coral/15 text-coral" },
  medium: { label: "O‘rta ehtimol", cls: "bg-risk-mid-soft text-risk-mid-ink" },
  low: { label: "Past ehtimol", cls: "bg-slate-100 text-slate-600" },
};

const lines = (s: string) => s.split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean);

export function KinshipCheck({ who }: { who: "agency" | "commission" }) {
  const idA = useId();
  const idB = useId();
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [res, setRes] = useState<KinPair[] | null>(null);
  const [bad, setBad] = useState<string[]>([]);
  const [open, setOpen] = useState(who === "commission");

  const nA = useMemo(() => lines(a).length, [a]);
  const nB = useMemo(() => lines(b).length, [b]);

  const run = () => {
    setRes(checkLists(lines(a), lines(b)));
    setBad(unparsed([...lines(a), ...lines(b)]));
  };
  const fill = () => {
    setA(SAMPLE_A.join("\n"));
    setB(SAMPLE_B.join("\n"));
    setRes(null);
    setBad([]);
  };
  const clear = () => {
    setA("");
    setB("");
    setRes(null);
    setBad([]);
  };

  const labelA = who === "commission" ? "Komissiya a’zolari va buyurtmachining mas’ul shaxslari" : "Buyurtmachining mansabdor shaxslari / komissiya a’zolari";

  return (
    <GlassCard className="p-4 sm:p-6" id="qarindoshlik">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-start justify-between gap-3 text-left" aria-expanded={open}>
        <div>
          <h2 className="text-[18px] font-bold text-ink sm:text-[20px]">{tr("Qarindoshlik tekshiruvi (familiya va otasining ismi bo‘yicha)")}</h2>
          <p className="mt-1 text-[14px] text-muted">
            {tr("F.I.Sh.larni kiriting — tizim aka-uka, ota-bola yoki boshqa qarindosh bo‘lishi mumkin bo‘lgan juftlarni ko‘rsatadi.")}
          </p>
        </div>
        <span className="mt-1 shrink-0 rounded-lg bg-white/80 px-2.5 py-1 text-[13px] font-semibold text-primary">{open ? tr("Yopish") : tr("Ochish")}</span>
      </button>

      {open && (
        <div className="mt-4">
          <p className="mb-3 rounded-xl bg-primary-soft/50 px-3 py-2 text-[13px] text-ink">
            🔒 {tr("Ismlar serverga yuborilmaydi va saqlanmaydi — tahlil faqat brauzeringizda bajariladi.")}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label htmlFor={idA} className="mb-1 block text-[13px] font-semibold text-ink">
                {tr(labelA)} <span className="font-normal text-muted">({nA})</span>
              </label>
              <textarea
                id={idA}
                value={a}
                onChange={(e) => setA(e.target.value)}
                rows={5}
                placeholder={tr("Har qatorda bitta F.I.Sh., masalan: Karimov Anvar Baxtiyor o‘g‘li")}
                className="w-full resize-y rounded-xl border border-white/90 bg-white/80 p-3 text-[14px] outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div>
              <label htmlFor={idB} className="mb-1 block text-[13px] font-semibold text-ink">
                {tr("Ishtirokchilarning rahbarlari va ta’sischilari")} <span className="font-normal text-muted">({nB})</span>
              </label>
              <textarea
                id={idB}
                value={b}
                onChange={(e) => setB(e.target.value)}
                rows={5}
                placeholder={tr("Har qatorda bitta F.I.Sh. (takliflar va reestrdan)")}
                className="w-full resize-y rounded-xl border border-white/90 bg-white/80 p-3 text-[14px] outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={run}
              disabled={nA + nB < 2}
              className="h-10 rounded-xl bg-primary px-4 text-[14px] font-semibold text-white disabled:opacity-50"
            >
              {tr("Tekshirish")}
            </button>
            <button type="button" onClick={fill} className="h-10 rounded-xl bg-white/85 px-4 text-[14px] font-semibold text-primary">
              {tr("Namuna bilan to‘ldirish")}
            </button>
            <button type="button" onClick={clear} className="h-10 rounded-xl bg-white/60 px-4 text-[14px] font-semibold text-muted">
              {tr("Tozalash")}
            </button>
          </div>

          {res && (
            <div className="mt-4" aria-live="polite">
              {res.length === 0 ? (
                <p className="rounded-xl bg-white/70 px-3 py-3 text-[14px] text-ink">
                  {tr("Familiya yoki otasining ismi bo‘yicha qarindoshlik belgisi topilmadi.")}
                </p>
              ) : (
                <>
                  <p className="mb-2 text-[13px] text-muted">{tr("{n} ta juftlikni tekshirish tavsiya etiladi", { n: res.length })}</p>
                  <ul className="flex flex-col gap-2">
                    {res.map((p, i) => (
                      <li key={i} className="rounded-xl border border-white/90 bg-white/80 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cx("rounded-full px-2.5 py-0.5 text-[12px] font-semibold", LEVEL[p.level].cls)}>{tr(LEVEL[p.level].label)}</span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[12px] text-muted">
                            {p.scope === "cross" ? tr("Mas’ul shaxs ↔ ishtirokchi") : tr("Ishtirokchilar o‘rtasida")}
                          </span>
                        </div>
                        <p className="mt-2 text-[15px] text-ink">
                          <b>«{p.a}»</b> {tr("va")} <b>«{p.b}»</b> — <b>{tr(p.relation)}</b>
                        </p>
                        <p className="mt-1 text-[13px] text-muted">
                          {tr("Sabab")}: {p.reasons.map((r) => tr(r)).join("; ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[13px] text-ink">
                    <b>{tr("Nima tekshirish kerak:")}</b> {tr(KIN_CHECK)}
                  </p>
                </>
              )}
              {bad.length > 0 && (
                <p className="mt-2 text-[12px] text-muted">
                  {tr("F.I.Sh. tuzilmasi tanilmadi (familiya topilmadi)")}: {bad.join(", ")}
                </p>
              )}
              <p className="mt-2 text-[12px] text-muted">
                {tr("Bu ayblov emas — faqat tekshirish uchun tavsiya. Bir familiya qarindoshlikni isbotlamaydi.")} § {KIN_LEGAL}
              </p>
            </div>
          )}
        </div>
      )}
    </GlassCard>
  );
}
