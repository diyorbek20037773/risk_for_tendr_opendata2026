"""/api/network — xaridlar tarmog'i (yetkazib beruvchi, buyurtmachi, tovar guruhi, hudud).

Tarmoq tahlili: NeoTech (Risk). Modul NeoTech "Risk" ilovasidan (risk_for_consumer_projection @ ca1e1ae,
api/network.py) ko'chirildi va bizning yo'llar, maskalash va rollarga moslashtirildi.

Ma'lumot: app/data/graph_{nodes,edges,clusters,timeline}.parquet (`python -m app.pipeline.graph_import` bilan
import qilinadi, yakka tadbirkorlar allaqachon taxallusda). Fayllar bo'lmasa ilova ishlayveradi: umumiy ko'rinish
bo'sh graf qaytaradi, tugun so'rovlari 404.

Qoidalar:
- faqat inspektor (role=commission -> 403);
- mask=1 standart (masked=1 ham qabul qilinadi): jismoniy shaxslar YTT-XXXXXX taxallusi bilan (pipeline/common.py);
- natija xavf signali, ayblov emas: "tekshirishga arziydi". Klasterlar tavsifiy jamoalar.
"""
from __future__ import annotations

import json
import logging
import math
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Optional

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query

from app.pipeline.common import PREMASKED, is_individual, pseudonym

log = logging.getLogger("risk.network")
DATA = Path(__file__).resolve().parents[1] / "data"
router = APIRouter(prefix="/api/network", tags=["network"])

CREDIT = "Tarmoq tahlili: NeoTech (Risk)"
NODE_TYPES = ("supplier", "customer", "category", "region")
CORE_TYPES = ("supplier", "customer")
EDGE_TYPES = ("contract", "cobid", "handoff", "sells", "located", "registry")
CORE_EDGES = ("contract", "cobid", "handoff", "registry")
REG_CODE = EDGE_TYPES.index("registry")
REG_WEIGHT = 50.0  # reestr bog'lanishi har doim eng kuchli hamkor sifatida saralanadi va min_weight bilan yashirilmaydi
AGENT_CASES = DATA / "agent" / "agent_cases.json"
# reestr moslik maydonlari -> oddiy so'z (shaxs ma'lumoti emas, faqat qaysi maydon mos kelgani)
REG_FIELDS = {
    "same_address_exact": "bir manzil", "same_address_house": "bir manzil", "same_founder": "bir ta’sischi",
    "same_director": "bir rahbar", "cross_role": "rahbar–ta’sischi kesishuvi",
    "founder_chain": "uchinchi firma orqali ta’sischi", "same_phone": "bir telefon",
    "same_email": "bir email",
}
REG_ORDER = ["same_address_exact", "same_address_house", "same_founder", "same_director", "cross_role",
             "founder_chain", "same_phone", "same_email"]
CTX_EDGES = ("sells", "located")
GRAPH_FILES = ("graph_nodes", "graph_edges", "graph_clusters", "graph_timeline")
DEFAULT_LIMIT, MAX_LIMIT = 300, 800

DISCLAIMER = ("Bu xavf signali, ayblov emas: tarmoqdagi bog'lanishlar qonunbuzarlikni tasdiqlamaydi. "
              "Jamoalar tavsifiy. Yakuniy qarorni inson qabul qiladi.")
CLOSING = "Xulosa: tekshirishga arziydi. Bu ayblov emas, balki xavf signali."

RADAR = [  # (ustun, o'q nomi, izoh)
    ("r_low_comp", "Kam raqobat", "2 yoki undan kam ishtirokchili lotlar ulushi"),
    ("r_no_drop", "Narx tushmagan", "Narx 1% dan kam pasaygan lotlar ulushi"),
    ("r_concentration", "Konsentratsiya", "Eng katta hamkorga to'g'ri keladigan shartnomalar ulushi"),
    ("r_repeat", "Takroriy juftlik", "Avval ham shartnoma tuzgan juftlikka tegishli lotlar ulushi"),
    ("r_handoff", "Lotni topshirish", "Rad etish → 2-o'rindagi firmaga o'tish zanjirlarida ishtirok (lotga nisbatan)"),
    ("r_cobid", "Birga qatnashish", "Hamkor bilan birga qatnashish o'xshashligi (Jaccard, eng yuqori)"),
]
TYPE_UZ = {"supplier": "yetkazib beruvchi", "customer": "buyurtmachi", "category": "tovar guruhi", "region": "hudud"}

_PATRONYMIC = re.compile(
    r"(?:ovich|evich|ovna|evna|qizi|o['`ʻ’‘]?g['`ʻ’‘]?li|ugli|ogli"
    r"|ович|евич|овна|евна|қизи|кизи|ўғли|угли|уғли)\b",
    re.IGNORECASE,
)
_ALIAS_ANY = re.compile(r"YTT-[0-9A-Fa-f]{6}$")


def person_like(name: Any, stir: Any) -> bool:
    """Jismoniy shaxs: taxallus, bizning is_individual qoidasi, 4/5/6 bilan boshlanadigan 9 xonali STIR yoki
    14 xonali JShShIR, yoki nomda otasining ismi qo'shimchasi."""
    n = "" if name is None or (isinstance(name, float) and math.isnan(name)) else str(name)
    s = "" if stir is None else str(stir)
    if PREMASKED.match(n) or PREMASKED.match(s):
        return True
    d = re.sub(r"\D", "", s)
    if (len(d) == 9 and d[0] in "456") or len(d) == 14:
        return True
    return is_individual(n) or bool(n and _PATRONYMIC.search(n))


def _alias(name: str, stir: str, typ: str) -> str:
    for v in (stir, name):
        if v and PREMASKED.match(v):
            return v.upper()  # manbada allaqachon taxallus
    key = (("S:" if typ == "supplier" else "C:") + stir) if stir.isdigit() else "N:" + name
    return pseudonym(key)


def _f(x: Any, nd: int | None = None) -> Any:
    """JSON uchun xavfsiz son (NaN -> None)."""
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return x
    if math.isnan(v) or math.isinf(v):
        return None
    return round(v, nd) if nd is not None else v


def _obj(df: pd.DataFrame) -> pd.DataFrame:
    for c in df.columns:
        if pd.api.types.is_string_dtype(df[c]):
            df[c] = df[c].astype(object)
    return df


# ---------------------------------------------------------------- reestr bog'lanishlari
def _reg_fields(flags: dict) -> list[str]:
    """Mos kelgan bog'lanish maydonlari (faqat maydon nomi; manzil, ism, telefon qiymati emas)."""
    return [k for k in REG_ORDER if flags.get(k)]


