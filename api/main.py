"""Risk API (FastAPI) — app/data/*.parquet dan API_CONTRACT.md bo'yicha javob beradi.

Ishga tushirish (loyiha ildizidan):
    uvicorn app.api.main:app --host 127.0.0.1 --port 8020

Qoidalar:
- role=commission: score, buyurtmachi–firma (boglanish) signallari, faqat-inspektor signallari, inspektor qarorlari va
  "Qo'mita tekshirmoqda" kabi matnlar HECH QACHON qaytarilmaydi.
- masked=1 (standart): yakka tadbirkorlar (YTT/ЯТТ/ИП/XK) "YTT-xxxxxx" taxallusi bilan. masked=0 faqat inspektor uchun.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import logging
import os
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.pipeline import vm653
from app.pipeline.common import mask_name

DATA = Path(__file__).resolve().parents[1] / "data"
# Docker'da holat alohida volume'da saqlanadi (RISK_STATE_FILE=/srv/state/state.json); lokal standart o'zgarmagan.
STATE_FILE = Path(os.environ.get("RISK_STATE_FILE") or (DATA / "state.json"))
DISCLAIMER = "Bu signal, ayblov emas. Yakuniy qarorni inson qabul qiladi."
FAMILIES = ["narx", "ishtirok", "vaqt", "boglanish"]
DEFAULT_N = 20

app = FastAPI(title="Risk API", version="1.0",
              description="Risk (Open Data Challenge 2026): ochiq ma'lumotlar asosida davlat xaridlaridagi xavf signallari. Signal, ayblov emas.")
app.add_middleware(CORSMiddleware, allow_origins=["http://127.0.0.1:4400", "http://localhost:4400"],
                   allow_methods=["*"], allow_headers=["*"])

# Tarmoq tahlili: NeoTech (Risk) — /api/network, /api/network/ego/{id}, /api/network/node/{id} (faqat inspektor)
from app.api.network import router as network_router, warm as network_warm  # noqa: E402

app.include_router(network_router)
from app.api import agent_feed  # noqa: E402 — /api/agent/feed, /api/agent/cases (Risk AI agent: NeoTech)

app.include_router(agent_feed.router)
from app.api.map_events import router as map_router; app.include_router(map_router)  # noqa: E402,E702 — /api/map/events
from app.api.risks import router as risks_router; app.include_router(risks_router)  # noqa: E402,E702 — /api/risks (reestr usuli)
from app.api.open_data import router as open_router; app.include_router(open_router)  # noqa: E402,E702 — /api/open/* (ochiq ma'lumotlar)
from app.api.roles import router as roles_router; app.include_router(roles_router)  # noqa: E402,E702 — /api/role/* (3 ta rol kabineti)
from app.api import points  # noqa: E402 — ochiq ball tizimi (g'olib va 2-o'rindagi firma juftligi)


# ====================================================================== ma'lumot
def _clean(v):
    if v is None:
        return None
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if isinstance(v, pd.Timestamp):
        return None if pd.isna(v) else v.isoformat()
    if hasattr(v, "item"):
        try:
            return _clean(v.item())
        except Exception:
            pass
    return v


class _Lazy:
    """lot_id -> qatorlar: groupby indekslari bir marta, DataFrame bo'lagi talab qilinganda."""

    def __init__(self, df, col):
        self.df = df.reset_index(drop=True)
        self.idx = self.df.groupby(col).indices

    def get(self, k, default=None):
        i = self.idx.get(k)
        return default if i is None else self.df.iloc[i]


class Store:
    def __init__(self):
        self.load()

    def load(self):
        self.meta = json.loads((DATA / "meta.json").read_text(encoding="utf-8"))
        mp = DATA / "metrics.json"
        self.metrics = json.loads(mp.read_text(encoding="utf-8")) if mp.exists() else {}
        self.signals_cat = self.meta["signals"]
        # Komissiya: faqat "both" signallar; Bog'liqlik (reestr) hech qachon komissiyaga chiqmaydi.
        self.commission_codes = {c for c, s in self.signals_cat.items()
                                 if s["roles"] == "both" and s["needs"] != "registry" and s["family"] != "boglanish"}
        L = pd.read_parquet(DATA / "lots.parquet")
        self.L = L.set_index("lot_id", drop=False)
        self.S = pd.read_parquet(DATA / "signals.parquet")
        self.S_by_lot = _Lazy(self.S, "lot_id")
        fam = self.S.assign(comm=self.S.code.isin(self.commission_codes))
        self.fam_insp = fam.groupby("lot_id").family.agg(set).to_dict()
        self.fam_comm = fam[fam.comm].groupby("lot_id").family.agg(set).to_dict()
        self.D = pd.read_parquet(DATA / "deals.parquet")
        self.deals = _Lazy(self.D, "lot_id")
        self._search = {}
        B = pd.read_parquet(DATA / "bids.parquet")
        self.B = B
        self.bids = _Lazy(B, "lot_id")
        self.P = pd.read_parquet(DATA / "protocols.parquet").drop_duplicates("lot_id").set_index("lot_id")
        pairs = pd.read_parquet(DATA / "pairs.parquet")
        self.pairs = _Lazy(pairs, "lot_id") if len(pairs) else {}
        self.G = pd.read_parquet(DATA / "groups.parquet").set_index("group_id", drop=False)
        self.GE = pd.read_parquet(DATA / "group_edges.parquet")
        self.GL = pd.read_parquet(DATA / "group_lots.parquet")
        self.arcs = pd.read_parquet(DATA / "arcs.parquet")
        self.regions = pd.read_parquet(DATA / "regions.parquet")
        self.trend = pd.read_parquet(DATA / "trend.parquet")
        rp = DATA / "registry.parquet"
        self.registry = ({r.lot_id: json.loads(r.registry) for r in pd.read_parquet(rp).itertuples()}
                         if rp.exists() else {})
        ep = DATA / "eda.json"
        self.eda = json.loads(ep.read_text(encoding="utf-8")) if ep.exists() else None
        self.batch_members = {k: g.sort_values(["score", "amount_som"], ascending=False).lot_id.tolist()
                              for k, g in self.L[self.L.batch_size > 1].groupby("batch_id")}
        self.group_cache = {}
        self.top_cases = {}
        self.item_static = {}
        self.case_rep = {}
        _remask_individuals(self)


def _remask_individuals(st):
    """Maskalash javob vaqtida ham: parquet fayllar oldindan tayyorlangan, is_individual qoidasi esa keyin kengaydi
    (ЧП / YaTT / YATT). Yakka tadbirkor nomi *_masked ustunlarida xom qolgan bo'lsa, YTT-xxxxxx taxallusiga almashadi
    (pipeline bilan bir xil kalit -> bir xil taxallus). Fayllar o'zgarmaydi."""
    from app.pipeline.common import PREMASKED, is_individual
    fixed: dict[str, str] = {}

    def fix(df, raw_col, masked_col, key_col):
        if df is None or not len(df) or raw_col not in df or masked_col not in df:
            return
        raw = df[raw_col].astype(str).to_numpy()
        cur = df[masked_col].astype(str).to_numpy()
        keys = df[key_col].astype(str).to_numpy() if key_col in df else [None] * len(df)
        out, changed = list(cur), False
        for i, (n, m, k) in enumerate(zip(raw, cur, keys)):
            if m == n and not PREMASKED.match(m.strip()) and is_individual(n):
                out[i] = mask_name(n, k if k and k != "None" else None)
                fixed[n.strip()] = out[i]
                changed = True
        if changed:
            df[masked_col] = out

    fix(st.L, "winner_name", "winner_masked", "winner_key")
    fix(st.D, "winner_name", "winner_masked", "w")
    fix(st.B, "firm", "firm_masked", "key")
    if len(st.GE):
        fix(st.GE, "src_name", "src_masked", "src")
        fix(st.GE, "dst_name", "dst_masked", "dst")
        st.GE["src_name"], st.GE["dst_name"] = st.GE["src_masked"], st.GE["dst_masked"]
    pp = pd.read_parquet(DATA / "pairs.parquet")
    if len(pp):
        fix(pp, "a_name", "a_masked", "a_key")
        fix(pp, "b_name", "b_masked", "b_key")
        st.pairs = _Lazy(pp, "lot_id")
    if fixed:
        st.deals = _Lazy(st.D, "lot_id")
        st.bids = _Lazy(st.B, "lot_id")
        # signal matnlari (expl_mask / ev_mask) ichidagi xom nomlar
        names = sorted(fixed, key=len, reverse=True)
        rx = re.compile("|".join(re.escape(n) for n in names) + "|" +
                        "|".join(re.escape(json.dumps(n, ensure_ascii=False)[1:-1]) for n in names))
        lut = dict(fixed)
        lut.update({json.dumps(n, ensure_ascii=False)[1:-1]: v for n, v in fixed.items()})
        S = st.S
        for col in ("expl_mask", "ev_mask"):
            s = S[col].astype(str)
            hit = s.str.contains(r"ЧП|ИП|YaTT|YATT|ЯТТ", regex=True)
            if hit.any():
                S.loc[hit, col] = [rx.sub(lambda m_: lut.get(m_.group(0), m_.group(0)), t) for t in s[hit]]
        st.S_by_lot = _Lazy(S, "lot_id")
    st.individual_alias = fixed       # xom nom -> taxallus (risks.py / registry bloki uchun)


def mask_individual(name, key=None):
    """Bitta nom: yakka tadbirkor bo'lsa YTT taxallusi (oldindan tayyorlangan ma'lumotdan yoki kalit bo'yicha)."""
    from app.pipeline.common import is_individual
    if not name or not is_individual(name):
        return name
    hit = getattr(store, "individual_alias", {}).get(str(name).strip()) if "store" in globals() else None
    return hit or mask_name(name, key)


