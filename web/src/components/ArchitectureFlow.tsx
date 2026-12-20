import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useAsync, useElementWidth, useReducedMotion } from "../lib/useAsync";
import { tr, useLang } from "../lib/i18n";
import { getCatalog, type Catalog } from "../lib/openApi";
import { getRisks, type RisksResponse } from "./risk/riskApi";
import { cx } from "./ui";
import { IconArrowLeft, IconArrowRight, IconExternal, IconPlay, IconX } from "./Icons";

/*
 * "Arxitektura" view of Ma'lumot oqimi: where the data is taken from and where it goes, drawn as lanes
 * (Manbalar → Qayta ishlash → Saqlash → Server → Kim foydalanadi) with coloured animated flows.
 * Only what is really in this repo: pipeline/*.py, data/, api/*.py, web/. Numbers come from /api/open/catalog and
 * /api/risks (nothing hard-coded). Flow chips isolate one flow; "qadamma-qadam" walks through the scheme.
 * Motion: SMIL dashes + particles along the paths, paused off-screen; none with prefers-reduced-motion.
 */

/* ---------------- model ---------------- */
type FlowId = "deals" | "lots" | "registry" | "agent" | "open" | "geo";
type LaneId = "src" | "pipe" | "store" | "api" | "users";
type NodeId =
  | "uzex" | "icppa" | "orginfo" | "neotech" | "geo"
  | "build" | "mask" | "signals" | "vm653" | "registry" | "gpt"
  | "store"
  | "open" | "main" | "risks" | "roles" | "agent"
  | "ochiq" | "fuqaro" | "pdf" | "commission" | "agency" | "antimon";
type IconName = "globe" | "building" | "bot" | "map" | "cog" | "mask" | "pulse" | "list" | "spark" | "db" | "server" | "users" | "user" | "download" | "file" | "shield" | "scale";

const FLOW_IDS: FlowId[] = ["deals", "lots", "registry", "agent", "open", "geo"];
const FLOWS: Record<FlowId, { label: string; color: string }> = {
  deals: { label: "Bitim va bayonnoma", color: "#22d3ee" },
  lots: { label: "Lot toifasi va hudud", color: "#60a5fa" },
  registry: { label: "Reestr solishtiruvi", color: "#34d399" },
  agent: { label: "AI agent lentasi", color: "#f472b6" },
  open: { label: "Ochiq ma’lumot va AI tushuntirish", color: "#fbbf24" },
  geo: { label: "Xarita chegaralari", color: "#a78bfa" },
};

const LANES: Record<LaneId, { title: string; sub: string; color: string; dashed?: boolean }> = {
  src: { title: "Manbalar", sub: "ochiq saytlar", color: "#7aa2ff" },
  pipe: { title: "Qayta ishlash", sub: "pipeline/ · oflayn", color: "#2dd4bf", dashed: true },
  store: { title: "Saqlash", sub: "data/", color: "#f5b942" },
  api: { title: "Server", sub: "FastAPI · api/", color: "#38bdf8" },
  users: { title: "Kim foydalanadi", sub: "React ilova · web/", color: "#c084fc" },
};
const LANE_IDS: LaneId[] = ["src", "pipe", "store", "api", "users"];

interface NodeDef {
  id: NodeId;
  lane: LaneId;
  icon: IconName;
  title: string;
  /** shorter title for the phone layout */
  short?: string;
  sub: string;
  what: string;
  where: string;
  /** run once / not live */
  offline?: boolean;
  href?: string;
  files?: string[];
}