def _registry_links() -> list[dict]:
    """G'olib–zaxira reestr bog'lanishlari: registry.parquet (orginfo, biz tekshirgan lotlar) va agent ishlari
    (agent_cases.json, links{}). Juftlik bo'yicha yig'iladi. Har bir uch: "S:<STIR>" yoki "P:<YTT taxallusi>"."""
    pairs: dict[tuple[str, str], dict] = {}
    amounts: dict[str, float] = {}
    winner_key: dict[str, str] = {}
    lp = DATA / "lots.parquet"
    if lp.exists():
        L = pd.read_parquet(lp, columns=["lot_id", "winner_key", "amount_som"])
        amounts = dict(zip(L["lot_id"].astype(str), L["amount_som"].astype(float)))
        winner_key = dict(zip(L["lot_id"].astype(str), L["winner_key"].astype(str)))

    def end(stir: Any, lot: str | None = None) -> str | None:
        v = "" if stir is None else re.sub(r"\D", "", str(stir))
        if v:
            return "S:" + v
        k = winner_key.get(lot or "", "")
        return k if k[:2] in ("S:", "P:") else None

    freq = {}
    fp = DATA / "registry_freq.json"
    if fp.exists():
        try:
            freq = json.loads(fp.read_text(encoding="utf-8")).get("lots", {})
        except (OSError, ValueError):
            freq = {}

    def add(lot: str, w: str | None, r: str | None, fields: list[str], names: tuple, source: str,
            as_of: str | None = None) -> None:
        if not (w and r and fields) or w == r:
            return
        e = pairs.setdefault((w, r), {"winner": w, "reserve": r, "fields": set(), "lots": set(), "names": names,
                                      "sources": set(), "as_of": None, "cross_dir": None})
        e["fields"].update(fields)
        e["lots"].add(lot)
        e["sources"].add(source)
        if as_of and (e["as_of"] is None or as_of > e["as_of"]):
            e["as_of"] = as_of
        e["cross_dir"] = e["cross_dir"] or (freq.get(lot) or {}).get("cross_role")

    rp = DATA / "registry.parquet"
    if rp.exists():
        for x in pd.read_parquet(rp).itertuples(index=False):
            try:
                d = json.loads(x.registry)
            except (TypeError, ValueError):
                continue
            flags = {m["field"]: bool(m.get("match")) for m in d.get("matches", []) if m.get("link")}
            win, res = d.get("winner") or {}, d.get("reserve") or {}
            add(str(x.lot_id), end(win.get("stir"), str(x.lot_id)), end(res.get("stir")), _reg_fields(flags),
                (win.get("name"), res.get("name")), "registry", str(d.get("checked_at") or "")[:10] or None)
    if AGENT_CASES.exists():
        try:
            cases = json.loads(AGENT_CASES.read_text(encoding="utf-8")).get("cases", [])
        except (OSError, ValueError, AttributeError):
            cases = []
        for c in cases:
            links = c.get("links") or {}
            if not links.get("any_link"):
                continue
            lot = str(c.get("lot_id"))
            add(lot, end(c.get("winner_stir"), lot), end(c.get("reserve_stir")), _reg_fields(links),
                (None, None), "agent")
    out = []
    for e in pairs.values():
        lots = sorted(e["lots"])
        out.append({**e, "fields": _reg_fields({k: True for k in e["fields"]}), "lots": lots,
                    "amount": float(sum(amounts.get(x, 0.0) or 0.0 for x in lots)), "sources": sorted(e["sources"])})
    return out


def _stub_node(stir: str, name: str | None, cluster: int) -> dict:
    """Grafda yo'q zaxira firma (savdoda yutmagan): reestr bog'lanishini ko'rsatish uchun minimal tugun."""
    return {"id": "s:" + stir, "type": "supplier", "name": name or f"2-o'rindagi firma (STIR {stir})", "stir": stir,
            "is_person": False, "region": "", "cluster": cluster, "degree": 1, "weighted_degree": REG_WEIGHT,
            "n_lots": 0, "n_lots_etender": 0, "n_bids": 0, "n_protocol_wins": 0, "n_handoff": 0, "total_amount": 0.0,
            "n_scored": 0, "red_lots": 0, "red_share": 0.0, "risk_mean": 0.0, "risk_max": 0.0, "risk_score": 0.0,
            "risk_level": "yashil", "pagerank": 0.0, "betweenness": 0.0, "r_low_comp": 0.0, "r_no_drop": 0.0,
            "r_concentration": 0.0, "r_repeat": 0.0, "r_handoff": 0.0, "r_cobid": 0.0}


# ---------------------------------------------------------------- ma'lumot
@dataclass
class Net:
    nodes: pd.DataFrame
    pos: dict[str, int]
    ntype: np.ndarray
    edges: pd.DataFrame
    si: np.ndarray
    ti: np.ndarray
    etype: np.ndarray
    w: np.ndarray
    inc_ptr: np.ndarray
    inc_idx: np.ndarray
    clusters: pd.DataFrame
    timeline: pd.DataFrame
    tl_ids: np.ndarray
    alias_to_pos: dict[str, int] = field(default_factory=dict)
    # qirraning birinchi / oxirgi yili (first_month / last_month); sanasi yo'q qirralar (birga qatnashish, tovar
    # guruhi, hudud, reestr) uchun -1 — yil filtri ularni ko'rsatmaydi
    fy: np.ndarray = field(default_factory=lambda: np.zeros(0, np.int16))
    ly: np.ndarray = field(default_factory=lambda: np.zeros(0, np.int16))


def _years(col: pd.Series | None, n: int) -> np.ndarray:
    if col is None:
        return np.full(n, -1, np.int16)
    y = pd.to_numeric(col.astype(object).where(col.notna(), None).astype(str).str[:4], errors="coerce")
    return y.fillna(-1).astype(np.int16).to_numpy()


def _build() -> Net:
    tabs = {n: pd.read_parquet(DATA / f"{n}.parquet") for n in GRAPH_FILES}
    nodes = _obj(tabs["graph_nodes"].copy()).reset_index(drop=True)
    try:
        reg = _registry_links()
    except Exception as e:  # reestr fayli buzilgan bo'lsa graf baribir ishlasin
        log.warning("registry links failed: %r", e)
        reg = []
    have = set(nodes["id"])
    clu_of = dict(zip(nodes["id"], nodes["cluster"]))
    stubs = []
    for e in reg:
        for k, other, nm in ((e["winner"], e["reserve"], e["names"][0]), (e["reserve"], e["winner"], e["names"][1])):
            if k.startswith("S:") and "s:" + k[2:] not in have:
                stubs.append(_stub_node(k[2:], nm, int(clu_of.get("s:" + other[2:], 0) or 0)))
                have.add("s:" + k[2:])
    if stubs:
        nodes = pd.concat([nodes, _obj(pd.DataFrame(stubs))], ignore_index=True)
    nodes["name"] = nodes["name"].fillna("").astype(str)
    nodes["stir"] = nodes["stir"].fillna("").astype(str)
    nodes["region"] = nodes["region"].fillna("").astype(str)
    core = nodes["type"].isin(CORE_TYPES).to_numpy()
    flags = np.zeros(len(nodes), bool)
    if "is_person" in nodes:
        flags |= nodes["is_person"].fillna(False).astype(bool).to_numpy()
    # himoya: fayl import skriptidan o'tmagan bo'lsa ham bizning qoida bo'yicha tekshiramiz
    flags[core] |= np.array([person_like(n, s) for n, s in zip(nodes.loc[core, "name"], nodes.loc[core, "stir"])],
                            dtype=bool)
    nodes["is_person"] = flags & core
    pm = nodes["is_person"].to_numpy()
    nodes["alias"] = ""
    nodes.loc[pm, "alias"] = [_alias(n, s, t) for n, s, t in
                              zip(nodes.loc[pm, "name"], nodes.loc[pm, "stir"], nodes.loc[pm, "type"])]
    nodes["mid"] = np.where(pm, nodes["id"].str[:2] + nodes["alias"], nodes["id"])
    nodes["mlabel"] = np.where(pm, nodes["alias"], nodes["name"])
    nodes["mstir"] = np.where(pm, nodes["alias"], nodes["stir"])
    nodes["size"] = (2 + 3 * np.log10(1 + nodes["n_lots"].clip(lower=0))).round(2)
    pr_pct = nodes["pagerank"].rank(pct=True)
    risk_val = ((nodes["risk_level"] == "qizil") * 2 + nodes["red_share"].fillna(0)
                + nodes["risk_mean"].fillna(0) / 100 + nodes["red_lots"].clip(upper=20) / 20)
    nodes["_pr_pct"] = pr_pct
    nodes["_risk_val"] = risk_val
    nodes["_mixed"] = (pr_pct + risk_val.rank(pct=True)) / 2
    pos = dict(zip(nodes["id"], range(len(nodes))))
    ntype = nodes["type"].map({t: i for i, t in enumerate(NODE_TYPES)}).fillna(-1).astype(np.int8).to_numpy()
    alias_to_pos: dict[str, int] = {}
    for p in np.flatnonzero(pm):
        for k in (nodes.at[p, "alias"], nodes.at[p, "mid"]):
            if k not in alias_to_pos or nodes.at[p, "type"] == "supplier":
                alias_to_pos[k] = int(p)

    edges = _obj(tabs["graph_edges"].copy()).reset_index(drop=True)
    edges["fields"] = ""
    edges["lot_ids"] = ""
    edges["reg_as_of"] = ""
    edges["reg_source"] = ""
    edges["cross_dir"] = ""

    def node_of(k: str) -> str | None:
        if k.startswith("S:"):
            return "s:" + k[2:] if "s:" + k[2:] in pos else None
        p = alias_to_pos.get(k[2:].upper())
        return None if p is None else str(nodes.at[p, "id"])

    reg_rows = []
    for e in reg:
        a, b = node_of(e["winner"]), node_of(e["reserve"])
        if a and b and a != b:
            reg_rows.append({"source": a, "target": b, "type": "registry", "directed": False, "weight": REG_WEIGHT,
                             "count": len(e["lots"]), "amount": e["amount"], "n_red": 0, "n_scored": 0,
                             "n_etender": len(e["lots"]), "jaccard": np.nan, "wins_source": len(e["lots"]),
                             "wins_target": 0, "never_beat": False, "fields": ",".join(e["fields"]),
                             "lot_ids": ",".join(e["lots"]), "reg_as_of": e.get("as_of") or "",
                             "reg_source": "orginfo" if "registry" in e["sources"] else "agent",
                             "cross_dir": e.get("cross_dir") or ""})
    if reg_rows:
        edges = pd.concat([edges, _obj(pd.DataFrame(reg_rows))], ignore_index=True)
    si = edges["source"].map(pos)
    ti = edges["target"].map(pos)
    ok = (si.notna() & ti.notna()).to_numpy()
    if not ok.all():
        edges = edges[ok].reset_index(drop=True)
        si, ti = si[ok], ti[ok]
    si = si.astype(np.int64).to_numpy()
    ti = ti.astype(np.int64).to_numpy()
    etype = edges["type"].map({t: i for i, t in enumerate(EDGE_TYPES)}).fillna(-1).astype(np.int8).to_numpy()
    w = edges["weight"].astype(float).to_numpy()
    ends = np.concatenate([si, ti])
    order = np.argsort(ends, kind="stable")
    inc_idx = np.concatenate([np.arange(len(edges))] * 2)[order]
    inc_ptr = np.concatenate([[0], np.cumsum(np.bincount(ends, minlength=len(nodes)))])

    clusters = _obj(tabs["graph_clusters"].copy()).set_index("cluster", drop=False)
    tl = _obj(tabs["graph_timeline"].copy()).sort_values(["node_id", "month"]).reset_index(drop=True)
    reg_pos = np.zeros(len(nodes), bool)
    rm = etype == REG_CODE
    reg_pos[si[rm]] = True
    reg_pos[ti[rm]] = True
    nodes["has_registry"] = reg_pos
    return Net(nodes, pos, ntype, edges, si, ti, etype, w, inc_ptr, inc_idx, clusters, tl,
               tl["node_id"].to_numpy(dtype=object), alias_to_pos,
               _years(edges.get("first_month"), len(edges)), _years(edges.get("last_month"), len(edges)))