store = Store()
log = logging.getLogger("uvicorn.error")
_lock = threading.Lock()


_state_cache = {"ver": None, "st": None}
_resp_cache = {}


def state_version():
    try:
        return STATE_FILE.stat().st_mtime_ns
    except FileNotFoundError:
        return 0


def load_state():
    ver = state_version()
    if _state_cache["ver"] == ver and _state_cache["st"] is not None:
        return _state_cache["st"]
    st = {"decisions": {}, "commission": {}, "audit": []}
    if STATE_FILE.exists():
        try:
            st = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    _state_cache.update(ver=ver, st=st)
    return st


def save_state(st):
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(STATE_FILE)
    _state_cache.update(ver=None, st=None)
    _resp_cache.clear()
    _rewarm_after_write()


def cached_json(key, fn, state_dep=True):
    """Katta javoblar uchun: tayyor JSON baytlari xotirada (FastAPI kodlashini chetlab o'tadi)."""
    body = cached(("bytes",) + tuple(key), lambda: json.dumps(fn(), ensure_ascii=False, default=str).encode("utf-8"),
                  state_dep)
    return Response(content=body, media_type="application/json")


def cached(key, fn, state_dep=True):
    """Javoblar xotirada; holatga bog'liq javoblar state.json versiyasi bilan kalitlanadi."""
    k = (key, state_version()) if state_dep else key
    v = _resp_cache.get(k)
    if v is None:
        if len(_resp_cache) > 5000:
            _resp_cache.clear()
        v = fn()
        _resp_cache[k] = v
    return v


def now_iso():
    return datetime.now().isoformat(timespec="seconds")


UZ_DEC = re.compile(r"(?<=\d)\.(?=\d)")
UZ_DATE = re.compile(r"\b\d{1,2}\.\d{1,2}\.\d{4}\b")


def uz(text):
    """O'zbekcha matnda o'nlik vergul: 0.3% -> 0,3%. Raqamli maydonlarga qo'llanmaydi."""
    if not isinstance(text, str):
        return text
    # sanalar (01.12.2026) o'zgarmasin: faqat sanadan tashqari bo'laklarga qo'llanadi
    parts = UZ_DATE.split(text)
    dates = UZ_DATE.findall(text)
    out = UZ_DEC.sub(",", parts[0])
    for d, rest in zip(dates, parts[1:]):
        out += d + UZ_DEC.sub(",", rest)
    return out


def decision_status(st, lots):
    """Eng oxirgi inspektor qarori -> 'investigate' | 'info_request' | 'dismissed' | 'open'."""
    last = None
    for lot in lots:
        for e in st.get("decisions", {}).get(lot, []):
            if last is None or e["at"] > last["at"]:
                last = e
    if last is None:
        return "open"
    if last["action"] == "info_request":
        return "info_request"
    return "investigate" if last["action"] == "investigate" else "dismissed"


def last_decision(st, lots):
    last = None
    for lot in lots:
        for e in st.get("decisions", {}).get(lot, []):
            if last is None or e["at"] > last["at"]:
                last = e
    return last


def reported_lots(st):
    return {lot for lot, evs in st.get("commission", {}).items() if evs and evs[-1]["action"] == "report"}


# ====================================================================== yordamchilar
Role = Literal["inspector", "commission"]


def is_masked(role, masked):
    return True if role == "commission" else bool(masked)


def firm_id(key):
    from app.pipeline.common import SALT
    return "F-" + hashlib.sha256((SALT + "|firm|" + str(key)).encode("utf-8")).hexdigest()[:8].upper()


def lot_or_404(lot_id):
    if lot_id not in store.L.index:
        raise HTTPException(404, f"Lot topilmadi: {lot_id}")
    return store.L.loc[lot_id]


def chips(codes_csv, role):
    codes = [c for c in (codes_csv or "").split(",") if c]
    if role == "commission":
        codes = [c for c in codes if c in store.commission_codes]
    return [dict(code=c, family=store.signals_cat[c]["family"], label=store.signals_cat[c]["label"])
            for c in codes[:3]]


def _item_static(r, role, m, members):
    key = (tuple(members.lot_id), role, m)
    v = store.item_static.get(key)
    if v is None:
        hrs = members.hours_to_contract.dropna()
        v = dict(
            lot_id=r.lot_id, trade_id=int(r.trade_id), title=r.title,
            customer=r.customer_masked if m else r.customer_name,
            region=_clean(r.region), region_name=_clean(r.region_name), sector=_clean(r.sector),
            amount_som=float(members.amount_som.fillna(0).sum()),
            score=int(members.score.max()) if role == "inspector" else None,
            **({"score_raw": round(float(members.score_raw.max()), 2),
                "ai_top_pct": _clean(float(members.pu_top_pct.min())) if members.pu_top_pct.notna().any() else None,
                "ai_top_decile": bool(members.pu_top_pct.notna().any() and members.pu_top_pct.min() <= 10)}
               if role == "inspector" else
               {"facts_count": len([c for c in (r.codes_commission or "").split(",") if c in store.commission_codes])}),
            signals=chips(r.codes, role) if role == "inspector" else [],
            hours_to_contract=_clean(float(hrs.min())) if len(hrs) else None,
            has_protocol=bool(r.has_protocol),
            n_participants=int(r.n_participants),
            protocol_date=_clean(r.protocol_date),
            batch_size=int(len(members)),
            batch_lot_ids=members.lot_id.tolist(),
        )
        store.item_static[key] = v
    return v


def queue_item(r, role, masked, reported, members=None, st=None):
    """r = holatning vakil loti (eng yuqori balli). members = shu holatga (batch) kirgan lotlar (tartiblangan).
    Statik qism xotirada; har so'rovda faqat holat (status / komissiya belgisi) hisoblanadi."""
    m = is_masked(role, masked)
    if members is None or not len(members):
        members = store.L.loc[[r.lot_id]]
    item = dict(_item_static(r, role, m, members))
    item["from_commission"] = any(x in reported for x in item["batch_lot_ids"])
    st = st if st is not None else load_state()
    if role == "inspector":
        item["status"] = decision_status(st, item["batch_lot_ids"])
    else:
        own = st.get("commission", {}).get(r.lot_id) or []
        item["commission_action"] = own[-1]["action"] if own else None
    return item


def _case_rep(g):
    """Holatning vakil loti va tartiblangan lotlari (xotirada)."""
    key = tuple(sorted(g.lot_id))
    v = store.case_rep.get(key)
    if v is None:
        gs = g.sort_values(["score", "pool_rank"], ascending=[False, True])
        v = (next(gs.itertuples()), gs)
        store.case_rep[key] = v
    return v


def filter_lots(df, role, region, sector, family):
    if region:
        df = df[df.region == region]
    if sector:
        df = df[df.sector == sector]
    if family:
        fmap = store.fam_insp if role == "inspector" else store.fam_comm
        df = df[df.lot_id.map(lambda x: family in fmap.get(x, ())).astype(bool)]
    return df


def _top_cases(limit):
    """Holatga bog'liq bo'lmagan qism: faol oynadagi top-N holat (batch) va ularning lotlari."""
    memo = store.top_cases
    if limit not in memo:
        L = store.L
        pool = L[L.in_window & L.eligible & (L.score > 0)].sort_values("pool_rank")
        order = list(dict.fromkeys(pool.case_id))[:limit]
        memo[limit] = [(bid, pool[pool.case_id == bid]) for bid in order]
    return memo[limit]


def inspector_cases(st, limit=DEFAULT_N):
    """Bugungi inspektor navbati (filtrsiz): [(batch_id, lotlar DataFrame)].
    Tartib: komissiyadan kelgan OCHIQ holatlar -> top-N dan ochiq holatlar -> qaror qilingan holatlar (ball bo'yicha)."""
    L = store.L
    rep = reported_lots(st)
    top = _top_cases(limit)
    top_ids = {bid for bid, _ in top}
    comm = []
    for bid in dict.fromkeys(L.loc[[x for x in rep if x in L.index], "case_id"]):
        if bid in top_ids:
            g = dict(top)[bid]
        else:
            g = L[(L.case_id == bid) & (L.in_window | L.lot_id.isin(rep))]
        comm.append((bid, g))
    comm.sort(key=lambda x: -x[1].score.max())
    comm_ids = {bid for bid, _ in comm}
    allc = comm + [c for c in top if c[0] not in comm_ids]
    status = {bid: decision_status(st, g.lot_id.tolist()) for bid, g in allc}
    # "info_request" (qo'shimcha ma'lumot so'ralgan) — ish hali ochiq: navbatda qoladi, faqat nishon bilan
    active = ("open", "info_request")
    open_comm = [c for c in comm if status[c[0]] in active]
    open_top = [c for c in top if c[0] not in comm_ids and status[c[0]] in active]
    decided = sorted([c for c in allc if status[c[0]] not in active], key=lambda x: -x[1].score.max())
    return open_comm + open_top + decided


def build_queue(role, region=None, sector=None, family=None, from_commission=None, masked=1, limit=DEFAULT_N,
                customer=None):
    st = load_state()
    rep = reported_lots(st)
    L = store.L
    if role == "commission":
        df = L[L.in_window & L.has_protocol]
        if customer:
            df = df[df.customer_name.str.contains(customer, case=False, na=False, regex=False)]
        df = filter_lots(df, role, region, sector, family).sort_values("protocol_date", ascending=False)
        if from_commission is not None:
            df = df[df.lot_id.isin(rep) == from_commission]
        return [queue_item(r, role, masked, rep, st=st) for r in df.itertuples()]
    # Inspektor: navbat avval tanlanadi (top-N holat), filtrlar keyin qo'llanadi -> xaritadagi queue_count bilan mos.
    out = []
    for bid, g in inspector_cases(st, limit):
        rep_row, g = _case_rep(g)
        if region and rep_row.region != region:
            continue
        if sector and rep_row.sector != sector:
            continue
        if family and not len(filter_lots(g, role, None, None, family)):
            continue
        item = queue_item(rep_row, role, masked, rep, g, st)
        if from_commission is not None and item["from_commission"] != from_commission:
            continue
        out.append(item)
    return out