/** Translated at render time (tr); `where` is code / URLs and stays as is. */
const NODES: NodeDef[] = [
  { id: "uzex", lane: "src", icon: "globe", title: "etender.uzex.uz", sub: "Tugagan bitimlar + bayonnoma PDF", what: "Tugagan bitimlar (g‘olib, buyurtmachi, summa, holat) va bayonnomalardagi har bir taklif: narx, QQS, topshirilgan vaqt.", where: "etender.uzex.uz → data/raw, external/risk-data (NeoTech, niqoblangan)", href: "https://etender.uzex.uz" },
  { id: "icppa", lane: "src", icon: "globe", title: "xarid.icppa.uz", sub: "Lot toifasi (ENKT), viloyat, buyurtmachi", what: "Har lot qaysi soha va hududga tegishli: xarita va “egallangan buyurtmachi” belgisi shundan.", where: "xarid.icppa.uz → pipeline/build.py", href: "https://xarid.icppa.uz" },
  { id: "orginfo", lane: "src", icon: "building", title: "orginfo.uz reestri", sub: "Ta’sischi, rahbar, manzil, telefon, email", what: "G‘olib va 2-o‘rindagi firma reestrda solishtiriladi. Faqat “mos keladi / yo‘q” belgisi saqlanadi, shaxs ismlari yo‘q. Norasmiy agregator.", where: "orginfo.uz → pipeline/risk_cases.py", href: "https://orginfo.uz" },
  { id: "neotech", lane: "src", icon: "bot", title: "NeoTech “Risk” agenti", sub: "Ochiq JSON (GitHub raw), har 5 daqiqada", what: "Agentning har bir qadami va tekshirgan lotlari. Server har 5 daqiqada yuklaydi; tarmoq bo‘lmasa data/agent/ dagi nusxa ishlatiladi. Ball bizning qoida bilan qayta hisoblanadi.", where: "raw.githubusercontent.com → api/agent_feed.py" },
  { id: "geo", lane: "src", icon: "map", title: "geoBoundaries / OSM", sub: "Viloyat chegaralari (ODbL)", what: "Xarita uchun viloyat chegaralari. Brauzerga statik fayl sifatida beriladi.", where: "web/public/geo/uzb-adm1.json", href: "https://www.geoboundaries.org" },

  { id: "build", lane: "pipe", icon: "cog", title: "build.py", sub: "Birlashtirish va tozalash", what: "Bitim, lot, taklif va bayonnomalarni bitta jadvalga yig‘adi. Har bir signal faqat shu lotdan oldingi ma’lumotdan hisoblanadi.", where: "pipeline/build.py" },
  { id: "mask", lane: "pipe", icon: "mask", title: "Niqoblash", sub: "common.py · YTT → YTT-xxxxxx", what: "Yakka tadbirkorlar ismi taxallusga almashtiriladi: parquet fayllarda ochiq YTT ismi, PINFL, telefon yoki email yo‘q.", where: "pipeline/common.py" },
  { id: "signals", lane: "pipe", icon: "pulse", title: "Signallar", sub: "signals.py · 4 oila", what: "Narx, ishtirok, vaqt va bog‘liqlik oilalaridagi signallar. Og‘irliklar ekspert tomonidan qo‘yilgan va ochiq; model o‘qitilmagan.", where: "pipeline/signals.py" },
  { id: "vm653", lane: "pipe", icon: "list", title: "VM-653 indikatorlari", sub: "vm653.py · 25 indikator", what: "Har bir signal VM 653-son qaror 2-ilovasidagi xavf indikator(lar)iga bog‘lanadi.", where: "pipeline/vm653.py" },
  { id: "registry", lane: "pipe", icon: "scale", title: "Reestr solishtiruvi", sub: "risk_cases.py · g‘olib ↔ 2-o‘rin", what: "Bayonnomadagi g‘olib va zahira g‘olib reestrda solishtiriladi: bir ta’sischi, rahbar, manzil, telefon yoki email.", where: "pipeline/risk_cases.py → data/risk_cases.json" },
  { id: "gpt", lane: "pipe", icon: "spark", title: "AI tushuntirish", sub: "explain_gpt.py · bir marta", offline: true, what: "Bir marta, oflayn ishga tushiriladi: modelga faqat niqoblangan ochiq faktlar yuboriladi. Ishlayotgan sayt OpenAI’ga murojaat qilmaydi, serverda API kaliti yo‘q.", where: "pipeline/explain_gpt.py → data/explanations.json" },

  { id: "store", lane: "store", icon: "db", title: "data/", sub: "parquet + json", what: "Pipeline natijasi. Server faqat shu fayllarni o‘qiydi: tashqi saytlarga jonli so‘rov yo‘q (NeoTech lentasidan tashqari).", where: "data/*.parquet, data/*.json", files: ["lots.parquet", "bids.parquet", "signals.parquet", "groups.parquet", "risk_cases.json", "explanations.json", "meta.json"] },

  { id: "open", lane: "api", icon: "server", title: "open_data.py", sub: "/api/open/* · CSV, JSON", what: "Ochiq to‘plamlar (CC BY 4.0), fuqarolar sahifasi va AI tushuntirishlar.", where: "api/open_data.py" },
  { id: "main", lane: "api", icon: "server", title: "main.py", sub: "/api/queue, /api/lots, PDF", what: "Navbat, lot dalillari, inspektor qarori va har bir lot uchun PDF ma’lumotnoma.", where: "api/main.py, api/report.py" },
  { id: "risks", lane: "api", icon: "server", title: "risks.py", sub: "/api/risks · reestr usuli", what: "Reestr solishtiruvi natijasi: xavf kartochkasi, dalillar va “nimani tekshirish kerak”.", where: "api/risks.py" },
  { id: "roles", lane: "api", icon: "server", title: "roles.py", sub: "/api/role/* · 3 ta kabinet", what: "Har bir idoraga faqat o‘z vakolatidagi topilmalar.", where: "api/roles.py" },
  { id: "agent", lane: "api", icon: "server", title: "agent_feed.py", sub: "/api/agent/* · har 5 daqiqada", what: "NeoTech agent lentasi: shaxs ma’lumotlari olib tashlanadi, holatlar inspektor navbatiga qo‘shiladi.", where: "api/agent_feed.py" },

  { id: "ochiq", lane: "users", icon: "download", title: "Ochiq ma’lumot + API", sub: "/ochiq-malumot · CC BY 4.0", what: "Hamma yuklab oladigan to‘plamlar (CSV/JSON) va ochiq API.", where: "web/src/pages/OchiqMalumot.tsx", href: "/ochiq-malumot" },
  { id: "fuqaro", lane: "users", icon: "user", title: "Fuqaro va jurnalist", sub: "/fuqaro · oddiy tilda", what: "Tekshirishga arziydigan lotlar, oddiy tildagi AI tushuntirish va “o‘zingiz tekshiring” qadamlari.", where: "web/src/pages/Fuqaro.tsx", href: "/fuqaro" },
  { id: "pdf", lane: "users", icon: "file", title: "PDF ma’lumotnoma", sub: "report.py · har bir lot", what: "Bitta lot bo‘yicha dalillar bilan chop etiladigan ma’lumotnoma.", where: "api/report.py" },
  { id: "commission", lane: "users", icon: "users", title: "Xarid komissiyasi", sub: "Buyurtmachi · o‘z lotlari", what: "Komissiya faqat o‘z lotlaridagi ochiq faktlarni ko‘radi va Qo‘mitaga xabar bera oladi.", where: "web/src/pages/RoleCabinet.tsx" },
  { id: "agency", lane: "users", icon: "shield", title: "Korrupsiyaga qarshi kurashish agentligi", short: "Korrupsiyaga qarshi agentlik", sub: "Affillanganlik, manfaatlar to‘qnashuvi", what: "Affillanganlik va manfaatlar to‘qnashuvi belgilari, o‘z vakolati doirasida.", where: "web/src/pages/RoleCabinet.tsx" },
  { id: "antimon", lane: "users", icon: "shield", title: "Raqobat qo‘mitasi", sub: "Inspektor: navbat, dalillar, xarita", what: "Inspektor kabineti: kunlik navbat, lot dalillari, xarita va agent holatlari.", where: "web/src/pages/RoleCabinet.tsx, Risks.tsx" },
];
const NODE = Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<NodeId, NodeDef>;