class _Cache:
    """Fayllar o'zgarsa (mtime) qayta quradi; fayl bo'lmasa None."""

    def __init__(self):
        self._lock = threading.Lock()
        self._sig: tuple | None = None
        self._net: Net | None = None
        self._lots_sig: tuple | None = None
        self._lots: _LotIdx | None = None

    @staticmethod
    def _signature(names) -> tuple | None:
        sig = []
        for n in names:
            p = DATA / f"{n}.parquet"
            if not p.exists():
                return None
            st = p.stat()
            sig.append((n, st.st_mtime_ns, st.st_size))
        return tuple(sig)

    @staticmethod
    def _extra_sig() -> tuple:
        out = []
        for p in (DATA / "registry.parquet", DATA / "lots.parquet", AGENT_CASES):
            out.append((p.name, p.stat().st_mtime_ns, p.stat().st_size) if p.exists() else (p.name, 0, 0))
        return tuple(out)

    def net(self) -> Net | None:
        sig = self._signature(GRAPH_FILES)
        if sig is None:
            return None
        sig = sig + self._extra_sig()
        if sig != self._sig:
            with self._lock:
                if sig != self._sig:
                    self._net = _build()
                    self._sig = sig
        return self._net

    def lots(self) -> "_LotIdx":
        sig = self._signature(("lots",))
        if sig is None:
            return _LotIdx(pd.DataFrame(), {}, {}, {}, {})
        if sig != self._lots_sig:
            with self._lock:
                if sig != self._lots_sig:
                    self._lots = _build_lots()
                    self._lots_sig = sig
        return self._lots  # type: ignore[return-value]


@dataclass
class _LotIdx:
    df: pd.DataFrame
    by_winner_key: dict
    by_winner_masked: dict
    by_customer_stir: dict
    by_customer_masked: dict


def _build_lots() -> _LotIdx:
    cols = ["lot_id", "title", "protocol_date", "amount_som", "score", "winner_key", "winner_masked",
            "customer_stir", "customer_masked"]
    d = _obj(pd.read_parquet(DATA / "lots.parquet", columns=cols))
    d = d.sort_values("protocol_date", ascending=False).reset_index(drop=True)
    return _LotIdx(d, d.groupby("winner_key").indices, d.groupby("winner_masked").indices,
                   d.groupby("customer_stir").indices, d.groupby("customer_masked").indices)


cache = _Cache()


def _net_or_none() -> Net | None:
    try:
        return cache.net()
    except Exception as e:  # buzilgan fayl ilovani yiqitmasin
        log.warning("network graph load failed: %r", e)
        return None


def net() -> Net:
    N = _net_or_none()
    if N is None:
        raise HTTPException(404, "Tarmoq ma'lumoti yuklanmagan (app/data/graph_*.parquet yo'q).")
    return N


def warm() -> None:
    """Ilova ishga tushganda fon oqimida chaqiriladi: birinchi so'rov tez bo'lsin."""
    try:
        if cache.net() is not None:
            network_view(types=None, risk="all", min_weight=1, cluster=None, limit_nodes=DEFAULT_LIMIT,
                         sort="mixed", context=1, role="inspector", mask=1, masked=None, year=None)
        cache.lots()
    except Exception as e:
        log.warning("network warm-up failed: %r", e)


# ---------------------------------------------------------------- yordamchilar
def _guard(role: str) -> None:
    if role != "inspector":
        raise HTTPException(403, "Tarmoq tahlili faqat Qo'mita inspektori uchun.")


def _is_masked(mask: int, masked: Optional[int]) -> bool:
    return bool(masked if masked is not None else mask)


def _resolve(N: Net, nid: str) -> int:
    nid = nid.strip()
    cands = [nid]
    m = _ALIAS_ANY.search(nid)
    if m:
        cands.append(nid[: m.start()] + m.group(0).upper())
    for c in cands:
        if c in N.pos:
            return N.pos[c]
        if c in N.alias_to_pos:
            return N.alias_to_pos[c]
        for p in ("s:", "c:", "k:", "r:"):
            if p + c in N.pos:
                return N.pos[p + c]
    raise HTTPException(404, "Tarmoqda bunday tugun topilmadi")


def _parse_types(types: str | None) -> set[str]:
    if not types:
        return set(NODE_TYPES)
    t = {x.strip().lower() for x in types.split(",") if x.strip()}
    bad = t - set(NODE_TYPES)
    if bad:
        raise HTTPException(422, f"Noma'lum tugun turi: {', '.join(sorted(bad))}")
    return t


def _codes(names, universe) -> np.ndarray:
    return np.array([universe.index(x) for x in names if x in universe], dtype=np.int8)


def _edge_mask(N: Net, tset: set[str], min_weight: float) -> np.ndarray:
    tc = _codes(tset, NODE_TYPES)
    m = np.isin(N.ntype[N.si], tc) & np.isin(N.ntype[N.ti], tc)
    if min_weight > 1:
        m &= (N.w >= min_weight) | (N.etype == REG_CODE)
    return m


def _node_mask(N: Net, positions) -> np.ndarray:
    m = np.zeros(len(N.nodes), bool)
    m[np.asarray(list(positions), dtype=np.int64)] = True
    return m