def merged_queue(role, region=None, sector=None, family=None, from_commission=None, masked=1, limit=DEFAULT_N,
                 customer=None):
    """build_queue + agent holatlari (faqat inspektor; komissiyaga hech narsa qo'shilmaydi).
    /api/queue, /api/overview (KPI "Navbatda" va top-5) va /api/map/events uchun bitta manba."""
    items = agent_feed.merge_queue(build_queue(role, region, sector, family, from_commission, masked, limit, customer),
                                   role, masked, region, sector, family, from_commission)
    if role == "inspector":
        items = [with_points(it) for it in items]
    return points.fix_wording(items)


def with_points(it):
    """Navbat qatoriga ochiq ball (api/points.py): paketdagi eng katta ball. Faqat inspektor."""
    best = (0, None, None)
    for lid in it.get("batch_lot_ids") or [it["lot_id"]]:
        t = points.lot_brief(lid)
        if t[0] > best[0]:
            best = t
    return dict(it, points_total=best[0], points_band=best[1], points_reason=best[2])


def agent_version(role):
    """Kesh kaliti uchun: agent ma'lumoti yangilansa inspektor javoblari qayta hisoblanadi."""
    return agent_feed.version() if role == "inspector" else 0


# ====================================================================== endpointlar
@app.get("/api/health")
def health():
    return dict(status="ok", data_as_of=store.meta["data_as_of"], lots=store.meta["lots"],
                protocols=store.meta["protocols"])


@app.get("/api/overview")
def overview(role: Role = "inspector", masked: int = 1):
    return cached_json(("overview", role, bool(masked), agent_version(role)), lambda: _overview(role, masked))


def _overview(role, masked):
    st = load_state()
    n_reports = len(reported_lots(st))
    m = store.meta
    tr = store.trend[store.trend.role == role]
    trend = [dict(month=r.month, narx=float(r.narx), ishtirok=float(r.ishtirok), vaqt=float(r.vaqt),
                  boglanish=float(r.boglanish) if role == "inspector" else 0.0) for r in tr.itertuples()]
    q = merged_queue(role, masked=masked)        # /navbat bilan bir xil qatorlar (agent qatorlari ham)
    if role == "inspector":
        qc = {}
        for x in q:
            if x["region"]:
                qc[x["region"]] = qc.get(x["region"], 0) + 1
        regions = [dict(code=r.code, name=r.name, deals=int(r.deals), low_comp_share=float(r.low_comp_share),
                        queue_count=qc.get(r.code, 0), risky_count=int(r.risky_count)) for r in store.regions.itertuples()]
        arcs = [{"group_id": a["group_id"], "from": a["from"], "to": a["to"], "lots": int(a["lots"]),
                 "amount_som": float(a["amount_som"])} for a in store.arcs.to_dict("records")]
        kpis = dict(new_protocols_today=m["new_protocols_today"], new_protocols_delta_pct=m["new_protocols_delta_pct"],
                    queue_size=len(q), watch_amount_som=float(store.L[store.L.in_window & store.L.in_watch].amount_som.sum()),
                    commission_reports=n_reports)
        totals = dict(lots=m["lots"], protocols=m["protocols"], red_share_population=m["red_share_population"])
    else:
        # Komissiya: faqat ochiq faktlar. Xarita, yoylar, ball ulushlari yo'q.
        regions, arcs = [], []
        kpis = dict(new_protocols_today=m["new_protocols_today"], new_protocols_delta_pct=m["new_protocols_delta_pct"],
                    queue_size=len(q), watch_amount_som=0, commission_reports=n_reports)
        totals = dict(lots=m["lots"], protocols=m["protocols"], red_share_population=0)
    kt = kpi_trends(st)
    if role == "commission":
        kt = dict(months=kt["months"], new_protocols=kt["new_protocols"], queue=[0] * 12, watch_amount=[0.0] * 12,
                  commission_reports=kt["commission_reports"])
    return dict(data_as_of=m["data_as_of"], kpis=kpis, kpi_trends=kt, regions=regions, arcs=arcs, queue_top=q[:5],
                signal_trend=trend, totals=totals, role=role, disclaimer=DISCLAIMER)


@app.get("/api/queue")
def queue(role: Role = "inspector", region: Optional[str] = None, sector: Optional[str] = None,
          family: Optional[Literal["narx", "ishtirok", "vaqt", "boglanish"]] = None,
          from_commission: Optional[bool] = None, masked: int = 1, limit: int = Query(DEFAULT_N, ge=1, le=200),
          customer: Optional[str] = None):
    if role == "commission" and family == "boglanish":
        return []
    # agent holatlari (faqat inspektor): agent_feed.merge_queue; kesh kaliti agent ma'lumoti versiyasi bilan
    return cached_json(("queue", role, region, sector, family, from_commission, bool(masked), limit, customer,
                        agent_version(role)),
                       lambda: merged_queue(role, region, sector, family, from_commission, masked, limit, customer))


CROSSCHECK = {"always_loser_pair": ("nt_cover_pair", "cover_pair"),
              "decorative_bid": ("nt_decorative_bidder", "decorative_bidder"),
              "perennial_runner_up": ("nt_perennial_runner_up", "perennial_runner_up")}


def ai_priority(top_pct):
    if top_pct is None or pd.isna(top_pct):
        return None
    t = int(top_pct)
    return dict(top_pct=t, top_decile=t <= 10, text=f"AI: birinchi tekshirish — yuqori {t}%",
                source="NeoTech v2 PU modeli (Risk), MIT",
                note="Faqat tekshirish tartibi uchun; ballga kirmaydi va 'qizil' belgi emas.")


def _signal_cards(lot, role, m):
    rows = store.S_by_lot.get(lot.lot_id)
    fired = {} if rows is None else {r.code: r for r in rows.itertuples()}
    out = {f: [] for f in FAMILIES}
    for code, s in store.signals_cat.items():
        if role == "commission" and code not in store.commission_codes:
            continue
        applicable = (bool(lot.has_protocol) if s["needs"] == "protocol" else
                      (lot.lot_id in store.registry) if s["needs"] == "registry" else True)
        card = dict(code=code, family=s["family"], label=s["label"], definition=uz(s["definition"]),
                    applicable=applicable)
        card["vm653"] = vm653.refs(code)
        if s.get("source"):
            card["source"] = s["source"]
        if role == "inspector" and code in CROSSCHECK:
            col, key = CROSSCHECK[code]
            val = getattr(lot, col, None)
            card["crosscheck_neotech"] = None if val is None or pd.isna(val) else dict(
                key=key, fired=bool(int(val)), source="NeoTech v2 (Risk), MIT",
                note="NeoTech v2 modelining o'xshash signali (solishtirish uchun; ballga kirmaydi)")
        if role == "inspector":
            card["weight"] = s["weight"]
            card["check_uz"] = vm653.CHECK_GENERIC.get(code)
        if code in fired:
            r = fired[code]
            ev = json.loads(r.ev_mask if m else r.ev_raw)
            card.update(fired=True, explanation=uz(r.expl_mask if m else r.expl_raw), evidence=ev)
            if role == "inspector":
                card["check_uz"] = uz(vm653.check_text(code, ev))
        elif applicable:
            card.update(fired=False, explanation="Belgi topilmadi.", evidence=None)
        else:
            card.update(fired=None, evidence=None,
                        explanation=("Reestr bu lot uchun hali tekshirilmagan." if s["needs"] == "registry"
                                     else "Bayonnoma ma'lumoti yo'q — bu signal hisoblanmadi."))
        out[s["family"]].append(card)
    for f in out:
        out[f].sort(key=lambda c: (c["fired"] is not True, -store.signals_cat[c["code"]]["weight"]))
    return out


@app.get("/api/lots/{lot_id}")
def lot_detail(lot_id: str, role: Role = "inspector", masked: int = 1):
    if lot_id not in store.L.index and role == "inspector":
        # faqat agent topgan lot (bizning ma'lumotda yo'q): "Agent topgan lot" ko'rinishi. Komissiyaga — 404.
        only = cached(("agent_lot", lot_id, bool(masked), agent_version(role)),
                      lambda: _agent_only_lot(lot_id, masked), state_dep=False)
        if only is not None:
            return only
    lot_or_404(lot_id)
    return cached(("lot", lot_id, role, bool(masked), agent_version(role)),
                  lambda: points.fix_wording(_lot_detail(lot_id, role, masked)))


def _safe_registry(reg):
    """Reestr bloki: yakka tadbirkor (YTT / ЧП / YaTT) nomi doim taxallusda (demo niqobidan qat'i nazar)."""
    if not reg:
        return reg
    out = dict(reg)
    for side in ("winner", "reserve"):
        f = out.get(side)
        if isinstance(f, dict) and f.get("address"):
            # to'liq manzil (uy/xonadon) chiqmaydi: faqat viloyat va tuman/shahar qoladi
            m = re.search(r"^(.*?\b(?:tuman|shahar)\b)", str(f["address"]))
            f = out[side] = dict(f, address=m.group(1) if m else None)
        if isinstance(f, dict) and f.get("name"):
            stir = str(f.get("stir") or "")
            masked = mask_individual(f["name"], "S:" + stir if stir else None)
            if masked != f["name"]:
                out[side] = dict(f, name=masked, stir=None, individual=True)
    return out


def _agent_only_lot(lot_id, masked):
    out = agent_feed.agent_only_lot(lot_id, masked)
    if out is None:
        return None
    return points.fix_wording(dict(out, points=points.lot_points(lot_id)))