interface EdgeDef {
  from: NodeId;
  to: NodeId;
  /** first one gives the colour */
  flows: FlowId[];
  label?: string;
  /** phone layout: run along the right edge (long jumps across lanes) */
  side?: boolean;
}
const EDGES: EdgeDef[] = [
  { from: "uzex", to: "build", flows: ["deals"] },
  { from: "icppa", to: "build", flows: ["lots"] },
  { from: "build", to: "mask", flows: ["deals", "lots"] },
  { from: "mask", to: "signals", flows: ["deals", "lots"] },
  { from: "signals", to: "vm653", flows: ["deals", "lots"] },
  { from: "vm653", to: "store", flows: ["deals", "lots"] },
  { from: "build", to: "registry", flows: ["registry"], label: "g‘olib + 2-o‘rin" },
  { from: "orginfo", to: "registry", flows: ["registry"] },
  { from: "registry", to: "store", flows: ["registry"] },
  { from: "registry", to: "gpt", flows: ["open"] },
  { from: "gpt", to: "store", flows: ["open"] },
  { from: "store", to: "open", flows: ["open", "deals"] },
  { from: "store", to: "main", flows: ["deals", "lots"] },
  { from: "store", to: "risks", flows: ["registry"] },
  { from: "store", to: "roles", flows: ["deals", "registry"] },
  { from: "neotech", to: "agent", flows: ["agent"], label: "JSON · har 5 daqiqada", side: true },
  { from: "open", to: "ochiq", flows: ["open"] },
  { from: "open", to: "fuqaro", flows: ["open"] },
  { from: "main", to: "pdf", flows: ["deals"] },
  { from: "main", to: "antimon", flows: ["deals", "lots"] },
  { from: "risks", to: "antimon", flows: ["registry"] },
  { from: "roles", to: "commission", flows: ["deals"] },
  { from: "roles", to: "agency", flows: ["registry", "deals"] },
  { from: "roles", to: "antimon", flows: ["deals"] },
  { from: "agent", to: "antimon", flows: ["agent"] },
  { from: "geo", to: "antimon", flows: ["geo"], label: "GeoJSON → xarita", side: true },
];

interface Step {
  title: string;
  text: string;
  nodes: NodeId[];
}
const STEPS: Step[] = [
  { title: "Manbalar: faqat ochiq ma’lumot", text: "etender.uzex.uz — tugagan bitimlar va bayonnomalar; xarid.icppa.uz — lot toifasi va hudud; orginfo.uz — reestr moslik belgilari; NeoTech agent lentasi; geoBoundaries chegaralari.", nodes: ["uzex", "icppa", "orginfo", "neotech", "geo"] },
  { title: "Yig‘ish va niqoblash", text: "build.py bitim, lot va takliflarni birlashtiradi; har signal faqat lotdan oldingi ma’lumotdan. common.py yakka tadbirkor ismini YTT-xxxxxx taxallusiga almashtiradi.", nodes: ["uzex", "icppa", "build", "mask"] },
  { title: "Signallar va VM-653", text: "4 oila: narx, ishtirok, vaqt, bog‘liqlik. Har bir signal VM 653-son qaror indikatoriga bog‘lanadi va data/ ga yoziladi.", nodes: ["mask", "signals", "vm653", "store"] },
  { title: "Reestr solishtiruvi", text: "Bayonnomadagi g‘olib va 2-o‘rindagi firma orginfo.uz reestrida solishtiriladi: ta’sischi, rahbar, manzil, telefon, email. Faqat moslik belgisi saqlanadi.", nodes: ["build", "orginfo", "registry", "store"] },
  { title: "AI tushuntirish — bir marta, oflayn", text: "explain_gpt.py modelga faqat niqoblangan ochiq faktlarni yuboradi va natijani explanations.json ga yozadi. Ishlayotgan sayt OpenAI’ga murojaat qilmaydi.", nodes: ["registry", "gpt", "store"] },
  { title: "Server: FastAPI", text: "API faqat data/ fayllarini o‘qiydi. Yagona jonli tashqi manba — NeoTech agent lentasi, har 5 daqiqada yangilanadi.", nodes: ["store", "open", "main", "risks", "roles", "neotech", "agent"] },
  { title: "Kimga boradi", text: "Uch idora kabineti (har biri faqat o‘z vakolati), fuqarolar sahifasi, ochiq to‘plamlar va API (CC BY 4.0), har bir lot uchun PDF ma’lumotnoma.", nodes: ["open", "main", "risks", "roles", "agent", "geo", "ochiq", "fuqaro", "pdf", "commission", "agency", "antimon"] },
];

/* ---------------- live numbers ---------------- */
interface Live {
  cat: Catalog | null;
  risks: RisksResponse | null;
}
let liveCache: Promise<Live> | null = null;
function loadLive(): Promise<Live> {
  if (!liveCache)
    liveCache = Promise.allSettled([getCatalog(), getRisks(true)]).then(([c, r]) => ({
      cat: c.status === "fulfilled" ? c.value : null,
      risks: r.status === "fulfilled" ? r.value : null,
    }));
  return liveCache;
}
const nf = new Intl.NumberFormat("ru-RU");
const num = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? nf.format(n) : null);
const rows = (live: Live | null, id: string) => live?.cat?.datasets.find((d) => d.id === id)?.rows;

/** Small badge on the node (real numbers only). */
function badgeOf(id: NodeId, live: Live | null): string | null {
  if (!live) return null;
  const s = live.risks?.summary;
  const n = (v: number | null | undefined, word: string) => (num(v) ? `${num(v)} ${tr(word)}` : null);
  switch (id) {
    case "uzex":
      return n(rows(live, "lots"), "lot");
    case "build":
      return n(s?.protocols, "bayonnoma");
    case "orginfo":
      return s?.orginfo_as_of ?? null;
    case "neotech":
      return n(s?.agent_cases_total, "holat");
    case "registry":
      return n(s?.lots_with_link, "bog‘liq");
    case "signals":
      return n(rows(live, "signals"), "signal");
    case "gpt":
      return n(live.cat?.explanations.count, "ta");
    case "store":
      return live.cat?.data_as_of ?? null;
    case "open":
      return n(live.cat?.datasets.length, "to‘plam");
    case "fuqaro":
      return n(rows(live, "risk-lots"), "lot");
    default:
      return null;
  }
}

/* ---------------- geometry ---------------- */
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Layout {
  mode: "wide" | "tall";
  W: number;
  H: number;
  lanes: Record<LaneId, Rect>;
  nodes: Record<NodeId, Rect>;
}
interface EdgeGeom {
  d: string;
  len: number;
  label?: { x: number; y: number };
}