def _neighbour_weights(N: Net, em: np.ndarray, nm: np.ndarray) -> pd.Series:
    s_in, t_in = nm[N.si], nm[N.ti]
    a = em & s_in & ~t_in
    b = em & t_in & ~s_in
    nb = np.concatenate([N.ti[a], N.si[b]])
    ww = np.concatenate([N.w[a], N.w[b]])
    if not len(nb):
        return pd.Series(dtype=float)
    return pd.Series(ww).groupby(nb).sum()


def _none_if_empty(x: pd.Series) -> pd.Series:
    x = x.astype(object)
    return x.where(x.notna() & (x != ""), None)


def _nodes_out(N: Net, keep: list[int], mask: bool, center: int | None = None) -> list[dict]:
    s = N.nodes.iloc[keep]
    out = pd.DataFrame({
        "id": s["mid"] if mask else s["id"],
        "type": s["type"],
        "label": s["mlabel"] if mask else s["name"],
        "stir": _none_if_empty(s["mstir"] if mask else s["stir"]),
        "risk_score": s["risk_score"].fillna(0.0).round(1),
        "risk_level": s["risk_level"],
        "cluster": s["cluster"].astype(int),
        "size": s["size"],
        "pagerank": s["pagerank"],
        "betweenness": s["betweenness"],
        "lots": s["n_lots"].astype(int),
        "red_lots": s["red_lots"].astype(int),
        "contract_amount": s["total_amount"].round(0),
        "region": _none_if_empty(s["region"]),
        "masked": s["is_person"] & mask,
        "registry": s["has_registry"].astype(bool),
    })
    if center is not None:
        out["is_center"] = s.index == center
    return out.to_dict("records")


def _links_out(N: Net, eidx: np.ndarray, mask: bool) -> list[dict]:
    E = N.edges.iloc[eidx]
    ids = N.nodes["mid" if mask else "id"].to_numpy()
    out = pd.DataFrame({
        "source": ids[N.si[eidx]], "target": ids[N.ti[eidx]], "type": E["type"].to_numpy(),
        "weight": E["weight"].to_numpy(), "count": E["count"].astype(int).to_numpy(),
        "amount": E["amount"].round(0).to_numpy(), "red": E["n_red"].astype(int).to_numpy(),
        "jaccard": E["jaccard"].round(3).astype(object).where(E["jaccard"].notna(), None).to_numpy(),
        "never_beat": E["never_beat"].astype(bool).to_numpy(),
        "fields": [f.split(",") if f else [] for f in E["fields"].fillna("").astype(str)],
    })
    recs = out.to_dict("records")
    # reestr qirrasi: manba va sana (aniq jumla uchun), cross_role yo'nalishi (source = g'olib, target = 2-o'rin)
    for r, a, src, d in zip(recs, E["reg_as_of"].fillna("").astype(str), E["reg_source"].fillna("").astype(str),
                            E["cross_dir"].fillna("").astype(str)):
        if r["type"] == "registry":
            r.update(as_of=a or None, source_name=src or None, cross_dir=d or None)
    return recs


def _empty(extra: dict | None = None) -> dict:
    out = {"nodes": [], "links": [],
           "metrics": {"nodes": 0, "edges": 0, "clusters": 0, "density": 0.0,
                       "total_nodes": 0, "total_edges": 0, "total_clusters": 0},
           "available": False, "truncated": False, "disclaimer": DISCLAIMER, "credit": CREDIT}
    if extra:
        out.update(extra)
    return out


def _graph_payload(N: Net, keep: list[int], em: np.ndarray, mask: bool, extra: dict | None = None,
                   center: int | None = None) -> dict:
    nm = _node_mask(N, keep) if keep else np.zeros(len(N.nodes), bool)
    eidx = np.flatnonzero(em & nm[N.si] & nm[N.ti])
    n, m = len(keep), len(eidx)
    out = {
        "nodes": _nodes_out(N, keep, mask, center) if n else [],
        "links": _links_out(N, eidx, mask) if m else [],
        "metrics": {
            "nodes": n, "edges": m,
            "clusters": int(N.nodes["cluster"].iloc[keep].nunique()) if n else 0,
            "density": _f(2 * m / (n * (n - 1)), 5) if n > 1 else 0.0,
            "total_nodes": int(len(N.nodes)), "total_edges": int(len(N.edges)),
            "total_clusters": int(len(N.clusters)),
        },
        "available": True,
        "disclaimer": DISCLAIMER,
        "credit": CREDIT,
    }
    if extra:
        out.update(extra)
    return out


# ---------------------------------------------------------------- endpointlar
@router.get("")
def network_view(
    types: Optional[str] = Query(None, description="supplier,customer,category,region (vergul bilan)"),
    risk: str = Query("all", pattern="^(qizil|yashil|all)$"),
    min_weight: float = Query(1, ge=1),
    cluster: Optional[int] = Query(None),
    limit_nodes: int = Query(DEFAULT_LIMIT, ge=10, le=MAX_LIMIT),
    sort: str = Query("mixed", pattern="^(mixed|pagerank|risk)$"),
    context: int = Query(1, ge=0, le=1, description="1 = eng kuchli hamkorlarni ham qo'shish"),
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
    year: Optional[int] = Query(None, ge=2000, le=2100,
                                description="faqat shu yilda faol bo'lgan, sanasi bor qirralar (shartnoma, g'olib o'zgargan)"),
):
    """O'qiladigan umumiy ko'rinish: PageRank va/yoki signal bo'yicha yetakchi tugunlar, ularning eng kuchli
    hamkorlari, so'ng tovar guruhi/hudud konteksti (ko'rinishning <= 15%)."""
    _guard(role)
    filters = {"types": sorted(_parse_types(types)), "risk": risk, "min_weight": min_weight, "cluster": cluster,
               "limit_nodes": limit_nodes, "sort": sort, "year": year}
    N = _net_or_none()
    if N is None:
        return _empty({"filters": filters})
    m = _is_masked(mask, masked)
    tset = set(filters["types"])
    em = _edge_mask(N, tset, min_weight)
    if year is not None and len(N.fy) == len(em):
        # yil filtri: sanasi yo'q qirralar (birga qatnashish, reestr, tovar guruhi, hudud) ko'rsatilmaydi
        em &= (N.fy >= 0) & (N.fy <= year) & (N.ly >= year)
    nodes = N.nodes
    active = np.zeros(len(nodes), bool)
    active[N.si[em]] = True
    active[N.ti[em]] = True
    core_types = tset & set(CORE_TYPES)
    ctx_types = tset - set(CORE_TYPES)
    pool = active & np.isin(N.ntype, _codes(core_types, NODE_TYPES))
    if cluster is not None:
        pool &= (nodes["cluster"] == cluster).to_numpy()
    cand = pool.copy()
    if risk != "all":
        cand &= (nodes["risk_level"] == risk).to_numpy()
    key = {"pagerank": "pagerank", "risk": "_risk_val", "mixed": "_mixed"}[sort]
    ranked = nodes.loc[cand, [key, "pagerank"]].sort_values([key, "pagerank"], ascending=False).index.to_numpy()

    ctx_e = em & np.isin(N.etype, _codes(CTX_EDGES, EDGE_TYPES))
    has_ctx = bool(ctx_types) and bool(ctx_e.any())
    ctx_cap = int(limit_nodes * 0.15) if (has_ctx and core_types) else 0
    core_cap = limit_nodes - ctx_cap
    keep: list[int] = ranked[: max(1, math.ceil(core_cap * 0.5))].tolist() if len(ranked) else []
    kset = set(keep)
    if context and keep and len(keep) < core_cap:
        core_e = em & np.isin(N.etype, _codes(CORE_EDGES, EDGE_TYPES))
        sc = _neighbour_weights(N, core_e, _node_mask(N, keep))
        if len(sc):
            sc = sc[pool[sc.index.to_numpy()]]
            sc = sc * (1 + nodes["_pr_pct"].to_numpy()[sc.index.to_numpy()])
            add = sc.sort_values(ascending=False).index[: core_cap - len(keep)].tolist()
            keep += add
            kset.update(add)
    for p in ranked:
        if len(keep) >= core_cap:
            break
        if p not in kset:
            keep.append(int(p))
            kset.add(int(p))
    if ctx_cap and keep:
        sc = _neighbour_weights(N, ctx_e, _node_mask(N, keep))
        if len(sc):
            sc = sc[np.isin(N.ntype[sc.index.to_numpy()], _codes(ctx_types, NODE_TYPES))]
            keep += sc.sort_values(ascending=False).index[:ctx_cap].tolist()
    if keep:  # ko'rinish ichida bog'lanmagan tugunlarni olib tashlaymiz
        nm = _node_mask(N, keep)
        e_in = em & nm[N.si] & nm[N.ti]
        linked = np.zeros(len(nodes), bool)
        linked[N.si[e_in]] = True
        linked[N.ti[e_in]] = True
        if linked.any():
            keep = [p for p in keep if linked[p]]
    return _graph_payload(N, keep, em, m, {"filters": filters, "truncated": int(cand.sum()) > len(keep)})