def batch_lots(lot_id):
    bid = store.L.at[lot_id, "batch_id"]
    return store.batch_members.get(bid, [lot_id])


def _lot_detail(lot_id, role, masked):
    r = lot_or_404(lot_id)
    m = is_masked(role, masked)
    st = load_state()
    rep = reported_lots(st)
    proto = store.P.loc[lot_id] if lot_id in store.P.index else None
    start = float(proto["start"]) if proto is not None and pd.notna(proto["start"]) else float(r.start_amount)

    bids = []
    b = store.bids.get(lot_id)
    if b is not None:
        b = b.sort_values(["is_winner", "is_reserve", "final"], ascending=[False, False, False])
        for x in b.itertuples():
            tot = x.total if pd.notna(x.total) and x.total > 0 else None
            vr = (x.vat / x.novat) if pd.notna(x.vat) and pd.notna(x.novat) and x.novat else None
            bids.append(dict(
                firm_id=firm_id(x.key), name=x.firm_masked if m else x.firm,
                price=_clean(x.eval if pd.notna(x.eval) and x.eval > 0 else x.novat), price_total=_clean(tot),
                vat=_clean(x.vat), pct_of_start=_clean(tot / start * 100) if tot and start else None,
                tech=_clean(x.tech), final=_clean(x.final),
                submitted_at=_clean(x.submitted), is_winner=bool(x.is_winner), is_reserve=bool(x.is_reserve),
                qualified=bool(x.qualified), vat_anomaly=bool(vr is not None and 0 < vr < 0.01)))

    timeline = []
    for x in bids:
        if x["submitted_at"]:
            timeline.append(dict(at=x["submitted_at"], kind="bid", label=f"Taklif topshirildi: {x['name']}"))
    if proto is not None:
        timeline.append(dict(at=_clean(proto["proto_dt"]), kind="protocol", label="Bayonnoma shakllantirildi"))
    d = store.deals.get(lot_id)
    if d is not None:
        for x in d.sort_values(["dt", "deal_id"]).itertuples():
            timeline.append(dict(at=_clean(x.dt), kind="deal",
                                 label=f"{x.status_uz}: {x.winner_masked if m else x.winner_name}"))
    audit = []
    for e in st.get("audit", []):
        if e["lot_id"] != lot_id and lot_id not in (e.get("batch_lot_ids") or []):
            continue
        if role == "commission" and e["role"] != "commission":
            continue
        audit.append(e)
        lbl = {"report": "Komissiya xabar berdi", "no_signal": "Komissiya: belgi yo'q, davom etildi",
               "investigate": "Inspektor: tekshiruvga yuborildi",
               "info_request": "Inspektor: qo'shimcha ma'lumot so'raldi", "dismiss": "Inspektor: yopildi"}
        label = lbl.get(e["action"], e["action"])
        if e.get("package_note"):
            label += f" — {e['package_note']}"
        timeline.append(dict(at=e["at"], kind=e["role"], label=label))
    timeline.sort(key=lambda e: e["at"] if isinstance(e["at"], str) else "")

    pair_history = []
    pp = store.pairs.get(lot_id)
    if pp is not None:
        for x in pp.sort_values("together", ascending=False).itertuples():
            hist = json.loads(x.history)
            pair_history.append(dict(
                a=x.a_masked if m else x.a_name, b=x.b_masked if m else x.b_name,
                a_id=firm_id(x.a_key), b_id=firm_id(x.b_key), together=int(x.together),
                a_wins=int(x.a_beats_b), b_wins=int(x.b_beats_a),
                history=[dict(lot_id=h["lot_id"], date=h["date"],
                              a_pct=None if h["a_ratio"] is None else round(h["a_ratio"] * 100, 2),
                              b_pct=None if h["b_ratio"] is None else round(h["b_ratio"] * 100, 2),
                              winner=h["winner"]) for h in hist]))

    out = dict(
        lot_id=lot_id, trade_id=int(r.trade_id), title=r.title,
        customer=r.customer_masked if m else r.customer_name,
        region=_clean(r.region), region_name=_clean(r.region_name), sector=_clean(r.sector),
        start_amount=_clean(r.start_amount), contract_amount=_clean(r.contract_amount), currency=r.currency,
        amount_som=_clean(r.amount_som), n_participants=int(r.n_participants), price_drop=_clean(r.price_drop),
        status=r.status_uz, protocol_date=_clean(r.protocol_date), lot_url=r.lot_url,
        has_protocol=bool(r.has_protocol), valuation=_clean(proto["valuation"]) if proto is not None else None,
        protocol_source=_clean(proto["source"]) if proto is not None else None,
        in_window=bool(r.in_window), hours_to_contract=_clean(r.hours_to_contract),
        winner=r.winner_masked if m else r.winner_name,
        batch_size=int(r.batch_size),
        batch_lot_ids=batch_lots(lot_id),
        timeline=timeline, disclaimer=DISCLAIMER,
        registry=_safe_registry(store.registry.get(lot_id)),   # moslik belgilari; YTT nomi taxallusda (faqat inspektor)
    )
    if role == "commission":
        # Komissiya: faqat ochiq faktlar. Signal kodlari, og'irliklar, oilalar, ball va inspektor jurnali yo'q.
        # Bog'liqlik (reestr) ham yo'q: registry bloki va reestr faktlari olib tashlanadi.
        out.pop("registry", None)
        out["bids"] = [dict(firm_id=x["firm_id"], name=x["name"], price=x["price"], price_total=x["price_total"],
                            pct_of_start=x["pct_of_start"], submitted_at=x["submitted_at"],
                            is_winner=x["is_winner"], is_reserve=x["is_reserve"]) for x in bids]
        out["pair_facts"] = [dict(a=p["a"], b=p["b"], together=p["together"],
                                  text=f"{p['a']} va {p['b']} avval {p['together']} ta alohida xaridda birga qatnashgan.")
                             for p in pair_history]
        rows = store.S_by_lot.get(lot_id)
        facts = []
        if rows is not None:
            for x in rows.itertuples():
                if x.code in store.commission_codes:
                    facts.append(uz(x.expl_mask))
        out["facts"] = facts
        own = [e for e in st.get("commission", {}).get(lot_id, [])]
        out["my_actions"] = own
        out["commission_action"] = own[-1] if own else None
        return out
    signals = _signal_cards(r, role, m)
    out.update(bids=bids, pair_history=pair_history, signals=signals, audit=audit)
    score, score_raw = int(r.score), round(float(r.score_raw), 2)
    ag = agent_feed.lot_overlay(lot_id)     # faqat inspektor: agent boyitgan lot (navbatdagi ball bilan bir xil)
    if ag:
        c = ag["case"]
        if out.get("registry") is None:
            wn = next((x["name"] for x in bids if x["is_winner"]), None)
            rn = next((x["name"] for x in bids if x["is_reserve"]), None)
            out["registry"] = agent_feed.agent_registry(c, wn, rn)
        for code in ag["added"]:
            card = next((x for x in signals[store.signals_cat[code]["family"]] if x["code"] == code), None)
            if card is None:
                continue
            expl, check = agent_feed.agent_card_text(c, code)
            card.update(fired=True, applicable=True, explanation=uz(expl), evidence=dict(source="agent"),
                        source_agent=agent_feed.CREDIT, check_uz=uz(check) if check else card.get("check_uz"))
        for f in signals:
            signals[f].sort(key=lambda x: (x["fired"] is not True, -store.signals_cat[x["code"]]["weight"]))
        if ag["score"] > score:
            score, score_raw = ag["score"], ag["score_raw"]
        out.update(agent=agent_feed.lot_block(c), registry_evaluated_at=agent_feed.registry_evaluated_at(c),
                   score_ours=int(r.score))
    fired = [c for f in FAMILIES for c in signals[f] if c["fired"] is True]
    fired.sort(key=lambda c: -c["weight"])
    out.update(
        score=score, score_raw=score_raw, pool_rank=_clean(r.pool_rank),
        score_sum=round(float(r.score_sum), 2), eligible=bool(r.eligible), recurring_low_value=bool(r.recurring_low_value), in_queue=bool(r.in_queue), in_watch=bool(r.in_watch),
        from_commission=lot_id in rep, top_reasons=[c["explanation"] for c in fired[:3]],
        groups=[dict(group_id=g, kind=store.G.loc[g, "kind"]) for g in (r.group_ids or "").split(",")
                if g and g in store.G.index],
        connectors=[dict(code="ip_phone_founder", family="boglanish", label="IP, telefon, ta'sischi",
                         status="ulanish_kerak",
                         explanation="Ma'lumot yopiq. Qo'mita IP-manzil, telefon va ta'sischilar bazasini ulasa "
                                     "ishlaydi.", vm653=vm653.connector_refs(),
                         check_uz="UZEX'dan takliflar yuborilgan IP va ERI ma'lumotini, reyestrdan manzil va "
                                  "telefonlarni so'rang.")],
        decision=last_decision(st, batch_lots(lot_id)),
        status_decision=decision_status(st, batch_lots(lot_id)),
        case_status=decision_status(st, batch_lots(lot_id)),
        report_url=f"/api/lots/{lot_id}/report.pdf?role=inspector",
        ai_priority=ai_priority(r.pu_top_pct),
        points=points.lot_points(lot_id),     # ochiq ball (faqat inspektor; komissiya tarmog'i yuqorida qaytadi)
    )
    return out


# ====================================================================== qidiruv
_CYR = {"а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "j", "з": "z", "и": "i", "й": "y",
        "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f",
        "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sh", "ъ": "", "ы": "i", "ь": "", "э": "e", "ю": "yu",
        "я": "ya", "ў": "o", "қ": "k", "ғ": "g", "ҳ": "h", "q": "k", "x": "h",
        "'": "", "`": "", "\u02bb": "", "\u02bc": "", "\u2018": "", "\u2019": "", '"': "", "«": "", "»": ""}