const WIDE_W = 1240;
function wideLayout(): Layout {
  const r = (x: number, y: number, w = 184, h = 60): Rect => ({ x, y, w, h });
  const S = 22, A = 248, B = 444, P = 834, U = 1046; // prettier-ignore
  return {
    mode: "wide",
    W: WIDE_W,
    H: 712,
    lanes: { src: r(10, 10, 210, 692), pipe: r(236, 10, 404, 526), store: r(656, 10, 150, 526), api: r(822, 10, 196, 692), users: r(1034, 10, 196, 692) },
    nodes: {
      uzex: r(S, 62, 186), icppa: r(S, 152, 186), orginfo: r(S, 332, 186), neotech: r(S, 548, 186), geo: r(S, 628, 186),
      build: r(A, 62), mask: r(B, 62), signals: r(B, 152), vm653: r(B, 242), registry: r(A, 332), gpt: r(A, 432),
      store: r(666, 62, 130, 440),
      open: r(P, 62, 172), main: r(P, 182, 172), risks: r(P, 302, 172), roles: r(P, 422, 172), agent: r(P, 548, 172),
      ochiq: r(U, 62, 172), fuqaro: r(U, 152, 172), pdf: r(U, 242, 172), commission: r(U, 342, 172), agency: r(U, 436, 172, 68), antimon: r(U, 566, 172, 72),
    },
  };
}

const TALL_ROWS: [LaneId, (NodeId | null)[][]][] = [
  ["src", [["uzex", "icppa"], ["orginfo", "neotech"], ["geo", null]]],
  ["pipe", [["build", "mask"], ["registry", "signals"], ["gpt", "vm653"]]],
  ["store", [["store"]]],
  ["api", [["open", "main"], ["risks", "roles"], [null, "agent"]]],
  ["users", [["ochiq", "fuqaro"], ["pdf", "commission"], ["agency", "antimon"]]],
];
const TALL_SIDE = 16; // right gutter for the long jumps
function tallLayout(width: number): Layout {
  const W = Math.max(330, Math.min(width, 760));
  const laneX = 4;
  const laneW = W - TALL_SIDE - laneX;
  const gap = 16;
  const colA = laneX + 8;
  const nw = (laneW - 16 - gap) / 2;
  const colB = colA + nw + gap;
  const NH = 62;
  const lanes = {} as Record<LaneId, Rect>;
  const nodes = {} as Record<NodeId, Rect>;
  let y = 6;
  for (const [lane, rws] of TALL_ROWS) {
    const top = y;
    y += 34;
    for (const row of rws) {
      if (row[0] === "store") {
        nodes.store = { x: colA, y, w: laneW - 16, h: 56 };
        y += 56 + 14;
        continue;
      }
      row.forEach((id, i) => {
        if (id) nodes[id] = { x: i ? colB : colA, y, w: nw, h: NH };
      });
      y += NH + 14;
    }
    y += 10 - 14;
    lanes[lane] = { x: laneX, y: top, w: laneW, h: y - top };
    y += 14;
  }
  return { mode: "tall", W, H: y, lanes, nodes };
}

type Side = "l" | "r" | "t" | "b";
const cyOf = (r: Rect) => r.y + r.h / 2;
const cxOf = (r: Rect) => r.x + r.w / 2;
const dist = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function spread(want: number[], lo: number, hi: number, gap: number): number[] {
  const v = want.map((w) => Math.max(lo, Math.min(hi, w)));
  for (let i = 1; i < v.length; i++) v[i] = Math.max(v[i], v[i - 1] + gap);
  const over = v.length ? v[v.length - 1] - hi : 0;
  if (over > 0) for (let i = 0; i < v.length; i++) v[i] -= over;
  for (let i = v.length - 2; i >= 0; i--) v[i] = Math.min(v[i], v[i + 1] - gap);
  return v.map((x) => Math.max(lo - gap, x));
}