@router.get("/pair")
def pair_view(
    a: str = Query(..., description="birinchi firma tugun idsi (s:<STIR>)"),
    b: str = Query(..., description="ikkinchi firma tugun idsi (s:<STIR>)"),
    per_node: int = Query(6, ge=1, le=20),
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
):
    """Juftlik markazidagi ko'rinish (lot sahifasidagi "Ikki firmaning boshqa lotlari → Tarmoq" havolasi): ikki firma
    markazda, har birining eng kuchli yetkazib beruvchi/buyurtmachi qo'shnilari atrofida. Reestr qirrasidan boshqa
    qirralar (shartnoma, birga qatnashish, uzatish) — faqat kontekst."""
    _guard(role)
    N = net()
    m = _is_masked(mask, masked)
    ca, cb = _resolve(N, a), _resolve(N, b)
    em = _edge_mask(N, set(CORE_TYPES), 1)
    keep = [ca, cb] if ca != cb else [ca]
    for c in (ca, cb):
        h = _neighbour_weights(N, em, _node_mask(N, [c])).sort_values(ascending=False)
        keep += [p for p in h.index.tolist() if p not in keep][:per_node]
    ids = N.nodes["mid" if m else "id"]
    return _graph_payload(N, keep, em, m, {"center": ids.iat[ca], "pair": [ids.iat[ca], ids.iat[cb]],
                                           "truncated": False})


@router.get("/ego/{node_id}")
def ego(
    node_id: str,
    depth: int = Query(1, ge=1, le=2),
    types: Optional[str] = Query(None),
    min_weight: float = Query(1, ge=1),
    limit_nodes: int = Query(DEFAULT_LIMIT, ge=10, le=MAX_LIMIT),
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
):
    """Tugun atrofidagi tarmoq. Tovar guruhi/hudud tugunlari 2-darajada kengaytirilmaydi (markaziy hub)."""
    _guard(role)
    N = net()
    m = _is_masked(mask, masked)
    c = _resolve(N, node_id)
    tset = _parse_types(types) | {N.nodes.at[c, "type"]}
    em = _edge_mask(N, tset, min_weight)
    h1 = _neighbour_weights(N, em, _node_mask(N, [c])).sort_values(ascending=False)
    keep = [c] + h1.index[: limit_nodes - 1].tolist()
    truncated = len(h1) + 1 > limit_nodes
    if depth == 2 and len(keep) < limit_nodes:
        expand = [p for p in keep[1:] if N.ntype[p] in (0, 1)]
        if expand:
            h2 = _neighbour_weights(N, em, _node_mask(N, [c] + expand))
            h2 = h2[~np.isin(h2.index.to_numpy(), keep)]
            if len(h2):
                h2 = h2 * (1 + N.nodes["_pr_pct"].to_numpy()[h2.index.to_numpy()])
                truncated = truncated or len(h2) > limit_nodes - len(keep)
                keep += h2.sort_values(ascending=False).index[: limit_nodes - len(keep)].tolist()
    center_id = N.nodes.at[c, "mid" if m else "id"]
    return _graph_payload(N, keep, em, m, {"center": center_id, "depth": depth, "truncated": truncated}, center=c)


def _partners(N: Net, c: int, mask: bool) -> pd.DataFrame:
    eidx = N.inc_idx[N.inc_ptr[c]:N.inc_ptr[c + 1]]
    if not len(eidx):
        return pd.DataFrame(columns=["nb", "edge_type", "weight", "count", "amount", "jaccard", "never_beat",
                                     "my_wins", "direction", "fields", "lot_ids", "label", "type", "risk_level",
                                     "oid", "cluster"])
    E = N.edges.iloc[eidx]
    is_src = N.si[eidx] == c
    P = pd.DataFrame({
        "nb": np.where(is_src, N.ti[eidx], N.si[eidx]),
        "edge_type": E["type"].to_numpy(),
        "weight": E["weight"].to_numpy(), "count": E["count"].to_numpy(), "amount": E["amount"].to_numpy(),
        "jaccard": E["jaccard"].to_numpy(), "never_beat": E["never_beat"].to_numpy(),
        "my_wins": np.where(is_src, E["wins_source"], E["wins_target"]),
        "direction": np.where(E["type"] == "handoff", np.where(is_src, "out", "in"), ""),
        "fields": E["fields"].fillna("").astype(str).to_numpy(),
        "lot_ids": E["lot_ids"].fillna("").astype(str).to_numpy(),
    })
    P = P[P["nb"] != c].sort_values(["weight", "amount"], ascending=False).reset_index(drop=True)
    nb = N.nodes.iloc[P["nb"].to_numpy()]
    P["label"] = (nb["mlabel"] if mask else nb["name"]).to_numpy()
    P["type"] = nb["type"].to_numpy()
    P["risk_level"] = nb["risk_level"].to_numpy()
    P["oid"] = (nb["mid"] if mask else nb["id"]).to_numpy()
    P["cluster"] = nb["cluster"].to_numpy()
    return P


def _explanations(row: pd.Series, partners: pd.DataFrame, mask: bool) -> list[dict]:
    """Bir gaplik o'zbekcha signallar (raqamlar ma'lumotdan; ayblov emas)."""
    out: list[dict] = []
    typ = row["type"]
    lots = int(row["n_lots_etender"])

    def add(key: str, value: float, text: str) -> None:
        out.append({"key": key, "value": _f(value, 3), "text": text})

    if row["red_lots"] > 0:
        add("red_lots", row["red_share"],
            f"{int(row['red_lots'])} ta lot yuqori signal bilan baholangan (baholangan lotlarning "
            f"{row['red_share']:.0%} i).")
    if lots >= 3 and row["r_low_comp"] >= 0.5:
        add("single_bidder", row["r_low_comp"],
            f"Lotlarining {row['r_low_comp']:.0%} ida 2 yoki undan kam ishtirokchi qatnashgan.")
    if lots >= 3 and row["r_no_drop"] >= 0.5:
        add("price_drop_low", row["r_no_drop"],
            f"Lotlarining {row['r_no_drop']:.0%} ida shartnoma narxi boshlang'ich narxdan 1% dan kam pasaygan.")
    con = partners[partners["edge_type"] == "contract"]
    if row["n_lots"] >= 3 and row["r_concentration"] >= 0.5 and len(con):
        who = "buyurtmachiga" if typ == "supplier" else "yetkazib beruvchiga"
        add("customer_top_share", row["r_concentration"],
            f"Shartnomalarining {row['r_concentration']:.0%} i bitta {who} to'g'ri keladi ({con.iloc[0]['label']}).")
    if lots >= 3 and row["r_repeat"] >= 0.5:
        add("repeat_pair", row["r_repeat"],
            f"Lotlarining {row['r_repeat']:.0%} i avval ham shartnoma tuzgan buyurtmachi–yetkazib beruvchi "
            f"juftligiga tegishli.")
    if row["n_handoff"] > 0:
        txt = (f"Rad etish → 2-o'rindagi firmaga o'tish zanjirlarida {int(row['n_handoff'])} marta ishtirok etgan."
               if typ == "supplier" else
               f"Ushbu buyurtmachining {int(row['n_handoff'])} ta lotida g'olib rad etib, lot 2-o'rindagi firmaga o'tgan.")
        add("handoff", row["r_handoff"], txt)
    cob = partners[(partners["edge_type"] == "cobid") & (partners["count"] >= 2)]
    if typ == "supplier" and len(cob):
        p = cob.sort_values(["jaccard", "count"], ascending=False).iloc[0]
        me = row["mlabel"] if mask else row["name"]
        if p["never_beat"]:
            winner, loser = (me, p["label"]) if p["my_wins"] > 0 else (p["label"], me)
            add("never_beat", p["jaccard"],
                f"{loser} {int(p['count'])} marta {winner} bilan birga qatnashgan va har safar {winner} yutgan.")
        else:
            add("pair_jaccard", p["jaccard"],
                f"{me} va {p['label']} {int(p['count'])} ta savdoda birga qatnashgan (o'xshashlik {p['jaccard']:.0%}).")
    return out