_TR = str.maketrans(_CYR)
_NONALNUM = re.compile(r"[^0-9a-z]+")


def norm_text(t):
    """Kirill/lotin farqisiz qo'pol shakl: 'Жиззах' ~ 'Jizzax', "O'zbek" ~ 'Узбек'."""
    t = str(t or "").lower().translate(_TR).replace("zh", "j").replace("kh", "h")
    return _NONALNUM.sub(" ", t).strip()


def _search_index(masked):
    key = "m" if masked else "r"
    if key in store._search:
        return store._search[key]
    L = store.L
    uniq = {}

    def nt(v):
        if v not in uniq:
            uniq[v] = norm_text(v)
        return uniq[v]

    w_ind = (L.winner_masked != L.winner_name).values
    lots = pd.DataFrame(dict(
        lot_id=L.lot_id.values,
        title=[nt(x) for x in L.title.values],
        customer=[nt(x) for x in (L.customer_masked if masked else L.customer_name).values],
        customer_stir=L.customer_stir.astype(str).values,
        winner=[nt(x) for x in (L.winner_masked if masked else L.winner_name).values],
        winner_stir=[k[2:] if str(k).startswith("S:") and not (masked and ind) else ""
                     for k, ind in zip(L.winner_key.values, w_ind)],
    ))
    B = store.B
    bn = B.firm_masked if masked else B.firm
    bidx = pd.DataFrame(dict(lot_id=B.lot_id.values, name=[nt(x) for x in bn.values],
                             stir=[k[2:] if str(k).startswith("S:") and not (masked and fm != f) else ""
                                   for k, fm, f in zip(B.key.values, B.firm_masked.values, B.firm.values)]))
    D = store.D
    w = D.groupby("w").agg(name=("winner_name", "first"), masked_name=("winner_masked", "first"),
                           deals=("deal_id", "size"))
    b = B.groupby("key").agg(name=("firm", "first"), masked_name=("firm_masked", "first"), bids=("lot_id", "size"))
    F = w.join(b[["bids"]], how="outer")
    F["deals"] = F.deals.fillna(0)
    F["bids"] = F.bids.fillna(0)
    miss = F.name.isna()
    F.loc[miss, "name"] = b.name.reindex(F.index[miss]).values
    F.loc[miss, "masked_name"] = b.masked_name.reindex(F.index[miss]).values
    F["individual"] = F.masked_name != F.name
    F["disp"] = F.masked_name if masked else F.name
    F["n"] = [nt(x) for x in F.disp.values]
    F["stir"] = [k[2:] if str(k).startswith("S:") and not (masked and ind) else None
                 for k, ind in zip(F.index, F.individual)]
    groups_of = {}
    for e in store.GE.itertuples():
        for k in (e.src, e.dst):
            groups_of.setdefault(k, set()).add(e.group_id)
    F["groups"] = [sorted(groups_of.get(k, ())) for k in F.index]
    store._search[key] = (lots, bidx, F)
    return store._search[key]


@app.get("/api/search")
def search(q: str = "", role: Role = "inspector", masked: int = 1, limit: int = Query(20, ge=1, le=20)):
    return cached(("search", q.strip().lower(), role, bool(masked), limit), lambda: _search(q, role, masked, limit),
                  state_dep=False)


def _search_arrays(masked):
    """Qidiruv uchun oddiy Python ro'yxatlari va numpy massivlari (pandas str.contains dan ~10x tez)."""
    key = "arr_m" if masked else "arr_r"
    if key not in store._search:
        lots, bidx, F = _search_index(masked)
        L = store.L.loc[lots.lot_id.values]
        bid_pos = {}
        pos_of = {lid: i for i, lid in enumerate(lots.lot_id.values)}
        for lid, nm, st_ in zip(bidx.lot_id.values, bidx.name.values, bidx.stir.values):
            bid_pos.setdefault(lid, []).append((nm, st_))
        store._search[key] = dict(
            lot_id=lots.lot_id.tolist(), title=lots.title.tolist(), customer=lots.customer.tolist(),
            winner=lots.winner.tolist(), customer_stir=lots.customer_stir.tolist(), winner_stir=lots.winner_stir.tolist(),
            bidders=[(pos_of[lid], v) for lid, v in bid_pos.items() if lid in pos_of],
            in_window=L.in_window.to_numpy(bool), has_protocol=L.has_protocol.to_numpy(bool),
            score=L.score.to_numpy(), pdate=L.protocol_date.astype("int64").to_numpy(),
            fn=F.n.tolist(), fstir=F.stir.tolist(), fdeals=F.deals.to_numpy(), fbids=F.bids.to_numpy())
    return store._search[key]


def _search(q, role, masked, limit):
    m = is_masked(role, masked)
    raw = q.strip()
    nq = norm_text(raw)
    d = raw.replace(" ", "")
    digits = d.isdigit()
    if len(nq) < 2 and not digits:
        return dict(query=raw, lots=[], firms=[])
    A = _search_arrays(m)
    n = len(A["lot_id"])
    match = [None] * n

    def mark(idx_iter, why):
        for i in idx_iter:
            if match[i] is None:
                match[i] = why

    if digits:
        mark((i for i, x in enumerate(A["lot_id"]) if d in x), "lot_id")
        mark((i for i, x in enumerate(A["customer_stir"]) if x == d), "customer_stir")
        mark((i for i, x in enumerate(A["winner_stir"]) if x == d), "winner_stir")
        mark((i for i, bl in A["bidders"] if any(st_ == d for _, st_ in bl)), "bidder_stir")
    if len(nq) >= 2:
        mark((i for i, x in enumerate(A["title"]) if nq in x), "title")
        mark((i for i, x in enumerate(A["customer"]) if nq in x), "customer")
        mark((i for i, x in enumerate(A["winner"]) if nq in x), "winner")
        mark((i for i, bl in A["bidders"] if any(nq in nm for nm, _ in bl)), "bidder")
    hits = np.array([i for i, x in enumerate(match) if x is not None], dtype=int)
    if role == "commission" and len(hits):
        hits = hits[A["in_window"][hits] & A["has_protocol"][hits]]
    if len(hits):
        exact = np.array([A["lot_id"][i] == d for i in hits])
        order = np.lexsort((A["pdate"][hits], A["score"][hits], A["in_window"][hits], exact))[::-1][:limit]
        hits = hits[order]
    out_lots = []
    for i in hits:
        r = store.L.loc[A["lot_id"][i]]
        item = dict(lot_id=r.lot_id, title=r.title, customer=r.customer_masked if m else r.customer_name,
                    region=_clean(r.region), region_name=_clean(r.region_name), amount_som=_clean(r.amount_som),
                    protocol_date=_clean(r.protocol_date), status=r.status_uz, in_window=bool(r.in_window),
                    has_protocol=bool(r.has_protocol), match=match[i])
        if role == "inspector":
            item["score"] = int(r.score)
            item["score_raw"] = round(float(r.score_raw), 2)
        out_lots.append(item)
    firms = []
    if role == "inspector":
        fh = [i for i, x in enumerate(A["fn"]) if (len(nq) >= 2 and nq in x) or (digits and A["fstir"][i] == d)]
        if fh:
            fh = np.array(fh)
            fh = fh[np.lexsort((A["fbids"][fh], A["fdeals"][fh]))[::-1][:limit]]
            _, _, F = _search_index(m)
            for i in fh:
                k = F.index[i]
                x = F.iloc[i]
                firms.append(dict(firm_id=firm_id(k), name=x.disp, stir=x.stir, deals=int(x.deals), bids=int(x.bids),
                                  group_id=x.groups[0] if x.groups else None, group_ids=x.groups))
    return dict(query=raw, lots=out_lots, firms=firms)


def kpi_trends(st):
    base = cached("kpi_base", _kpi_base, state_dep=False)
    rep = {}
    for lot, evs in st.get("commission", {}).items():
        for e in evs:
            if e["action"] == "report":
                p_ = str(pd.Timestamp(e["at"]).to_period("M"))
                rep[p_] = rep.get(p_, 0) + 1
    return dict(base, commission_reports=[int(rep.get(x, 0)) for x in base["months"]])


def _kpi_base():
    st = {}
    """12 oylik KPI qatorlari (data_as_of oyida tugaydi; joriy oy to'liq emas)."""
    asof = pd.Timestamp(store.meta["data_as_of"])
    months = pd.period_range(asof.to_period("M") - 11, asof.to_period("M"), freq="M")
    D = store.D
    newp = D.groupby(D.dt.dt.to_period("M")).lot_id.nunique()
    L = store.L
    T = store.meta["watch_threshold"]
    hot = L[L.score >= T]
    hm = pd.to_datetime(hot.first_protocol_date).dt.to_period("M")
    cases = hot.groupby(hm).batch_id.nunique()
    amt = hot.groupby(hm).amount_som.sum()
    rep = {}
    for lot, evs in st.get("commission", {}).items():
        for e in evs:
            if e["action"] == "report":
                p_ = pd.Timestamp(e["at"]).to_period("M")
                rep[p_] = rep.get(p_, 0) + 1
    return dict(months=[str(x) for x in months],
                new_protocols=[int(newp.get(x, 0)) for x in months],
                queue=[int(cases.get(x, 0)) for x in months],
                watch_amount=[float(amt.get(x, 0.0)) for x in months],
                commission_reports=[int(rep.get(x, 0)) for x in months])