function widePaths(L: Layout): EdgeGeom[] {
  const sides = EDGES.map((e) => {
    const s = L.nodes[e.from];
    const t = L.nodes[e.to];
    const horiz = t.x >= s.x + s.w - 1;
    return horiz ? (["r", "l"] as Side[]) : t.y > s.y ? (["b", "t"] as Side[]) : (["t", "b"] as Side[]);
  });
  // ports: spread the ends that share a node side, ordered by where the other end is
  const groups = new Map<string, { i: number; end: 0 | 1; want: number }[]>();
  EDGES.forEach((e, i) => {
    ([0, 1] as const).forEach((end) => {
      const id = end ? e.to : e.from;
      const other = L.nodes[end ? e.from : e.to];
      const side = sides[i][end];
      const want = side === "l" || side === "r" ? cyOf(other) : cxOf(other);
      const k = `${id}:${side}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push({ i, end, want });
    });
  });
  const pts: [number, number][][] = EDGES.map(() => [
    [0, 0],
    [0, 0],
  ]);
  for (const [k, list] of groups) {
    const [id, side] = k.split(":") as [NodeId, Side];
    const r = L.nodes[id];
    list.sort((a, b) => a.want - b.want);
    if (side === "l" || side === "r") {
      const ys = spread(
        list.map((p) => p.want),
        r.y + 14,
        r.y + r.h - 14,
        9,
      );
      list.forEach((p, j) => (pts[p.i][p.end] = [side === "l" ? r.x : r.x + r.w, ys[j]]));
    } else {
      const c = cxOf(r);
      list.forEach((p, j) => (pts[p.i][p.end] = [c + (j - (list.length - 1) / 2) * 10, side === "t" ? r.y : r.y + r.h]));
    }
  }
  return EDGES.map((e, i) => {
    const [s, t] = pts[i];
    const horiz = sides[i][0] === "r";
    let c1: [number, number], c2: [number, number];
    if (horiz) {
      const dx = Math.max(22, (t[0] - s[0]) * 0.5);
      c1 = [s[0] + dx, s[1]];
      c2 = [t[0] - dx, t[1]];
    } else {
      const dy = Math.max(18, Math.abs(t[1] - s[1]) * 0.5) * (t[1] > s[1] ? 1 : -1);
      c1 = [s[0], s[1] + dy];
      c2 = [t[0], t[1] - dy];
    }
    const d = `M${s[0].toFixed(1)},${s[1].toFixed(1)} C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${t[0].toFixed(1)},${t[1].toFixed(1)}`;
    const len = (dist(s, t) + dist(s, c1) + dist(c1, c2) + dist(c2, t)) / 2;
    const label = e.label ? { x: (s[0] + 3 * c1[0] + 3 * c2[0] + t[0]) / 8, y: (s[1] + 3 * c1[1] + 3 * c2[1] + t[1]) / 8 } : undefined;
    return { d, len, label };
  });
}

function roundPath(p: [number, number][], rad = 9): string {
  let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x0, y0] = p[i - 1];
    const [x1, y1] = p[i];
    const [x2, y2] = p[i + 1];
    const d1 = Math.hypot(x1 - x0, y1 - y0);
    const d2 = Math.hypot(x2 - x1, y2 - y1);
    if (d1 < 0.5 || d2 < 0.5) continue;
    const rr = Math.min(rad, d1 / 2, d2 / 2);
    const ax = x1 + ((x0 - x1) / d1) * rr;
    const ay = y1 + ((y0 - y1) / d1) * rr;
    const bx = x1 + ((x2 - x1) / d2) * rr;
    const by = y1 + ((y2 - y1) / d2) * rr;
    d += ` L${ax.toFixed(1)},${ay.toFixed(1)} Q${x1.toFixed(1)},${y1.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`;
  }
  const last = p[p.length - 1];
  return d + ` L${last[0].toFixed(1)},${last[1].toFixed(1)}`;
}

/** Phone layout: straight drops where nothing is in the way, otherwise along the centre gutter (or the right edge). */
function tallPaths(L: Layout): EdgeGeom[] {
  const all = Object.entries(L.nodes) as [NodeId, Rect][];
  const midX = L.nodes.uzex.x + L.nodes.uzex.w + 8;
  const blocked = (x: number, y1: number, y2: number, skip: NodeId[]) =>
    all.some(([id, r]) => !skip.includes(id) && x > r.x - 2 && x < r.x + r.w + 2 && r.y < y2 && r.y + r.h > y1);
  const OFF = [0, -4, 4, -2, 2, -6, 6];
  let g = 0;
  let sideN = 0;
  return EDGES.map((e) => {
    const s = L.nodes[e.from];
    const t = L.nodes[e.to];
    let p: [number, number][];
    if (e.side) {
      const gx = L.W - 6 - sideN++ * 5;
      p = [
        [s.x + s.w, cyOf(s) + 6],
        [gx, cyOf(s) + 6],
        [gx, cyOf(t) + 6],
        [t.x + t.w, cyOf(t) + 6],
      ];
    } else if (Math.abs(s.y - t.y) < 1) {
      const lr = s.x < t.x;
      p = [
        [lr ? s.x + s.w : s.x, cyOf(s)],
        [lr ? t.x : t.x + t.w, cyOf(t)],
      ];
    } else {
      const ox = Math.max(s.x, t.x);
      const ex = Math.min(s.x + s.w, t.x + t.w);
      const x = s.w > 200 ? cxOf(t) : t.w > 200 ? cxOf(s) : (ox + ex) / 2;
      if (ex - ox > 20 && !blocked(x, s.y + s.h, t.y, [e.from, e.to])) {
        p = [
          [x, s.y + s.h],
          [x, t.y],
        ];
      } else {
        const gx = midX + OFF[g++ % OFF.length];
        const off = (gx - midX) * 1.5;
        const startP: [number, number] = s.w > 200 ? [gx, s.y + s.h] : [s.x < midX ? s.x + s.w : s.x, cyOf(s) + off];
        const endP: [number, number] = t.w > 200 ? [gx, t.y] : [t.x < midX ? t.x + t.w : t.x, cyOf(t) + off];
        p = [startP];
        if (s.w <= 200) p.push([gx, startP[1]]);
        if (t.w <= 200) p.push([gx, endP[1]]);
        p.push(endP);
      }
    }
    let len = 0;
    for (let i = 1; i < p.length; i++) len += dist(p[i - 1], p[i]);
    return { d: roundPath(p), len };
  });
}

/* ---------------- icons ---------------- */
const ICON: Record<IconName, ReactNode> = {
  globe: <path d="M12 3a9 9 0 1 0 .01 0M3.6 9h16.8M3.6 15h16.8M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z" />,
  building: <path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h8A1.5 1.5 0 0 1 15 5.5V21M15 10h3.5A1.5 1.5 0 0 1 20 11.5V21M2.5 21h19M8 8h3M8 12h3M8 16h3" />,
  bot: <path d="M12 3v3M6.5 7h11A2.5 2.5 0 0 1 20 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-7A2.5 2.5 0 0 1 6.5 7ZM9 12.5h.01M15 12.5h.01M9.5 16h5" />,
  map: <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Zm0 0v14m6-12v14" />,
  cog: <path d="M12 9a3 3 0 1 0 .01 0M12 2.8v2.4M12 18.8v2.4M4.5 5.5l1.7 1.7M17.8 16.8l1.7 1.7M2.8 12h2.4M18.8 12h2.4M4.5 18.5l1.7-1.7M17.8 7.2l1.7-1.7" />,
  mask: <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Zm6 0a3 3 0 0 0 6 0M4 4l16 16" />,
  pulse: <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  spark: <path d="M12 3.5 13.8 9l5.7 1.9-5.7 1.9L12 18.5l-1.8-5.7L4.5 11 10.2 9 12 3.5ZM19 17l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" />,
  db: <path d="M4.5 6c0-1.7 3.4-3 7.5-3s7.5 1.3 7.5 3-3.4 3-7.5 3-7.5-1.3-7.5-3Zm0 0v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3" />,
  server: <path d="M4 4.5h16v6H4zM4 13.5h16v6H4zM7.5 7.5h.01M7.5 16.5h.01M11 7.5h5M11 16.5h5" />,
  users: <path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6 9c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c1.8.9 3 2.9 3 5.6" />,
  user: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9c0-3.9 3.1-7 7-7s7 3.1 7 7" />,
  download: <path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17" />,
  file: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4" />,
  shield: <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6L12 3Zm-3 9 2.2 2.2L15.5 10" />,
  scale: <path d="M12 3v18M5 21h14M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z" />,
};
function Glyph({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICON[name]}
    </svg>
  );
}

/* ---------------- view ---------------- */
const CANVAS_BG = "var(--surface-strong)";
const NODE_BG = "var(--surface-input)";
const SUB_INK = "var(--ink-2)";

export function ArchitectureFlow() {
  useLang();
  const reduced = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [boxRef, width] = useElementWidth<HTMLDivElement>();
  const wide = width >= 1000;
  const L = useMemo(() => (width ? (wide ? wideLayout() : tallLayout(width)) : null), [width, wide]);
  const geoms = useMemo(() => (L ? (L.mode === "wide" ? widePaths(L) : tallPaths(L)) : []), [L]);
  const scale = L ? (L.mode === "wide" ? Math.min(width / L.W, 1.12) : Math.min(1, width / L.W)) : 1;
  const { data: live } = useAsync(loadLive, []);

  const [focus, setFocus] = useState<FlowId | null>(null);
  const [sel, setSel] = useState<NodeId | null>(null);
  const [hover, setHover] = useState<NodeId | null>(null);
  const [step, setStep] = useState<number | null>(null);

  useEffect(() => {
    if (step == null || wide) return;
    const id = STEPS[step].nodes.at(-1);
    const timer = window.setTimeout(() => {
      canvasRef.current?.querySelector<HTMLElement>(`[data-node="${id}"]`)?.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "center",
        inline: "nearest",
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [step, wide, reduced]);

  // what is lit: a step > a flow chip > the hovered / selected node > everything
  const lit = useMemo(() => {
    const idx = EDGES.map((_, i) => i);
    if (step != null) {
      const ns = new Set<NodeId>(STEPS[step].nodes);
      return { nodes: ns, edges: new Set(idx.filter((i) => ns.has(EDGES[i].from) && ns.has(EDGES[i].to))) };
    }
    if (focus) {
      const es = new Set(idx.filter((i) => EDGES[i].flows.includes(focus)));
      const ns = new Set<NodeId>();
      es.forEach((i) => (ns.add(EDGES[i].from), ns.add(EDGES[i].to)));
      return { nodes: ns, edges: es };
    }
    const a = hover ?? sel;
    if (a) {
      const es = new Set(idx.filter((i) => EDGES[i].from === a || EDGES[i].to === a));
      const ns = new Set<NodeId>([a]);
      es.forEach((i) => (ns.add(EDGES[i].from), ns.add(EDGES[i].to)));
      return { nodes: ns, edges: es };
    }
    return null;
  }, [step, focus, hover, sel]);

  // SMIL runs only while the canvas is on screen
  const svgRef = useRef<SVGSVGElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = canvasRef.current;
    const svg = svgRef.current;
    if (!el || !svg || reduced) return;
    const io = new IntersectionObserver(([e]) => {
      try {
        if (e.isIntersecting) svg.unpauseAnimations();
        else svg.pauseAnimations();
      } catch {
        /* SMIL not supported: static lines */
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [reduced, L]);

  // keyboard for the walkthrough
  useEffect(() => {
    if (step == null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStep(null);
      else if (e.key === "ArrowRight") setStep((s) => (s == null ? s : Math.min(STEPS.length - 1, s + 1)));
      else if (e.key === "ArrowLeft") setStep((s) => (s == null ? s : Math.max(0, s - 1)));
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [step]);

  const startTour = () => {
    setFocus(null);
    setSel(null);
    setStep(step == null ? 0 : null);
  };

  return (
    <div>
      <LiveStrip live={live} />

      {/* controls: walkthrough + flow chips */}
      <div className="mt-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <button
            type="button"
            onClick={startTour}
            aria-pressed={step != null}
            className="pill-active inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold hover:bg-primary-600 active:translate-y-px"
          >
            {step == null ? <IconPlay size={15} /> : <IconX size={15} />}
            {step == null ? tr("Sxemani qadamma-qadam tushuntirish") : tr("Tushuntirishni yopish")}
          </button>
          <span className="text-[13px] text-muted">{tr("{n} qadam, oqimlar yoritiladi", { n: STEPS.length })}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tr("Oqimlar")}>
          <span className="mr-0.5 text-[12px] font-bold uppercase tracking-wide text-muted">{tr("Oqimlar")}:</span>
          {FLOW_IDS.map((f) => {
            const on = focus === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setStep(null);
                  setFocus(on ? null : f);
                }}
                className={cx(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-semibold transition-colors",
                  on ? "border-[#13234b] bg-[#13234b] text-white" : "border-white bg-white/80 text-ink hover:bg-white",
                )}
              >
                <span className="size-2.5 rounded-full" style={{ background: FLOWS[f].color, boxShadow: `0 0 0 2px ${FLOWS[f].color}33` }} aria-hidden />
                {tr(FLOWS[f].label)}
              </button>
            );
          })}
          {focus && (
            <button type="button" onClick={() => setFocus(null)} className="h-8 rounded-full px-2.5 text-[12.5px] font-semibold text-primary hover:bg-primary-soft/70">
              {tr("Hammasini ko‘rsatish")}
            </button>
          )}
        </div>
      </div>

      {/* canvas */}
      <div ref={boxRef} className="mt-3 w-full">
        {L && (
          <div
            ref={canvasRef}
            role="group"
            aria-label={tr("Ma’lumot oqimi arxitekturasi: manbalar, qayta ishlash, saqlash, server va foydalanuvchilar")}
            className="relative overflow-hidden rounded-[18px] border border-line shadow-[0_18px_40px_-20px_rgba(10,20,60,0.6)]"
            style={{ height: Math.ceil(L.H * scale), background: CANVAS_BG }}
          >
            <div aria-hidden className="absolute inset-0" style={{ backgroundImage: "radial-gradient(rgba(150,170,230,0.17) 1px, transparent 1.3px)", backgroundSize: "18px 18px" }} />
            <div className="absolute top-0" style={{ left: Math.max(0, (width - L.W * scale) / 2), width: L.W, height: L.H, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
              {/* lanes */}
              {LANE_IDS.map((id) => {
                const r = L.lanes[id];
                const ln = LANES[id];
                return (
                  <div
                    key={id}
                    aria-hidden
                    className={cx("absolute rounded-2xl border", ln.dashed && "border-dashed")}
                    style={{ left: r.x, top: r.y, width: r.w, height: r.h, borderColor: `${ln.color}55`, background: `${ln.color}0b` }}
                  >
                    <div className="flex min-w-0 items-baseline gap-1.5 px-3 pt-2 leading-tight">
                      <span className="shrink-0 whitespace-nowrap text-[11.5px] font-extrabold uppercase tracking-[0.08em]" style={{ color: ln.color }}>
                        {tr(ln.title)}
                      </span>
                      <span className="min-w-0 truncate font-mono text-[10.5px]" style={{ color: SUB_INK }}>
                        {tr(ln.sub)}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* flows */}
              <svg ref={svgRef} width={L.W} height={L.H} className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
                {geoms.map((g, i) => {
                  const e = EDGES[i];
                  const on = !lit || lit.edges.has(i);
                  const col = FLOWS[focus && e.flows.includes(focus) ? focus : e.flows[0]].color;
                  const dur = Math.max(1.8, g.len / 85);
                  return (
                    <g key={i} style={{ opacity: on ? 1 : 0.1, transition: reduced ? undefined : "opacity 220ms" }}>
                      <path d={g.d} fill="none" stroke={col} strokeWidth={on && lit ? 6 : 4.5} strokeOpacity={0.16} strokeLinecap="round" />
                      <path id={`${uid}-e${i}`} d={g.d} fill="none" stroke={col} strokeWidth={1.6} strokeDasharray="5 5" strokeLinecap="round" strokeOpacity={0.95}>
                        {!reduced && on && <animate attributeName="stroke-dashoffset" from="0" to="-20" dur="1.1s" repeatCount="indefinite" />}
                      </path>
                      {!reduced &&
                        on &&
                        [0, 1].map((k) => (
                          <g key={k}>
                            <circle r={5.5} fill={col} opacity={0.3} />
                            <circle r={2.6} fill="#fff" />
                            <circle r={2.6} fill={col} opacity={0.55} />
                            <animateMotion dur={`${dur.toFixed(2)}s`} begin={`-${(dur * ((k / 2 + i * 0.37) % 1)).toFixed(2)}s`} repeatCount="indefinite">
                              <mpath href={`#${uid}-e${i}`} />
                            </animateMotion>
                          </g>
                        ))}
                    </g>
                  );
                })}
              </svg>

              {/* edge labels (wide only) */}
              {L.mode === "wide" &&
                geoms.map((g, i) =>
                  g.label ? (
                    <span
                      key={i}
                      aria-hidden
                      className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border px-2 py-px font-mono text-[10px] font-semibold"
                      style={{
                        left: g.label.x,
                        top: g.label.y,
                        background: "var(--surface-strong)",
                        borderColor: `${FLOWS[EDGES[i].flows[0]].color}66`,
                        color: FLOWS[EDGES[i].flows[0]].color,
                        opacity: !lit || lit.edges.has(i) ? 1 : 0.15,
                      }}
                    >
                      {tr(EDGES[i].label!)}
                    </span>
                  ) : null,
                )}

              {/* nodes */}
              {NODES.map((n) => {
                const r = L.nodes[n.id];
                const lc = LANES[n.lane].color;
                const on = !lit || lit.nodes.has(n.id);
                const picked = sel === n.id;
                const badge = badgeOf(n.id, live);
                const tall = r.h > 120;
                const title = n.short ?? n.title;
                const longTitle = tr(title).length > 17;
                const slim = L.mode === "tall" && r.w < 165; // phone: no icon tile, more room for the name
                return (
                  <button
                    key={n.id}
                    type="button"
                    data-node={n.id}
                    aria-pressed={picked}
                    aria-label={`${tr(n.title)}. ${tr(n.sub)}. ${tr(n.id === "neotech" || n.id === "agent" ? "Jonli · har 5 daqiqa" : "Surat: 02.12.2026")}${badge ? `. ${badge}` : ""}`}
                    onClick={() => {
                      setStep(null);
                      setSel(picked ? null : n.id);
                    }}
                    onMouseEnter={() => setHover(n.id)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(n.id)}
                    onBlur={() => setHover(null)}
                    className={cx(
                      "absolute flex rounded-xl border text-left outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      tall ? "flex-col items-start gap-2 p-2.5" : slim ? "items-center px-2.5 py-1.5" : "items-center gap-2 px-2 py-1.5",
                      n.offline && "border-dashed",
                    )}
                    style={{
                      left: r.x,
                      top: r.y,
                      width: r.w,
                      height: r.h,
                      background: NODE_BG,
                      borderColor: picked ? "#ffffff" : on ? lc : `${lc}66`,
                      boxShadow: on ? `0 0 0 1px ${lc}30, 0 0 22px -6px ${lc}aa, inset 0 1px 0 rgba(255,255,255,0.06)` : "none",
                      opacity: on ? 1 : 0.38,
                      transition: reduced ? undefined : "opacity 220ms, box-shadow 220ms, border-color 220ms",
                    }}
                  >
                    {!slim && (
                      <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `${lc}24`, color: lc }}>
                        <Glyph name={n.icon} size={17} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={cx("font-bold leading-[1.15] text-ink [overflow-wrap:anywhere]", tall ? "block text-[14px]" : "line-clamp-2 text-[13px]")} lang="uz">
                        {tr(title)}
                      </span>
                      <span className={cx("mt-0.5 font-mono text-[10.5px] leading-[1.25]", tall ? "block" : L.mode === "tall" || longTitle ? "line-clamp-1" : "line-clamp-2")} style={{ color: SUB_INK }}>
                        {tr(n.sub)}
                      </span>
                      {tall && n.files && (
                        <span className="mt-3 flex flex-col gap-1.5">
                          {n.files.map((f) => (
                            <span key={f} className="truncate rounded-md border px-1.5 py-1 font-mono text-[10.5px] text-ink-2" style={{ borderColor: `${lc}40`, background: `${lc}10` }}>
                              {f}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span
                      className="absolute right-1.5 top-1.5 size-1.5 rounded-full"
                      style={{
                        background: n.id === "neotech" || n.id === "agent" ? "#39d98a" : "#8eb4f2",
                        boxShadow: `0 0 6px ${n.id === "neotech" || n.id === "agent" ? "#39d98a" : "#8eb4f2"}`,
                      }}
                      aria-hidden
                    />
                    {badge && (
                      <span className="absolute -top-[9px] right-3 whitespace-nowrap rounded-full px-1.5 font-mono text-[9.5px] font-bold leading-[15px] text-[#0a1330]" style={{ background: lc }}>
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <InfoPanel step={step} setStep={setStep} sel={sel} onClose={() => setSel(null)} live={live} />

      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span>{tr("Sxema loyiha kodidan (pipeline/, api/, web/); raqamlar /api/open/catalog va /api/risks javoblaridan.")}</span>
      </p>
    </div>
  );
}

/* ---------------- top strip: real numbers ---------------- */
function LiveStrip({ live }: { live: Live | null }) {
  const s = live?.risks?.summary;
  const cards: { k: string; v: string | null; foot: string; color: string }[] = [
    { k: tr("Lotlar"), v: num(rows(live, "lots")), foot: s?.protocols != null ? tr("{n} tasida bayonnoma", { n: num(s.protocols) ?? "" }) : "etender.uzex.uz", color: FLOWS.deals.color },
    { k: tr("Reestrda solishtirildi"), v: num(s?.lots_checked), foot: s ? tr("{n} lotda bog‘liqlik", { n: num(s.lots_with_link) ?? "" }) : "orginfo.uz", color: FLOWS.registry.color },
    { k: tr("AI tushuntirish"), v: num(live?.cat?.explanations.count), foot: tr("bir marta, oflayn"), color: FLOWS.open.color },
    { k: tr("Ochiq to‘plamlar"), v: num(live?.cat?.datasets.length), foot: "CSV / JSON · CC BY 4.0", color: LANES.users.color },
  ];
  if (!live || cards.every((c) => c.v == null)) return null;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-[12px] text-ink-2">
        <b className="font-semibold text-ink">{tr("Ma’lumot holati")}</b>
        <span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-[#8eb4f2]" /> {tr("Surat: 02.12.2026")} · etender, xarid, orginfo, AI</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-1.5 rounded-full bg-[#39d98a] shadow-[0_0_8px_#39d98a]" /> {tr("Jonli · har 5 daqiqa")} · NeoTech agent</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.k} className="relative overflow-hidden rounded-2xl border border-white bg-white/75 py-2.5 pl-4 pr-3">
            <span className="absolute inset-y-2 left-0 w-1 rounded-r-full" style={{ background: c.color }} aria-hidden />
            <div className="text-[12px] font-semibold text-muted">{c.k}</div>
            <div className="font-display text-[22px] font-extrabold leading-tight text-ink tabular">{c.v ?? "—"}</div>
            <div className="truncate text-[12px] text-ink-2">{c.foot}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- below the canvas: step text or node card ---------------- */
function InfoPanel({ step, setStep, sel, onClose, live }: { step: number | null; setStep: (s: number | null) => void; sel: NodeId | null; onClose: () => void; live: Live | null }) {
  const box = "mt-3 rounded-2xl border border-white bg-white/80 p-3.5 sm:p-4";
  if (step != null) {
    const st = STEPS[step];
    return (
      <div className={box} aria-live="polite">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#13234b] font-display text-[15px] font-extrabold text-white tabular">{step + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold text-muted">{tr("Qadam {i} / {n}", { i: step + 1, n: STEPS.length })}</div>
            <h3 className="font-display text-[17px] font-extrabold leading-snug text-ink">{tr(st.title)}</h3>
            <p className="mt-1 text-[14px] leading-snug text-ink-2" lang="uz">
              {tr(st.text)}
            </p>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-[14px] font-semibold text-ink shadow-sm disabled:opacity-40">
            <IconArrowLeft size={15} /> {tr("Oldingi")}
          </button>
          <div className="flex gap-1" aria-hidden>
            {STEPS.map((_, i) => (
              <span key={i} className={cx("h-1.5 rounded-full", i === step ? "w-5 bg-primary" : "w-1.5 bg-[#c9d3ea]")} />
            ))}
          </div>
          {step < STEPS.length - 1 ? (
            <button type="button" onClick={() => setStep(step + 1)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-[14px] font-semibold text-white">
              {tr("Keyingi")} <IconArrowRight size={15} />
            </button>
          ) : (
            <button type="button" onClick={() => setStep(null)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-[14px] font-semibold text-white">
              {tr("Tugatish")}
            </button>
          )}
        </div>
      </div>
    );
  }
  if (sel) {
    const n = NODE[sel];
    const lane = LANES[n.lane];
    const badge = badgeOf(sel, live);
    const ins = EDGES.filter((e) => e.to === sel).map((e) => tr(NODE[e.from].title));
    const outs = EDGES.filter((e) => e.from === sel).map((e) => tr(NODE[e.to].title));
    return (
      <div className={box} aria-live="polite">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: "#13234b" }}>
            <span style={{ color: lane.color }}>
              <Glyph name={n.icon} size={19} />
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
              {tr(lane.title)} · {tr(lane.sub)}
            </div>
            <h3 className="font-display text-[17px] font-extrabold leading-snug text-ink" lang="uz">
              {tr(n.title)} {badge && <span className="ml-1 rounded-full bg-[#eef1f7] px-2 py-0.5 align-middle font-mono text-[12px] font-bold text-ink-2">{badge}</span>}
            </h3>
          </div>
          <button type="button" onClick={onClose} aria-label={tr("Yopish")} className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-ink-2 hover:text-ink">
            <IconX size={16} />
          </button>
        </div>
        <p className="mt-2 text-[14px] leading-snug text-ink" lang="uz">
          {tr(n.what)}
        </p>
        <dl className="mt-2 grid gap-1.5 text-[13px] sm:grid-cols-[auto_1fr] sm:gap-x-3">
          <dt className="font-semibold text-muted">{tr("Qayerda")}</dt>
          <dd className="break-words font-mono text-[12.5px] text-ink-2">{n.where}</dd>
          {ins.length > 0 && (
            <>
              <dt className="font-semibold text-muted">{tr("Qayerdan keladi")}</dt>
              <dd className="text-ink-2">{ins.join(", ")}</dd>
            </>
          )}
          {outs.length > 0 && (
            <>
              <dt className="font-semibold text-muted">{tr("Qayerga ketadi")}</dt>
              <dd className="text-ink-2">{outs.join(", ")}</dd>
            </>
          )}
        </dl>
        {n.href &&
          (n.href.startsWith("/") ? (
            <Link to={n.href} className="mt-2.5 inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline">
              {tr("Sahifani ochish")} <IconArrowRight size={14} />
            </Link>
          ) : (
            <a href={n.href} target="_blank" rel="noopener noreferrer" className="mt-2.5 inline-flex items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline">
              {n.href.replace(/^https?:\/\//, "")} <IconExternal size={14} />
            </a>
          ))}
      </div>
    );
  }
  return (
    <p className="mt-3 rounded-2xl border border-white bg-white/60 px-3.5 py-2.5 text-[13.5px] text-ink-2">
      {tr("Tugunni bosing — u nima qilishi, qayerda turgani va ma’lumot qayerdan kelib qayerga ketishi ko‘rinadi. Rangli chiziqlar — oqimlar, nuqtalar yo‘nalishni ko‘rsatadi.")}
    </p>
  );
}
