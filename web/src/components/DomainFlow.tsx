// "Qanday ishlaydi" — the domain view of the pipeline, drawn in the same node-and-wire style as ArchitectureFlow,
// but minimal: data -> pair -> checks (api/points.py groups A-D) -> score -> traffic light. Rules mirror api/points.py.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { tr } from "../lib/i18n";
import { useReducedMotion } from "../lib/useAsync";

const C = { src: "#5fb0ff", agent: "#ff6fb1", narx: "#f5b544", ishtirok: "#5fb0ff", vaqt: "#b18aff", reg: "#3fd0c9", vm: "#ff9f5a", net: "#7c9cff", score: "#c3a6ff", red: "#F61718", yellow: "#F7F700", green: "#22C55E", use: "#9fb3c8" };

const I = {
  doc: "M7 3h7l5 5v13H7zM14 3v5h5",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  reg: "M4 21V8l8-5 8 5v13M9 21v-6h6v6",
  bot: "M8 8h8a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3zM12 4v4M9.5 13h.01M14.5 13h.01",
  coin: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9.5c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .9-3 2s1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2c-1.3 0-2.4-.5-3-1.5M12 6v12",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  rule: "M9 11l2 2 4-4M5 4h14v16H5z",
  net: "M12 5a2 2 0 1 0 0-.01M5 19a2 2 0 1 0 0-.01M19 19a2 2 0 1 0 0-.01M12 7l-6 10M12 7l6 10M7 19h10",
  sum: "M18 5H6l6 7-6 7h12",
  alert: "M12 3 2 20h20zM12 10v4M12 17h.01",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  shield: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
};

type NodeDef = { id: string; icon: keyof typeof I; title: string; sub: string; color: string; badge?: string; solid?: boolean };
type Edge = [string, string, string];

const COLS: { key: string; title: string; nodes: NodeDef[] }[] = [
  {
    key: "src",
    title: "Ma\u2019lumot",
    nodes: [
      { id: "etender", icon: "doc", title: "etender bayonnoma", sub: "takliflar \u00b7 vaqt \u00b7 chetlatish", color: C.src, badge: "1 425" },
      { id: "portal", icon: "grid", title: "etender bitimlari", sub: "lot \u00b7 buyurtmachi \u00b7 narx", color: C.src, badge: "86 851" },
      { id: "orginfo", icon: "reg", title: "orginfo reestri", sub: "ta\u2019sischi \u00b7 rahbar \u00b7 aloqa", color: C.src, badge: "02.12" },
      { id: "agent", icon: "bot", title: "NeoTech agenti", sub: "jonli \u00b7 har 5 daqiqa", color: C.agent, badge: "live" },
    ],
  },
  {
    key: "check",
    title: "Tahlil",
    nodes: [
      { id: "narx", icon: "coin", title: "Narx", sub: "tushmagan \u00b7 bezak taklif", color: C.narx },
      { id: "ishtirok", icon: "users", title: "Ishtirok", sub: "\u22642 firma \u00b7 doimiy 2-o\u2018rin", color: C.ishtirok },
      { id: "vaqt", icon: "clock", title: "Vaqt", sub: "takliflar bir paytda", color: C.vaqt },
      { id: "reg", icon: "link", title: "Reestr bog\u2018liqligi", sub: "ta\u2019sischi \u00b7 telefon \u00b7 manzil", color: C.reg },
      { id: "vm", icon: "rule", title: "VM-653 talablari", sub: "raqobatni cheklovchi shartlar", color: C.vm, badge: "25" },
      { id: "net", icon: "net", title: "Tarmoq", sub: "takroriy juftlik \u00b7 rotatsiya", color: C.net },
    ],
  },
  { key: "score", title: "Baholash", nodes: [{ id: "score", icon: "sum", title: "0\u2013100 ball", sub: "topilmalar og\u2018irligi", color: C.score, badge: "dalil bilan" }] },
  {
    key: "out",
    title: "Natija",
    nodes: [
      { id: "red", icon: "alert", title: "Ko\u2018rish kerak", sub: "\u2265 40", color: C.red, solid: true },
      { id: "yellow", icon: "list", title: "Navbatda", sub: "25\u201339", color: C.yellow, solid: true },
      { id: "green", icon: "eye", title: "Kuzatuv", sub: "< 25", color: C.green, solid: true },
    ],
  },
  {
    key: "use",
    title: "Kim ishlatadi",
    nodes: [
      { id: "cab", icon: "shield", title: "3 ta idora kabineti", sub: "qo\u2018mita \u00b7 agentlik \u00b7 komissiya", color: C.use },
      { id: "public", icon: "globe", title: "Fuqaro sahifasi", sub: "ochiq \u00b7 YTT niqoblangan", color: C.use },
    ],
  },
];

const EDGES: Edge[] = [
  ["etender", "narx", C.narx],
  ["etender", "ishtirok", C.ishtirok],
  ["etender", "vaqt", C.vaqt],
  ["etender", "net", C.net],
  ["portal", "ishtirok", C.ishtirok],
  ["portal", "vm", C.vm],
  ["orginfo", "reg", C.reg],
  ["agent", "reg", C.agent],
  ...(["narx", "ishtirok", "vaqt", "reg", "vm", "net"].map((k) => [k, "score", C.score]) as Edge[]),
  ["score", "red", C.red],
  ["score", "yellow", C.yellow],
  ["score", "green", C.green],
  ["red", "cab", C.use],
  ["yellow", "cab", C.use],
  ["green", "cab", C.use],
  ["red", "public", C.use],
];