def _report_history(lot_id):
    """Juftlik tarixi PDF uchun: faqat oldingi bayonnomalar, har qatorda ikkala firmaning haqiqiy natijasi."""
    pp = store.pairs.get(lot_id)
    if pp is None or not len(pp):
        return [], {}
    pp = pp.sort_values("together", ascending=False).head(2)
    letters, legend = {}, {}
    for x in pp.itertuples():
        for k, nm in ((x.a_key, x.a_masked), (x.b_key, x.b_masked)):
            if k not in letters:
                letters[k] = "ABCD"[len(letters)]
                legend[letters[k]] = nm

    def status(lot, key):
        b = store.bids.get(lot)
        if b is None:
            return "?"
        r = b[b.key == key]
        if not len(r):
            return "?"
        r = r.iloc[0]
        return "g'olib" if r.is_winner else ("zahira g'olib" if r.is_reserve else "yutqazdi")

    rows, seen = [], set()
    for x in pp.itertuples():
        for h in json.loads(x.history):
            if (h["lot_id"], x.a_key, x.b_key) in seen:
                continue
            seen.add((h["lot_id"], x.a_key, x.b_key))
            title = store.L.at[h["lot_id"], "title"] if h["lot_id"] in store.L.index else h["lot_id"]
            res = f"{letters[x.a_key]} — {status(h['lot_id'], x.a_key)}, {letters[x.b_key]} — {status(h['lot_id'], x.b_key)}"
            rows.append(dict(date=h["date"], lot_id=h["lot_id"], title=str(title).strip(), result=res))
    rows.sort(key=lambda r: (r["date"], r["lot_id"]))
    return rows[-7:], legend


_DEMO_QUOTES = re.compile(r"[\"'`«»“”„‘’ʻʼ]")
_DEMO_FORM = (r"(?:MCHJ|MChJ|XK|QK|OK|ICHK|AJ|DUK|YaTT|YTT|OOO|ООО|ЧП|ИП|АО|LLC|"
              r"Masuliyati cheklangan jamiyati|mas['‘’ʻ]?uliyati cheklangan jamiyati)")
_DEMO_FORM_WORD = re.compile(r"(^|\s)" + _DEMO_FORM + r"(?=\s|$)", re.I)


def _demo_mask(detail, hist, legend):
    """Demo niqobi for the PDF: every supplier firm name -> "Firma A/B…" (letters as on the lot page:
    bids by % of start price ascending). Works on a deep copy; the cached lot payload is not touched."""
    import copy
    detail, hist, legend = copy.deepcopy(detail), copy.deepcopy(hist), copy.deepcopy(legend)
    labels = {}

    def norm(n):
        return re.sub(r"\s+", " ", _DEMO_QUOTES.sub("", str(n))).strip().upper()

    def add(n):
        if n and norm(n) and norm(n) not in labels:
            i = len(labels)
            labels[norm(n)] = (n, f"Firma {chr(65 + i) if i < 26 else 'A' + str(i - 25)}")

    for b in sorted(detail.get("bids") or [], key=lambda b: (b.get("pct_of_start") is None, b.get("pct_of_start") or 0)):
        add(b.get("name"))
    add(detail.get("winner"))
    reg = detail.get("registry") or {}
    for side in ("winner", "reserve"):
        add((reg.get(side) or {}).get("name"))
    for ph in detail.get("pair_history") or []:
        add(ph.get("a"))
        add(ph.get("b"))
    for v in (legend or {}).values():
        add(v)
    pats = []
    for raw, lab in labels.values():
        core = re.sub(r"\s+", " ", _DEMO_FORM_WORD.sub(" ", _DEMO_QUOTES.sub(" ", str(raw)))).strip()
        if len(core) >= 4:
            body = r"[\s\"'«»“”‘’]+".join(re.escape(w) for w in core.split(" "))
            pats.append((len(core), re.compile(r"(?:" + _DEMO_FORM + r"\s+)?(?:[\"'«“‘]\s*)?" + body +
                                               r"(?:\s*[\"'»”’])?(?:\s+" + _DEMO_FORM + r")?", re.I), lab))
    pats.sort(key=lambda x: -x[0])

    def sub(x):
        if isinstance(x, str):
            for _, rx, lab in pats:
                x = rx.sub(lab, x)
            return x
        if isinstance(x, list):
            return [sub(v) for v in x]
        if isinstance(x, dict):
            return {k: sub(v) for k, v in x.items()}
        return x

    detail = sub(detail)
    for b in detail.get("bids") or []:
        if b.get("name") and not str(b["name"]).startswith("Firma "):
            b["name"] = labels.get(norm(b["name"]), (None, "Firma ?"))[1]
    for side in ("winner", "reserve"):
        f = (detail.get("registry") or {}).get(side)
        if f:
            f["stir"] = None
    if detail.get("agent"):
        detail["agent"]["winner_stir"] = detail["agent"]["reserve_stir"] = None
    return detail, sub(hist), sub(legend)


@app.get("/api/lots/{lot_id}/report.pdf")
def report_pdf(lot_id: str, role: Role = "inspector", decision: Optional[Literal["investigate", "info_request", "dismiss"]] = None,
               reason: Optional[str] = None, demo: int = 0):
    if role == "commission":
        raise HTTPException(403, "Ma'lumotnoma faqat inspektor uchun.")
    from app.api.report import build_pdf
    lot_or_404(lot_id)                    # faqat agent topgan lot uchun ma'lumotnoma yo'q (manba: agent jurnali)
    detail = lot_detail(lot_id, role="inspector", masked=1)
    if decision:
        dec = dict(decision=decision, reason=(reason or "").strip() or None, at=None)
    else:
        dec = detail.get("decision")
    hist, legend = _report_history(lot_id)
    if demo:  # Demo niqobi on the page -> company names masked in the PDF too
        detail, hist, legend = _demo_mask(detail, hist, legend)
    pdf = build_pdf(detail, dec, hist, legend, store.meta["data_as_of"])
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="malumotnoma-{lot_id}.pdf"'})


def _gname(key, name, m):
    return mask_name(name, key) if m else name


@app.get("/api/groups")
def groups_list(role: Role = "inspector", kind: Optional[str] = None, limit: int = Query(50, ge=1, le=500)):
    if role == "commission":
        raise HTTPException(403, "Guruhlar faqat inspektor uchun.")
    return cached(("groups", kind, limit), lambda: _groups_list(kind, limit), state_dep=False)


def _groups_list(kind, limit):
    G = store.G if not kind else store.G[store.G.kind == kind]
    return [dict(group_id=g.group_id, kind=g.kind, n_firms=int(g.n_firms), lots=int(g.lots),
                 amount_som=float(g.amount_som)) for g in G.head(limit).itertuples()]


@app.get("/api/groups/{group_id}")
def group_detail(group_id: str, role: Role = "inspector", masked: int = 1):
    if role == "commission":
        raise HTTPException(403, "Guruhlar faqat inspektor uchun.")
    if group_id not in store.G.index:
        raise HTTPException(404, f"Guruh topilmadi: {group_id}")
    m = is_masked(role, masked)
    key = (group_id, m)
    if key not in store.group_cache:
        store.group_cache[key] = _group_detail(group_id, m)
    return store.group_cache[key]


def _group_detail(group_id, m):
    g = store.G.loc[group_id]
    etype = "refusal" if g.kind in ("refusal", "community") else "cobid_loss"
    E = store.GE[store.GE.group_id == group_id]
    GL = store.GL[store.GL.group_id == group_id]
    # tugunlar: a'zolar + qirralardagi barcha uchlar (hech bir uch nomsiz qolmasin)
    name_of = {}
    for k, n in json.loads(g.members):
        name_of[k] = _gname(k, n, m)
    for e in E.itertuples():
        name_of.setdefault(e.src, e.src_masked if m else e.src_name)
        name_of.setdefault(e.dst, e.dst_masked if m else e.dst_name)
    stats = {}
    for e in E.itertuples():
        stats.setdefault(e.src, [0, 0])[0] += int(e.lots)
        stats.setdefault(e.dst, [0, 0])[1] += int(e.lots)
    # net_id: the same firm's node id in /api/network (Tarmoq "Halqalar" highlights group firms); persons have none
    nodes = [dict(id=firm_id(k), label=name_of[k], name=name_of[k], lots_out=stats.get(k, [0, 0])[0],
                  lots_in=stats.get(k, [0, 0])[1], net_id=("s:" + str(k)[2:]) if str(k).startswith("S:") else None)
             for k in name_of]
    rel = {"refusal": "rad etdi, lot keyingisiga o'tdi", "cobid_loss": "birga qatnashdi; birinchisi yutdi, ikkinchisi yutqazdi"}
    edges = []
    for e in E.itertuples():
        edges.append({"source": firm_id(e.src), "target": firm_id(e.dst), "from": firm_id(e.src), "to": firm_id(e.dst),
                      "type": etype, "relation": rel[etype],
                      "source_label": name_of[e.src], "target_label": name_of[e.dst],
                      "from_name": name_of[e.src], "to_name": name_of[e.dst],
                      "lots": int(e.lots), "amount_som": float(e.amount_som), "lot_ids": json.loads(e.lot_ids),
                      "reciprocal": bool(e.reciprocal), "in_cycle": bool(e.in_cycle)})
    cycles = [[name_of.get(k, k) for k in c] for c in json.loads(g.cycle_list)]
    lots = []
    cust = (store.L.customer_masked if m else store.L.customer_name)
    for x in GL.sort_values("dt").itertuples():
        lots.append(dict(lot_id=x.lot_id, date=_clean(x.dt), title=_clean(x.title),
                         customer=cust.get(x.lot_id),
                         region=_clean(x.region), region_name=_clean(x.region_name), amount_som=_clean(x.amount_som),
                         type=etype, from_firm=name_of.get(x.src), to_firm=name_of.get(x.dst),
                         from_id=firm_id(x.src), to_id=firm_id(x.dst),
                         from_name=name_of.get(x.src), to_name=name_of.get(x.dst)))
    n_lots = len({x["lot_id"] for x in lots})
    if g.kind == "community":
        expl = (f"Louvain jamoasi: {int(g.n_firms)} ta firma rad etish tarmog'ida zich bog'langan, {n_lots} ta lot "
                f"uzatilgan ({int(g.reciprocal_pairs)} ta ikki tomonlama juftlik). Butun davr bo'yicha ta'riflovchi.")
    elif g.kind == "refusal":
        expl = (f"{int(g.n_firms)} ta firma {n_lots} ta lotni rad etish orqali bir-biriga uzatgan: "
                f"{int(g.repeated_pairs)} ta takroriy juftlik, {int(g.reciprocal_pairs)} ta ikki tomonlama, "
                f"{int(g.cycles)} ta halqa.")
    else:
        pairs_txt = "; ".join(f"{name_of[e.src]} yutgan, {name_of[e.dst]} yutqazgan ({int(e.lots)} marta)" for e in E.itertuples())
        expl = (f"{int(g.n_firms)} ta firma bayonnomalarda qayta-qayta birga qatnashgan va har juftlikda doim bir xil "
                f"firma yutqazgan ({n_lots} ta lot): {pairs_txt}.")
    regions = sorted({x["region"] for x in lots if x["region"]})
    return dict(group_id=group_id, kind=g.kind, edge_type=etype, n_firms=len(nodes), nodes=nodes, firms=nodes,
                edges=edges, cycles=cycles, total_amount_som=float(g.amount_som), lots=lots, n_lots=n_lots,
                regions=regions, explanation=uz(expl),
                note="Guruh butun davr bo'yicha ta'riflovchi; lot balliga faqat oldingi ma'lumot ta'sir qiladi.",
                disclaimer=DISCLAIMER)