def _last_lots(row: pd.Series, n: int = 8) -> list[dict]:
    """Bizning lots.parquet dan shu tugunning oxirgi lotlari (lot sahifasiga havola uchun)."""
    if row["type"] not in CORE_TYPES or not row["stir"]:
        return []
    L = cache.lots()
    if L.df.empty:
        return []
    if row["type"] == "supplier":
        pos = L.by_winner_masked.get(row["alias"]) if row["is_person"] else L.by_winner_key.get("S:" + row["stir"])
        other = "customer_masked"
    else:
        pos = L.by_customer_masked.get(row["alias"]) if row["is_person"] else L.by_customer_stir.get(row["stir"])
        other = "winner_masked"
    if pos is None:
        return []
    out = []
    for r in L.df.iloc[pos[:n]].itertuples(index=False):
        out.append({
            "lot_id": str(r.lot_id), "title": str(r.title or ""),
            "date": None if pd.isna(r.protocol_date) else pd.Timestamp(r.protocol_date).strftime("%Y-%m-%d"),
            "amount_som": _f(r.amount_som, 0), "score": _f(r.score, 0),
            "counterparty": getattr(r, other) or None,
        })
    return out


@router.get("/node/{node_id}")
def node_profile(
    node_id: str,
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
):
    _guard(role)
    N = net()
    m = _is_masked(mask, masked)
    c = _resolve(N, node_id)
    row = N.nodes.iloc[c]
    P = _partners(N, c, m)
    partners = []
    # reestr bog'lanishlari doim ro'yxatda (vazni eng katta), qolganlari vazn bo'yicha
    for r in P.head(14).itertuples(index=False):
        item = {"id": r.oid, "type": r.type, "label": r.label, "weight": _f(r.weight), "edge_type": r.edge_type,
                "risk_level": r.risk_level, "count": int(r.count), "amount": _f(r.amount, 0), "cluster": int(r.cluster)}
        if r.edge_type == "handoff":
            item["direction"] = r.direction
        if r.edge_type == "cobid":
            item["jaccard"] = _f(r.jaccard, 3)
            item["never_beat"] = bool(r.never_beat)
        if r.edge_type == "registry":
            item["fields"] = [f for f in r.fields.split(",") if f]
            item["lot_ids"] = [x for x in r.lot_ids.split(",") if x]
        partners.append(item)

    own = int(row["cluster"])
    cc = P.loc[P["cluster"] != own, "cluster"].value_counts().head(5) if len(P) else pd.Series(dtype=int)
    sizes = N.clusters["n_nodes"]
    nearest = [{"cluster": int(k), "size": int(sizes.get(k, 0)), "shared_links": int(v)} for k, v in cc.items()]

    a, b = np.searchsorted(N.tl_ids, row["id"], "left"), np.searchsorted(N.tl_ids, row["id"], "right")
    timeline = [{"month": r.month, "amount": _f(r.amount, 0), "lots": int(r.lots), "red": int(r.red)}
                for r in N.timeline.iloc[a:b].itertuples(index=False)]

    expl = _explanations(row, P, m)
    texts = [e["text"] for e in expl] + ([CLOSING] if row["risk_level"] == "qizil" else [])
    clu = N.clusters.loc[own] if own in N.clusters.index else None
    return {
        "id": row["mid"] if m else row["id"],
        "type": row["type"],
        "type_uz": TYPE_UZ.get(row["type"], row["type"]),
        "label": row["mlabel"] if m else row["name"],
        "stir": (row["mstir"] if m else row["stir"]) or None,
        "risk_score": _f(row["risk_score"], 1) or 0.0,
        "risk_level": row["risk_level"],
        "cluster": own,
        "masked": bool(m and row["is_person"]),
        "region": row["region"] or None,
        "metrics": {
            "pagerank": _f(row["pagerank"]), "betweenness": _f(row["betweenness"]),
            "pagerank_pct": _f(row["_pr_pct"], 4),
            "degree": int(row["degree"]), "weighted_degree": _f(row["weighted_degree"]),
            "lots": int(row["n_lots"]), "lots_etender": int(row["n_lots_etender"]),
            "contract_amount": _f(row["total_amount"], 0), "red_lots": int(row["red_lots"]),
            "scored_lots": int(row["n_scored"]), "red_share": _f(row["red_share"], 4),
            "risk_mean": _f(row["risk_mean"], 1), "risk_max": _f(row["risk_max"], 0),
            "protocol_bids": int(row["n_bids"]), "protocol_wins": int(row["n_protocol_wins"]),
            "handoffs": int(row["n_handoff"]),
        },
        "radar": [{"axis": lab, "key": col, "value": _f(min(max(float(row[col] or 0), 0.0), 1.0), 3), "hint": hint}
                  for col, lab, hint in RADAR] if row["type"] in CORE_TYPES else [],
        "partners": partners,
        "nearest_clusters": nearest,
        "cluster_info": None if clu is None else {
            "size": int(clu["n_nodes"]), "red_share": _f(clu["red_share"], 4), "density": _f(clu["density"], 5),
            "total_amount": _f(clu["total_amount"], 0)},
        "timeline": timeline,
        "last_lots": _last_lots(row),
        "signals": expl,
        "explanations": texts,
        "ladder": _ladder(row, P),
        "disclaimer": DISCLAIMER,
        "credit": CREDIT,
    }


# ---------------------------------------------------------------- dalil zinasi
def _plain_fields(fields: list[str]) -> list[str]:
    out: list[str] = []
    for f in fields:
        t = REG_FIELDS.get(f)
        if t and t not in out:
            out.append(t)
    return out


SIGNAL_TAG = {"registry": "Bog‘liqlik (reestr)", "handoff": "Lot uzatish", "cobid": "Birga qatnashish",
              "concentration": "Bitta buyurtmachiga bog‘liqlik"}
STRENGTH_LABEL = {"strong": "kuchli signal", "medium": "o‘rta", "weak": "zaif — yolg‘iz o‘zi dalil emas"}


def _cp(P: pd.DataFrame, n: int = 3) -> list[dict]:
    """Bosiladigan hamkorlar (tugun id, nom, tur). Firma nomlari demo niqobini frontend qo'llaydi."""
    return [{"id": str(r.oid), "label": str(r.label), "type": str(r.type)} for r in P.head(n).itertuples(index=False)]


