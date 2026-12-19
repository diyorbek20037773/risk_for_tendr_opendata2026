import { useEffect, useRef, useState } from "react";
import { maskText, useMask } from "../../lib/mask";
import { useReducedMotion } from "../../lib/useAsync";
import { tr } from "../../lib/i18n";
import { cx } from "../ui";
import { getAgentReplay, type AgentEvent } from "./riskApi";

/* Compact replay of REAL agent_feed events, step by step, under the data-flow schema. */

const STEPS: { step: AgentEvent["step"]; label: string }[] = [
  { step: "watch", label: "kuzatish" },
  { step: "read", label: "bayonnoma" },
  { step: "lookup", label: "reestr" },
  { step: "compare", label: "solishtirish" },
  { step: "score", label: "ball" },
  { step: "queue", label: "navbat" },
];

export function AgentTicker() {
  const reduced = useReducedMotion();
  useMask();
  const [events, setEvents] = useState<AgentEvent[] | null>(null);
  const [err, setErr] = useState(false);
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    getAgentReplay()
      .then((e) => alive && setEvents(e.filter((x) => x.lot)))
      .catch(() => alive && setErr(true));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const auto = playing && visible && !reduced && !!events?.length;
  useEffect(() => {
    if (!auto || !events) return;
    const t = window.setInterval(() => setI((x) => (x + 1) % events.length), 1700);
    return () => window.clearInterval(t);
  }, [auto, events]);

  const ev = events?.[i];
  return (
    <div ref={ref} className="rounded-[16px] border border-white/90 bg-white/60 px-4 py-2.5 sm:px-5" aria-label={tr("Avtomatik agent")}>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
        <div className="flex shrink-0 items-center gap-2 text-[12.5px] font-semibold text-ink-2">
          <span className="relative flex h-2.5 w-2.5">
            {auto && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#4ade80] opacity-60" />}
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: auto ? "#22c55e" : "#94a3b8" }} />
          </span>
          {tr("Avtomatik agent · qayta o‘ynatish (keshdagi lotlar)")}
        </div>
        <ol className="flex flex-wrap gap-1" aria-hidden>
          {STEPS.map((s) => (
            <li
              key={s.step}
              className={cx(
                "rounded-md px-1.5 py-0.5 text-[11.5px] font-bold transition-colors duration-300",
                ev?.step === s.step ? "bg-primary text-white" : "bg-[#eef1f7] text-faint",
              )}
            >
              {tr(s.label)}
            </li>
          ))}
        </ol>
        <div className="min-w-0 flex-1 text-[13.5px] text-ink" aria-live="polite" lang="uz">
          {err ? (
            <span className="text-muted">{tr("Agent jurnali hozir mavjud emas.")}</span>
          ) : !events ? (
            <span className="skeleton inline-block h-4 w-56 align-middle" />
          ) : ev ? (
            <span className="block truncate">
              <span className="mr-2 text-[12px] font-semibold text-faint tabular">№{(ev.lot ?? "").slice(-6)}</span>
              <span className={ev.status === "ok" ? "" : "text-muted"}>{maskText(ev.message_uz)}</span>
            </span>
          ) : (
            <span className="text-muted">{tr("Agent hali hech narsa yozmagan.")}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!!events?.length && !reduced && (
            <button type="button" onClick={() => setPlaying((p) => !p)} className="h-8 rounded-lg bg-white px-3 text-[12.5px] font-semibold text-ink-2 shadow-sm hover:text-primary" aria-pressed={!playing}>
              {playing ? tr("To‘xtatish") : tr("Davom etish")}
            </button>
          )}
          {!!events?.length && (
            <button type="button" onClick={() => setI((x) => (x + 1) % events.length)} className="h-8 rounded-lg bg-white px-3 text-[12.5px] font-semibold text-ink-2 shadow-sm hover:text-primary">
              {tr("Keyingi qadam")}
            </button>
          )}
          <span className="ml-1 text-[11.5px] font-semibold text-faint">{tr("Risk AI agent: NeoTech")}</span>
        </div>
      </div>
    </div>
  );
}