class DecisionIn(BaseModel):
    decision: Literal["investigate", "info_request", "dismiss"]
    reason: str


class CommissionIn(BaseModel):
    action: Literal["report", "no_signal"]
    comment: Optional[str] = None


@app.post("/api/lots/{lot_id}/decision")
def decision(lot_id: str, body: DecisionIn, role: Role = "inspector"):
    if role == "commission":
        raise HTTPException(403, "Bu harakat faqat inspektor uchun.")
    lot_or_404(lot_id)
    reason = (body.reason or "").strip()
    if len(reason) < 10:
        raise HTTPException(422, "Sabab majburiy: kamida 10 belgi yozing.")
    members = batch_lots(lot_id)
    e = dict(at=now_iso(), lot_id=lot_id, role="inspector", action=body.decision, reason=reason)
    if len(members) > 1:
        e["batch_lot_ids"] = members
        e["package_note"] = f"Paket ({len(members)} lot) uchun qaror"
    with _lock:
        st = load_state()
        st.setdefault("decisions", {}).setdefault(lot_id, []).append(e)
        st.setdefault("audit", []).append(e)
        save_state(st)
    return dict(ok=True, lot_id=lot_id, decision=body.decision, at=e["at"], audit_entry=e,
                batch_lot_ids=members, case_status=decision_status(load_state(), members))


@app.post("/api/lots/{lot_id}/commission-report")
def commission_report(lot_id: str, body: CommissionIn):
    lot_or_404(lot_id)
    comment = (body.comment or "").strip() or None
    e = dict(at=now_iso(), lot_id=lot_id, role="commission", action=body.action, reason=comment)
    with _lock:
        st = load_state()
        st.setdefault("commission", {}).setdefault(lot_id, []).append(e)
        st.setdefault("audit", []).append(e)
        save_state(st)
    msg = "Xabar yuborildi va jurnalga yozildi." if body.action == "report" else "Jurnalga yozildi: belgi yo'q."
    return dict(ok=True, lot_id=lot_id, action=body.action, at=e["at"], message=msg)


def _uz_deep(o, key=None):
    """Matn maydonlarida o'nlik vergul (raqamli maydonlar o'zgarmaydi; sana/kod maydonlari tegilmaydi)."""
    if isinstance(o, dict):
        return {k: _uz_deep(v, k) for k, v in o.items()}
    if isinstance(o, list):
        return [_uz_deep(v, key) for v in o]
    if isinstance(o, str) and key not in ("data_as_of", "calib_cutoff", "code", "label"):
        return uz(o)
    return o


def _vm653_block():
    rows, summary, clauses = vm653.coverage_table(store.signals_cat)
    return dict(title="VM-653 qamrovi", citation=vm653.CITATION, source_note=vm653.SOURCE_NOTE,
                coverage=rows, summary=summary, clauses=clauses)


def _sources(m):
    n = f"{m.get('deals', 0):,}".replace(",", " ")
    return [
        dict(id="etender", name="etender.uzex.uz", what=f"Bitimlar ({n} ta, {m.get('deals_date_from', '')} dan)",
             used_in=["overview", "queue", "lot", "groups", "eda", "pdf"], credit="Manba: etender.uzex.uz"),
        dict(id="icppa", name="xarid.icppa.uz", what="Elektron do'kon va to'g'ridan-to'g'ri xaridlar (icppa_lots)",
             used_in=["queue", "lot", "methodology"], credit="Manba: xarid.icppa.uz (manba ko'rsatilishi shart)",
             note="'Egallangan buyurtmachi' (kontekst) signalida ishlatiladi: g'olibning ENKT sinfi x viloyat bozorida "
                  "oldingi 12 oyda kamida 3 xil sotuvchi bormi (icppa 2025-11 dan)."),
        dict(id="neotech", name="NeoTech jamoasi (Risk), MIT",
             what=("Maskalangan bitimlar jadvali, bayonnomalar (" + str(m.get("protocol_sources", {}).get("neotech_full", 0))
                   + " ta), lot_scores v2 signallari (komissiya konsentratsiyasi, yangi firma g'olib), PU tartibi"),
             used_in=["queue", "lot", "eda", "methodology", "pdf"], credit="Bayonnomalar va reestr signallari: NeoTech jamoasi (Risk), MIT"),
        dict(id="orginfo", name="orginfo.uz", what="Yuridik shaxslar reyestri (NeoTech orqali: yangi firma g'olib)",
             used_in=["lot"], credit="Manba: orginfo.uz (faqat yuridik shaxslar)"),
        dict(id="own", name="Bizning tahlil", what="402 ta o'zimiz o'qigan bayonnoma, signallar va ball (faqat oldingi ma'lumot)",
             used_in=["queue", "lot", "groups", "eda", "methodology", "pdf"], credit="Risk (AI-10) tahlili"),
    ]


ROLE_UZ = {"both": "Inspektor va komissiya", "inspector": "Faqat inspektor"}
# Ball oraliqlari (0-100 shkala) — web/src/components/ui.tsx scoreBand() bilan bir xil: 0-30 past, 30-50 o'rta, 50+ yuqori.
# Faqat ko'rinish uchun; kuzatuv chegarasi alohida (meta.watch_threshold).
SCORE_BANDS = [{"key": "low", "from": 0, "to": 30, "label_uz": "past"},
               {"key": "mid", "from": 30, "to": 50, "label_uz": "o'rta"},
               {"key": "high", "from": 50, "to": 100, "label_uz": "yuqori"}]
FAMILY_UZ = {"narx": "Narx", "ishtirok": "Ishtirok", "vaqt": "Vaqt", "boglanish": "Bog'liqlik"}


@app.get("/api/eda")
def eda(role: Role = "inspector"):
    if role == "commission":
        raise HTTPException(403, "EDA faqat inspektor uchun.")
    if store.eda is None:
        raise HTTPException(503, "eda.json yo'q: python app/pipeline/build.py ni ishga tushiring.")
    return cached_json(("eda",), lambda: store.eda, state_dep=False)


@app.get("/api/methodology")
def methodology(role: Role = "inspector"):
    return cached_json(("methodology", role), lambda: _methodology(role), state_dep=False)