def _ladder(row: pd.Series, P: pd.DataFrame) -> dict:
    """"Nega tekshirishga arziydi": dalillar kuchi bo'yicha (1) reestr, (2) lot uzatish, (3) takroriy birga
    qatnashish, (4) bitta buyurtmachiga bog'liqlik. Har qator: nima o'lchangan (what), signal turi (tag), kuchi
    (strength_label) va bosiladigan hamkor(lar). Ism, manzil, telefon yo'q — faqat mos maydon nomi."""
    items: list[dict] = []

    def add(key: str, rank: int, strength: str, count: int, what: str, cps: list[dict], **extra) -> None:
        items.append({"key": key, "rank": rank, "strength": strength, "count": int(count), "tag": SIGNAL_TAG[key],
                      "strength_label": STRENGTH_LABEL[strength], "what": what, "counterparts": cps,
                      "label": SIGNAL_TAG[key], "short": what, "text": extra.pop("text", what), **extra})

    reg = P[P["edge_type"] == "registry"] if len(P) else P
    if len(reg):
        fields = _plain_fields([f for x in reg["fields"] for f in str(x).split(",") if f])
        n_lots = len({x for v in reg["lot_ids"] for x in str(v).split(",") if x})
        add("registry", 1, "strong", len(reg),
            f"G‘olib va 2-o‘rindagi firma reestrda bog‘liq: {', '.join(fields)} ({n_lots} lotda). Bog‘liq firma:",
            _cp(reg), fields=fields, badge="kuchli signal",
            text=(f"{len(reg)} ta firma bilan {n_lots} ta lotda biri g‘olib, biri 2-o‘rinda bo‘lgan. Bu belgi jurnalistlar "
                  f"tekshirgan lotlarning 21% ida, nazorat lotlarining 1% ida bor."))
    hand = P[P["edge_type"] == "handoff"] if len(P) else P
    n_hand = int(row["n_handoff"]) if row["type"] == "supplier" else int(hand["count"].sum()) if len(hand) else 0
    if n_hand > 0 or len(hand):
        out_n = int(hand.loc[hand["direction"] == "out", "count"].sum()) if len(hand) else 0
        in_n = int(hand.loc[hand["direction"] == "in", "count"].sum()) if len(hand) else 0
        if row["type"] == "supplier" and len(hand):
            what = f"Yutgan lotini rad etib boshqasiga uzatgan: {out_n} marta; rad etilgan lotni olgan: {in_n} marta. Kim bilan:"
        elif row["type"] == "supplier":
            what = f"Rad etish → 2-o‘rindagi firmaga o‘tish zanjirlarida {n_hand} marta qatnashgan."
        else:
            what = f"Bu buyurtmachining {n_hand} ta lotida g‘olib rad etgan, lot 2-o‘rindagi firmaga o‘tgan."
        add("handoff", 2, "medium", max(n_hand, out_n + in_n), what,
            _cp(hand.sort_values("count", ascending=False)) if len(hand) else [])
    cob = P[(P["edge_type"] == "cobid") & (P["count"] >= 2)] if len(P) else P
    if len(cob):
        cob = cob.sort_values("count", ascending=False)
        top = int(cob["count"].max())
        add("cobid", 3, "weak", len(cob),
            f"{len(cob)} ta firma bilan bir lotlarda 2 va undan ko‘p marta birga qatnashgan (eng ko‘pi {top} marta). Kim bilan:",
            _cp(cob))
    con = P[P["edge_type"] == "contract"] if len(P) else P
    if row["type"] in CORE_TYPES and row["n_lots"] >= 3 and float(row["r_concentration"] or 0) >= 0.5 and len(con):
        who = "buyurtmachi" if row["type"] == "supplier" else "yetkazib beruvchi"
        pct = float(row["r_concentration"])
        add("concentration", 4, "weak", int(round(pct * 100)),
            f"Shartnomalarining {pct:.0%} i bitta {who} bilan:", _cp(con.sort_values(["count", "amount"], ascending=False), 1),
            unit="%")
    strong = any(i["key"] in ("registry", "handoff") for i in items)
    n_con = int((P["edge_type"] == "contract").sum()) if len(P) else 0
    n_cob = int((P["edge_type"] == "cobid").sum()) if len(P) else 0
    note = None if strong else "Bu firmada kuchli signal yo‘q — faqat kontekst."
    return {"items": items, "weak_only": not strong, "note": note, "contracts": n_con, "cobids": n_cob}


@router.get("/registry")
def registry_view(
    per_node: int = Query(6, ge=0, le=20, description="har bir reestr firmasi uchun eng kuchli qo'shnilar soni"),
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
):
    """Standart ko'rinish: reestrda bog'liq g'olib–zaxira firmalar va ularning bevosita qo'shnilari (1-daraja).
    Tovar guruhi/hudud tugunlari qo'shilmaydi: faqat firma va buyurtmachilar."""
    _guard(role)
    N = _net_or_none()
    if N is None:
        return _empty({"registry_edges": 0, "registry_firms": []})
    m = _is_masked(mask, masked)
    em = _edge_mask(N, set(CORE_TYPES), 1)
    reg = np.flatnonzero(N.etype == REG_CODE)
    R = sorted(set(N.si[reg].tolist()) | set(N.ti[reg].tolist()))
    keep = list(R)
    kset = set(keep)
    for c in R:
        if not per_node:
            break
        eidx = N.inc_idx[N.inc_ptr[c]:N.inc_ptr[c + 1]]
        eidx = eidx[em[eidx] & (N.etype[eidx] != REG_CODE)]
        if not len(eidx):
            continue
        nb = np.where(N.si[eidx] == c, N.ti[eidx], N.si[eidx])
        order = np.lexsort((-N.edges["amount"].to_numpy()[eidx], -N.w[eidx]))
        added = 0
        for p in nb[order]:
            if added >= per_node:
                break
            if int(p) not in kset:
                keep.append(int(p))
                kset.add(int(p))
            added += 1
    ids = N.nodes["mid" if m else "id"].to_numpy()
    return _graph_payload(N, keep, em, m, {"registry_edges": int(len(reg)),
                                           "registry_firms": [str(ids[p]) for p in R], "truncated": False})


_RINGS: dict = {"sig": None, "data": None}


@router.get("/rings")
def rings_info(role: Literal["inspector", "commission"] = "inspector"):
    """Halqalar uchun oddiy izoh: halqa turi (rad etish zanjiri / birga qatnashish / aralash) va a'zolardan
    birortasi reestrda bog'liqmi. Turi grafdagi a'zolar orasidagi haqiqiy qirralardan aniqlanadi."""
    _guard(role)
    N = _net_or_none()
    gp = DATA / "groups.parquet"
    if N is None or not gp.exists():
        return {"rings": {}, "available": False}
    sig = (id(N), gp.stat().st_mtime_ns)
    if _RINGS["sig"] == sig:
        return _RINGS["data"]
    G = pd.read_parquet(gp, columns=["group_id", "kind", "members"])
    out: dict[str, dict] = {}
    reg_flag = N.nodes["has_registry"].to_numpy()
    for g in G.itertuples(index=False):
        try:
            members = [k for k, _ in json.loads(g.members)]
        except (TypeError, ValueError):
            members = []
        P = []
        for k in members:
            k = str(k)
            nid = ("s:" + k[2:]) if k.startswith("S:") else None
            p = N.pos.get(nid) if nid else N.alias_to_pos.get(k[2:].upper())
            if p is not None:
                P.append(int(p))
        nm = _node_mask(N, P) if P else np.zeros(len(N.nodes), bool)
        inside = nm[N.si] & nm[N.ti]
        n_hand = int((inside & (N.etype == EDGE_TYPES.index("handoff"))).sum())
        cob_e = inside & (N.etype == EDGE_TYPES.index("cobid"))
        n_cob = int((cob_e & (N.edges["count"].to_numpy() >= 2)).sum())
        reg_e = inside & (N.etype == REG_CODE)
        reg_members = int(sum(reg_flag[p] for p in P))
        fields = _plain_fields([f for x in N.edges.loc[reg_e, "fields"] for f in str(x).split(",") if f])
        base = "cobid" if g.kind == "always_loser" else "refusal"
        mixed = (base == "refusal" and n_cob > 0) or (base == "cobid" and n_hand > 0)
        kind_plain = "mixed" if mixed else base
        if kind_plain == "refusal":
            text = ("Rad etish zanjiri: g'olib lotni rad etadi va lot shu guruhdagi boshqa firmaga o'tadi"
                    + (" (zich bog'langan jamoa)." if g.kind == "community" else "."))
        elif kind_plain == "cobid":
            text = "Birga qatnashish: firmalar bir lotlarda qayta-qayta qatnashadi, har safar bir xil firma yutqazadi."
        else:
            text = "Aralash: firmalar ham lotni bir-biriga uzatadi, ham bir lotlarda qayta-qayta birga qatnashadi."
        out[str(g.group_id)] = {"kind_plain": kind_plain, "text": text, "registry_members": reg_members,
                                "registry_inside": int(reg_e.sum()), "registry_fields": fields,
                                "handoff_edges": n_hand, "cobid_edges": n_cob}
    data = {"rings": out, "available": True, "disclaimer": DISCLAIMER}
    _RINGS.update(sig=sig, data=data)
    return data