function Glyph({ d, color }: { d: string; color: string }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--surface-border)] bg-[var(--surface-soft)]" style={{ color }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={d} />
      </svg>
    </span>
  );
}

function Node({ n, setRef }: { n: NodeDef; setRef: (id: string, el: HTMLDivElement | null) => void }) {
  return (
    <div
      ref={(el) => setRef(n.id, el)}
      className="relative flex items-center gap-2.5 rounded-xl border bg-[var(--surface-strong)] px-2.5 py-2"
      style={{ borderColor: n.color, boxShadow: `0 0 0 1px ${n.color}33, 0 0 18px -6px ${n.color}88` }}
    >
      {n.badge && (
        <span className="absolute -top-2 right-2 rounded-full px-1.5 py-[1px] font-mono text-[10px] font-bold text-[#06121f]" style={{ background: n.color }}>
          {n.badge}
        </span>
      )}
      <Glyph d={I[n.icon]} color={n.color} />
      <div className="min-w-0">
        <div className="truncate text-[13.5px] font-bold leading-tight text-ink">{tr(n.title)}</div>
        <div className="truncate font-mono text-[11px] text-muted">{tr(n.sub)}</div>
      </div>
      {n.solid && <span aria-hidden className="ml-auto size-2.5 shrink-0 rounded-full" style={{ background: n.color, boxShadow: `0 0 10px ${n.color}` }} />}
    </div>
  );
}

/** Wires between node right/left edges, recomputed on resize; hidden on narrow screens (columns stack). */
function useWires(box: React.RefObject<HTMLDivElement | null>, refs: React.RefObject<Map<string, HTMLDivElement>>) {
  const [paths, setPaths] = useState<{ d: string; color: string; key: string }[]>([]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const calc = () => {
      const b = el.getBoundingClientRect();
      if (b.width < 1100) return setPaths([]);
      const out: { d: string; color: string; key: string }[] = [];
      for (const [from, to, color] of EDGES) {
        const a = refs.current.get(from)?.getBoundingClientRect();
        const z = refs.current.get(to)?.getBoundingClientRect();
        if (!a || !z) continue;
        const x1 = a.right - b.left, y1 = a.top + a.height / 2 - b.top;
        const x2 = z.left - b.left, y2 = z.top + z.height / 2 - b.top;
        const mx = (x1 + x2) / 2;
        out.push({ d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`, color, key: `${from}-${to}` });
      }
      setPaths(out);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, refs]);
  return paths;
}

function ColBox({ title, n, children }: { title: string; n: number; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="mb-2 px-1 font-mono text-[11px] font-bold tracking-[0.14em] text-muted">
        0{n} · {tr(title).toUpperCase()}
      </div>
      <div className="flex flex-1 flex-col justify-center gap-3">{children}</div>
    </div>
  );
}

export function DomainFlow({ planned }: { planned: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const refs = useRef(new Map<string, HTMLDivElement>());
  const reduced = useReducedMotion();
  const setRef = (id: string, el: HTMLDivElement | null) => {
    if (el) refs.current.set(id, el);
    else refs.current.delete(id);
  };
  const paths = useWires(box, refs);
  return (
    <div className="mt-4 flex flex-col gap-3">
      <div
        ref={box}
        className="relative rounded-2xl border border-[var(--surface-border)] p-4"
        style={{ backgroundImage: "radial-gradient(var(--grid) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
      >
        <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
          {paths.map((p) => (
            <g key={p.key}>
              <path d={p.d} fill="none" stroke={p.color} strokeOpacity=".18" strokeWidth="5" />
              <path d={p.d} fill="none" stroke={p.color} strokeOpacity=".85" strokeWidth="1.5" strokeDasharray="5 6" className={reduced ? undefined : "map-dash"} />
            </g>
          ))}
        </svg>
        <div className="relative grid grid-cols-1 gap-5 min-[1100px]:grid-cols-[1.15fr_1.15fr_0.95fr_0.85fr_1.05fr] min-[1100px]:gap-10">
          {COLS.map((c, i) => (
            <ColBox key={c.key} title={c.title} n={i + 1}>
              {c.nodes.map((n) => (
                <Node key={n.id} n={n} setRef={setRef} />
              ))}
            </ColBox>
          ))}
        </div>
      </div>
      <p className="px-1 text-[12.5px] text-ink-2">
        {tr("Bitta lot bir nechta tomondan tekshiriladi; har topilma og\u2018irligi bilan ballga qo\u2018shiladi. Lot sahifasida qaysi signal nechadan ball bergani ko\u2018rsatiladi. Signal, ayblov emas.")}
      </p>
      {planned.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11.5px] font-bold tracking-[0.08em] text-muted">{tr("KELAJAKDA ULANADIGAN MANBALAR")}</span>
          {planned.map((name) => (
            <span key={name} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[var(--surface-border)] px-2.5 py-1 text-[12px] font-medium text-ink-2">
              {tr(name)} <span className="rounded-full bg-[var(--surface-soft)] px-1.5 text-[10.5px] font-semibold text-muted">{tr("rejada")}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