def _methodology(role):
    """'Qanday hisoblanadi?' oynasi uchun: signallar jadvali, metrikalar, chegaralar, cheklovlar."""
    m = store.meta
    mt = store.metrics or {}
    rt = mt.get("runtime", {})
    syn = (mt.get("synthetic") or {}).get("summary", {})
    sig = []
    for c, s in store.signals_cat.items():
        if role == "commission" and c not in store.commission_codes:
            continue
        row = dict(code=c, family=s["family"], family_name=FAMILY_UZ[s["family"]], label=s["label"],
                   vm653=vm653.refs(c), definition=uz(s["definition"]), roles=s["roles"], who_sees=ROLE_UZ[s["roles"]], needs=s["needs"],
                   needs_uz={"protocol": "Faqat bayonnomasi bor lotlarda", "registry": "Faqat reestr tekshirilgan lotlarda"}
                   .get(s["needs"], "Barcha lotlarda"))
        if role == "inspector":
            row.update(weight=s["weight"], hit_rate=m["hit_rates"].get(c), check_uz=vm653.CHECK_GENERIC.get(c))
        sig.append(row)
    sig.sort(key=lambda r: -r.get("weight", 0))
    out = dict(
        signals=sig, data_as_of=m["data_as_of"], lots=m["lots"], protocols=m["protocols"],
        protocol_sources=m["protocol_sources"], near_simultaneous_min=m["near_simultaneous_min"],
        contract_window_days=m["contract_window_days"], window_rationale=m.get("window_rationale"),
        disclaimer=DISCLAIMER,
        vm653=_vm653_block(),
        attribution=m.get("attribution"),
        sources=_sources(m),
        commission_view="Komissiya faqat shu lotdagi ishtirokchilar haqidagi ochiq faktlarni ko'radi: takliflar "
                        "boshlang'ich narxga nisbatan, topshirish vaqti, firmalarning oldingi birga qatnashish "
                        "tarixi. Ball, buyurtmachi–firma signallari va g'olib tavsiyasi ko'rsatilmaydi.",
        metrics=dict(
            runtime=dict(lots_10k=rt.get("lots_10k"), seconds_10k=rt.get("seconds_10k"),
                         full_lots=rt.get("full_lots"), full_seconds=rt.get("full_seconds"),
                         requirement=rt.get("tor_requirement"), passed=rt.get("passed"),
                         text=f"10 000 lot {rt.get('seconds_10k')} soniyada tahlil qilindi (talab: 300 soniya)."),
        ),
    )
    if role == "inspector":
        out["metrics"]["validation"] = mt.get("validation")
        out["metrics"]["journalist"] = mt.get("journalist")
        out["method_notes"] = [
            "Xarid hodisasi = (buyurtmachi, takliflar topshirilgan oyna +-3 kun). Bir kecha topshirilgan paketning "
            "bayonnomalari bir necha kun ichida chiqsa ham bitta xarid hisoblanadi. Tarixga faqat boshqa xaridlarning "
            "bayonnomasi qat'iy oldingi kunda chiqqan lotlari kiradi.",
            "'Doim 2-o'rinda' va 'doim yutqazadigan juftlik' lot darajasida beta-binomial test bilan tekshiriladi "
            "(bir xarid ichidagi lotlar o'zaro bog'liq, rho = 0,3; p = 1/ishtirokchilar soni; chegara 0,05). Bundan "
            "tashqari aniq qoida bor: kamida 10 oldingi lot, 0 g'alaba, kamida 80% zahira g'olib.",
            "Firma tarixi (bezak taklif, rad etish) faqat oxirgi 12 oy bo'yicha olinadi. 'Bezak' firma SHU lotda "
            "boshlang'ich narxning kamida 99% ini taklif qilgan bo'lishi va g'olib bo'lmasligi shart. Navbatda bitta "
            "(signal, firma) bitta o'rin egallaydi.",
            "Rad etish: vaqt = rad etilgan bitim vaqti. Lotni olgan firma shartnomani qabul qilgan (yoki kutilayotgan) "
            "bo'lishi shart, u ham rad etgan bo'lsa bu uzatish emas. Firmaning oldingi nomlari ko'rsatiladi.",
            "Narx skrinlari: narx shifti bor (median taklif boshlang'ich narxning 99%). Shuning uchun CV chegirma "
            "(1 - taklif/start) bo'yicha hisoblanadi; hamma takliflar teng yoki o'rtacha chegirma 2% dan kam bo'lsa "
            "ishlatilmaydi. Ball usulida g'olib eng arzon bo'lmagan lotlarda ham ishlatilmaydi.",
            "Egallangan buyurtmachi (kontekst): bozor nazorati icppa'dan olinadi — g'olibning ENKT sinfi x lot viloyati, "
            "oldingi 12 oyda kamida 3 xil sotuvchi. Viloyat noma'lum yoki icppa'da ma'lumot yo'q bo'lsa yonmaydi "
            "(icppa 2025-11 dan boshlanadi). Tartibga solinadigan va takroriy xizmatlar (laboratoriya, ovqatlanish) "
            "chiqariladi.",
            "Rotatsiya buyurtmachi x soha bo'yicha olinadi. Navbatlashgan firmalar bayonnomada bir-biriga qarshi taklif "
            "bergan bo'lishi shart.",
            "Kontekst signallari (ballda og'irligi kichik yoki 0): egallangan buyurtmachi, texnik ball hal qildi, narx "
            "tushmagan savdo, yangi firma g'olib, nom o'xshashligi (0), bezak taklif (placeboda shovqindan ajralmadi).",
            "Rad etish tarmog'ida 3–4 halqalardan tashqari Louvain jamoalari (kamida 3 firma va 3 uzatish) ta'riflovchi "
            "guruh sifatida ko'rsatiladi (C..).",
            "Aniq qoida (>= 10 lot, 0 g'alaba, >= 80% zahira) ham kamida 2 alohida xaridni talab qiladi. Bitta paket "
            "ichidagi naqsh alohida 'Paket ichidagi qopqoq' signali (og'irlik 10) bo'ladi. p qiymati faqat < 0,05 bo'lsa "
            "ko'rsatiladi (juftlikda x2, bir lotdagi firmalar uchun Holm tuzatishi).",
            "Halol natija (zaif yorliq): jurnalist (@revizor_uzb) tekshirgan ~115 lotda ballimizning AUC i oddiy "
            "'<= 2 ishtirokchi' belgisidan past. Haqiqiy holatlarni reestrdagi bog'lanish (ta'sischi, manzil, telefon) "
            "ajratadi; reestr signali ulanmaguncha ball faqat xulq-atvor belgilari bo'yicha tartiblaydi.",
        ]
        out["metrics"]["synthetic"] = dict(
            label="SINTETIK — haqiqiy aniqlik emas", precision_at_20=syn.get("precision@20"),
            lift_at_20=syn.get("lift@20"), precision_at_10=syn.get("precision@10"),
            recall_at_20=syn.get("recall@20"), setup=(mt.get("synthetic") or {}).get("setup"),
            text=(f"Sun'iy 20 kartel + 200 nazorat lot: eng yuqori 20 tadan {syn.get('precision@20')} ulushi kartel "
                  f"(tasodifiy tanlovdan {syn.get('lift@20')} barobar ko'p). Naqshlar signallar izlaydigan shaklda "
                  f"kiritilgan, natija optimistik."))
        out.update(
            score_rule=("Xom ball S (score_raw): signallar kuchli bog'liq guruhlarga bo'linadi (soxta raqib, bir qo'l, "
                        "uzatish, navbat, bo'lish, reestr, kontekst); har guruhda eng katta og'irlik + qolganlarining 25% i "
                        "olinadi, guruhlar qo'shiladi — bir fakt ikki-uch marta sanalmaydi. Ko'rsatiladigan ball = "
                        "round(100 * (1 - e^(-S/20))). Kontekst signallari (egallangan buyurtmachi, narx tushmagan savdo, "
                        "texnik ball, yangi firma, nom o'xshashligi, bezak taklif) yolg'iz o'zi kuzatuv yoki navbatga "
                        "kiritmaydi. 50 mln so'mdan kichik takroriy baholash lotlari kuzatuv va navbatdan chiqariladi."),
            score_formula=m.get("score_formula") or ("score = round(100 * (1 - e^(-S/20))), S = score_raw: har guruhda "
                                                      "eng katta og'irlik + qolganlarining 25% i, guruhlar qo'shiladi"),
            score_bands=SCORE_BANDS,
            queue_rule=(f"Navbat: faol oynadagi lotlar balli bo'yicha, ko'pi bilan {m['queue_n']} HOLAT (hozir "
                        f"{m.get('queue_cases', '?')} holat, {m.get('queue_lots', '?')} lot). Bir buyurtmachi, bir "
                        "g'olib, bir xil ishtirokchilar va bir kunda chiqqan lotlar bitta holatga birlashtiriladi. "
                        "Komissiya xabar bergan lotlar ro'yxat boshida turadi."),
            queue_n=m["queue_n"], watch_threshold=m["watch_threshold"], watch_rationale=m.get("watch_rationale"),
            calib_cutoff=m["calib_cutoff"], red_share_population=m["red_share_population"],
            limitations=[
                f"Bayonnoma {m['protocols']} lotda bor (" + ", ".join(f"{k}: {v}" for k, v in m["protocol_sources"].items())
                + "); bayonnoma signallari shu lotlar bilan cheklangan. NeoTech bayonnomalari tasodifiy namuna emas "
                "(shartnomadan oldingi oynaga va ayrim buyurtmachilarga to'plangan), shuning uchun navbatda ular ko'proq.",
                "O'zbekiston uchun tasdiqlangan yorliqlar yo'q: haqiqiy precision/recall noma'lum.",
                "Sintetik test optimistik: naqshlar signallar izlaydigan shaklda kiritilgan.",
                "Firmalar STIR yoki normallashgan nom bo'yicha bog'langan; yozuvi farq qiladigan nomlar alohida "
                "firma bo'lib qolishi mumkin.",
                "Guruhlar va yoylar butun davr bo'yicha ta'riflovchi; ballga faqat oldingi ma'lumot ta'sir qiladi.",
            ])
    return _uz_deep(out)


@app.post("/api/admin/reload")
def reload_data():
    store.load()
    _resp_cache.clear()
    warm_up()
    return dict(ok=True, data_as_of=store.meta["data_as_of"])


def _rewarm_after_write():
    """Holat o'zgargach eng ko'p so'raladigan javoblarni darhol qayta hisoblaydi (POST ichida, GET tez qoladi)."""
    try:
        for role in ("inspector", "commission"):
            overview(role, 1)
            queue(role=role, region=None, sector=None, family=None, from_commission=None, masked=1,
                  limit=DEFAULT_N, customer=None)
    except Exception as e:  # qayta isitish xatosi yozuvni buzmasin
        log.warning("rewarm failed: %r", e)


def warm_up():
    """Har bir endpoint kod yo'lini bir marta ishlatadi va og'ir indekslarni (qidiruv, guruhlar) oldindan quradi."""
    t0 = time.perf_counter()
    _search_arrays(True)
    _search_arrays(False)
    for gid in store.G.index:
        group_detail(gid, "inspector", 1)
    groups_list("inspector", None, 50)
    for role in ("inspector", "commission"):
        overview(role, 1)
        queue(role=role, region=None, sector=None, family=None, from_commission=None, masked=1,
              limit=DEFAULT_N, customer=None)
        methodology(role)
    q = build_queue("inspector")
    lot = q[0]["lot_id"] if q else store.L.index[0]
    lot_detail(lot, "inspector", 1)
    lot_detail(lot, "commission", 1)
    search(q="namangan", role="inspector", masked=1, limit=20)
    eda("inspector")
    log.warning("warm-up done in %.2f s", time.perf_counter() - t0)


@app.on_event("startup")
def _startup():
    threading.Thread(target=network_warm, name="network-warm", daemon=True).start()
    warm_up()