@router.get("/registry-pairs")
def registry_pairs(
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
):
    """Reestrda bog'liq g'olib–zaxira juftliklari, dalili ko'pidan (rad etish zanjiri, takroriy birga qatnashish,
    yuqori signalli lotlar) boshlab. Standart "firma atrofi" ko'rinishi birinchi juftlikdan boshlanadi."""
    _guard(role)
    N = _net_or_none()
    if N is None:
        return {"pairs": [], "available": False}
    m = _is_masked(mask, masked)
    nodes = N.nodes
    ids = nodes["mid" if m else "id"].to_numpy()
    labels = nodes["mlabel" if m else "name"].to_numpy()
    cob = (N.etype == EDGE_TYPES.index("cobid")) & (N.edges["count"].to_numpy() >= 2)
    n_cob = np.bincount(np.concatenate([N.si[cob], N.ti[cob]]), minlength=len(nodes))

    def ev(p: int) -> float:
        return (3 * (nodes.at[p, "n_handoff"] > 0) + min(int(n_cob[p]), 3) + 2 * (nodes.at[p, "red_lots"] > 0)
                + min(int(nodes.at[p, "degree"]), 6) / 6)

    out = []
    for e in np.flatnonzero(N.etype == REG_CODE):
        a, b = int(N.si[e]), int(N.ti[e])
        fields = [f for f in str(N.edges.at[e, "fields"]).split(",") if f]
        out.append({"source": str(ids[a]), "target": str(ids[b]), "source_label": str(labels[a]),
                    "target_label": str(labels[b]), "source_type": str(nodes.at[a, "type"]),
                    "fields": fields, "lots": int(N.edges.at[e, "count"]),
                    "score": round(float(ev(a) + ev(b) + len(_plain_fields(fields))), 2)})
    # most distinct match types first (founder / director / cross-role beat address-only); a shared address alone
    # can be a business centre, so address-only pairs go last and never become the default view
    for x in out:
        plain = _plain_fields(x["fields"])
        x["address_only"] = plain == ["bir manzil"]
        x["n_types"] = len(plain)
    out.sort(key=lambda x: (x["address_only"], -x["n_types"], -x["score"]))
    return {"pairs": out, "available": True}


# ---------------------------------------------------------------- tahlil paneli (umumiy ko'rsatkichlar, munosabatlar)
_OVERVIEW: dict = {"sig": None, "data": None}


@router.get("/overview")
def overview(role: Literal["inspector", "commission"] = "inspector"):
    """Tarmoq tahlili paneli uchun yengil yig'indi: oylik faollik (buyurtmachi tomoni — har bir shartnoma lot bir
    marta), yillar bo'yicha sanasi bor qirralar soni, tugun/qirra turlari soni va lot signali bo'yicha 3 daraja:
    qizil (risk_level=qizil), sariq (yuqori signalli lot bor, ulushi chegaradan past), yashil (yuqori signalli lot yo'q)."""
    _guard(role)
    N = _net_or_none()
    if N is None:
        return {"available": False, "months": [], "years": [], "node_types": {}, "edge_types": {}, "signal": {},
                "clusters": 0}
    sig = id(N)
    if _OVERVIEW["sig"] == sig:
        return _OVERVIEW["data"]
    nodes = N.nodes
    cust = set(nodes.loc[nodes["type"] == "customer", "id"])
    tl = N.timeline[N.timeline["node_id"].isin(cust)]
    mon = tl.groupby("month", sort=True).agg(lots=("lots", "sum"), red=("red", "sum"), amount=("amount", "sum"))
    months = [{"month": str(k), "lots": int(r.lots), "red": int(r.red), "amount": _f(r.amount, 0)}
              for k, r in mon.iterrows()]
    years: dict[int, dict] = {}
    for x in months:
        y = int(x["month"][:4])
        d = years.setdefault(y, {"year": y, "lots": 0, "red": 0, "edges": 0})
        d["lots"] += x["lots"]
        d["red"] += x["red"]
    if len(N.fy) == len(N.etype):
        for y, d in years.items():
            d["edges"] = int(((N.fy >= 0) & (N.fy <= y) & (N.ly >= y)).sum())
    core = nodes["type"].isin(CORE_TYPES).to_numpy()
    red = core & (nodes["risk_level"] == "qizil").to_numpy()
    amber = core & ~red & (nodes["red_lots"].fillna(0) > 0).to_numpy()
    data = {
        "available": True,
        "months": months,
        "years": [years[k] for k in sorted(years)],
        "node_types": {t: int((nodes["type"] == t).sum()) for t in NODE_TYPES},
        "edge_types": {t: int((N.etype == i).sum()) for i, t in enumerate(EDGE_TYPES)},
        "signal": {"qizil": int(red.sum()), "sariq": int(amber.sum()), "yashil": int((core & ~red & ~amber).sum())},
        "clusters": int(len(N.clusters)),
        "dated_edges": ["contract", "handoff"],
        "disclaimer": DISCLAIMER,
        "credit": CREDIT,
    }
    _OVERVIEW.update(sig=sig, data=data)
    return data


REL_ORDER = ("registry", "handoff", "cobid", "contract", "sells", "located")


@router.get("/relations/{node_id}")
def relations(
    node_id: str,
    per_type: int = Query(40, ge=1, le=200),
    role: Literal["inspector", "commission"] = "inspector",
    mask: int = Query(1, ge=0, le=1),
    masked: Optional[int] = Query(None, ge=0, le=1),
):
    """Daraxt ko'rinishi: tugunning barcha bevosita aloqalari qirra turi bo'yicha guruhlangan (aniq son) va har
    guruhdan eng ko'p lotli `per_type` ta hamkor. Faqat o'qish; ism/STIR niqobi boshqa endpointlardagidek."""
    _guard(role)
    N = net()
    m = _is_masked(mask, masked)
    c = _resolve(N, node_id)
    row = N.nodes.iloc[c]
    P = _partners(N, c, m)
    groups = []
    if len(P):
        nb = N.nodes.iloc[P["nb"].to_numpy()]
        P = P.assign(red_lots=nb["red_lots"].fillna(0).astype(int).to_numpy(),
                     n_lots=nb["n_lots"].fillna(0).astype(int).to_numpy(),
                     is_person=(nb["is_person"].astype(bool) & m).to_numpy())
        for t in REL_ORDER:
            S = P[P["edge_type"] == t]
            if not len(S):
                continue
            S = S.sort_values(["count", "amount"], ascending=False)
            items = []
            for r in S.head(per_type).itertuples(index=False):
                it = {"id": str(r.oid), "label": str(r.label), "type": str(r.type), "risk_level": str(r.risk_level),
                      "red_lots": int(r.red_lots), "lots": int(r.n_lots), "count": int(r.count),
                      "amount": _f(r.amount, 0), "masked": bool(r.is_person)}
                if t == "handoff":
                    it["direction"] = r.direction
                if t == "registry":
                    it["fields"] = [f for f in str(r.fields).split(",") if f]
                items.append(it)
            groups.append({"type": t, "count": int(len(S)), "lots": int(S["count"].sum()), "items": items,
                           "truncated": bool(len(S) > per_type)})
    return {
        "center": {"id": row["mid"] if m else row["id"], "type": row["type"],
                   "label": row["mlabel"] if m else row["name"], "risk_level": row["risk_level"],
                   "risk_score": _f(row["risk_score"], 1) or 0.0, "red_lots": int(row["red_lots"]),
                   "lots": int(row["n_lots"]), "masked": bool(m and row["is_person"]),
                   "region": row["region"] or None},
        "groups": groups,
        "disclaimer": DISCLAIMER,
        "credit": CREDIT,
    }
