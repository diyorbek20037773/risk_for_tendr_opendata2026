"""Ochiq ball tizimi (POINTS): g'olib va 2-o'rindagi firma juftligi bo'yicha guruhlangan belgilar.

Qoida (egasi tasdiqlagan):
- Har bir guruhda faqat ENG KATTA ball hisoblanadi; guruhlar yig'indisi, ko'pi bilan 100.
- A "Bitta shaxs boshqaradi": bir ta'sischi / bir rahbar / biri rahbar, boshqasida ta'sischi -> 50
- B "Bitta aloqa": bir telefon / bir email -> 40 (buxgalter yoki registrator bo'lishi mumkin)
- C "Bitta joy": bir manzil (uy darajasida) -> 20 (biznes markaz bo'lishi mumkin)
- D "Xulq-atvor": yangi juftlik 20; ikkalasi 30 kun ichida ro'yxatdan o'tgan 10; bayonnoma dam olish kunida 5 (guruh max 20)
- Qolgan hamma narsa (narx, vaqt, boshqa signallar) 0 ball: faqat "Qo'shimcha ma'lumot".
- Daraja (svetofor, rol kabinetlari bilan bir xil): >=40 "Ko'rish kerak" (qizil); 25-39 "Navbatda" (sariq);
  20-24 "Kuzatuv" (yashil); <20 daraja yo'q.
- Reestr tekshirilmagan bo'lsa A-C "tekshirilmagan" (0 emas): match=None.

Ma'lumot: data/risk_cases.json (pipeline/risk_cases.py) + NeoTech agenti (data/agent/agent_cases.json, links{}).
Maxfiylik: xom manzil, telefon, email, shaxs ismi yo'q — faqat qaysi maydon mos kelgani. orginfo havolasi faqat yuridik
shaxs STIR i bo'yicha (YTT uchun havola yo'q).
"""
from __future__ import annotations

import threading

import pandas as pd

GROUPS = [
    dict(key="A", label="Bitta shaxs boshqaradi", registry=True, note=None,
         fields=[("same_founder", "bir ta'sischi", 50), ("same_director", "bir rahbar", 50),
                 ("cross_role", "biri rahbar, boshqasida ta'sischi", 50)]),
    dict(key="B", label="Bitta aloqa", registry=True, note="buxgalter yoki registrator bo'lishi mumkin",
         fields=[("same_phone", "bir telefon", 40), ("same_email", "bir email", 40)]),
    dict(key="C", label="Bitta joy", registry=True, note="biznes markaz bo'lishi mumkin",
         fields=[("same_address_house", "bir manzil (uy)", 20)]),
    dict(key="D", label="Xulq-atvor", registry=False, note=None,
         fields=[("new_pair", "yangi juftlik", 20), ("reg_within_30d", "30 kun ichida ro'yxatdan o'tgan", 10),
                 ("weekend", "bayonnoma dam olish kunida", 5)]),
]
REGISTRY_FIELDS = [f for g in GROUPS if g["registry"] for f, _, _ in g["fields"]] + ["reg_within_30d"]
CAP = 100
BANDS = [(40, "review", "Ko'rish kerak"), (25, "queue", "Navbatda"), (20, "watch", "Kuzatuv")]
DISCLAIMER = "Tekshirishga arziydi — ayblov emas"
ETENDER_LOT = "https://etender.uzex.uz/lot/{trade_id}"
ORGINFO_SEARCH = "https://orginfo.uz/uz/search/all/?q={stir}"


def band_of(total: int):
    for lo, key, label in BANDS:
        if total >= lo:
            return dict(key=key, label=label)
    return None


def score_fields(state: dict) -> dict:
    """state: field -> True / False / None (None = tekshirilmagan). Sof funksiya: validatsiya ham shuni ishlatadi."""
    groups, unchecked, total = [], [], 0
    for g in GROUPS:
        fields = [dict(field=f, label=lbl, points=p, match=state.get(f)) for f, lbl, p in g["fields"]]
        hit = [x for x in fields if x["match"] is True]
        pts = max((x["points"] for x in hit), default=0)
        all_none = all(x["match"] is None for x in fields)
        status = "matched" if hit else "unchecked" if all_none else "none"
        if all_none:
            unchecked.append(g["key"])
        total += pts
        groups.append(dict(key=g["key"], label=g["label"], points=pts, max=max(p for _, _, p in g["fields"]),
                           status=status, matched=[x["label"] for x in hit], fields=fields,
                           note=g["note"] if hit else None))
    total = min(CAP, total)
    b = band_of(total)
    return dict(total=total, band=b, groups=groups, unchecked=unchecked)


# ---------------------------------------------------------------- ma'lumot (keshlangan)
_lock = threading.Lock()
_C = {"doc": None, "by_lot": None, "pairs": None}


def _index():
    from app.api import risks
    doc = risks._load()
    with _lock:
        if _C["doc"] is not doc:
            _C.update(doc=doc, by_lot={o["lot_id"]: o for o in doc["lots"]})
        return _C["by_lot"]


def _pairs():
    """lot_id -> (g'olib (key, nom), 2-o'rindagi firma (key, nom)) bayonnoma takliflaridan; orginfo havolasi uchun."""
    with _lock:
        if _C["pairs"] is None:
            from app.pipeline.risk_cases import DATA
            B = pd.read_parquet(DATA / "bids.parquet", columns=["lot_id", "firm", "key", "is_winner", "is_reserve"])
            out = {}
            for side, col in (("w", "is_winner"), ("r", "is_reserve")):
                for x in B[B[col]].drop_duplicates("lot_id").itertuples():
                    out.setdefault(x.lot_id, {})[side] = (str(x.key or ""), str(x.firm or ""))
            # reestr testi lotlari (bizning 1 425 bayonnomada yo'q): registry.parquet dagi STIR
            rp = DATA / "registry.parquet"
            if rp.exists():
                import json
                for x in pd.read_parquet(rp).itertuples():
                    d = json.loads(x.registry)
                    for side, k in (("w", "winner"), ("r", "reserve")):
                        stir = str((d.get(k) or {}).get("stir") or "").strip()
                        if stir and side not in out.get(x.lot_id, {}):
                            out.setdefault(x.lot_id, {})[side] = ("S:" + stir, "")
            _C["pairs"] = out
        return _C["pairs"]


def _legal_stir(key: str | None, name: str | None):
    from app.pipeline.common import is_individual
    k = str(key or "")
    stir = k[2:] if k.startswith("S:") else k
    if not (stir.isdigit() and len(stir) == 9 and stir[0] in "23") or (name and is_individual(name)):
        return None                       # YTT / jismoniy shaxs STIR i: havola yo'q
    return stir


def _firm_links(lot_id, item, case):
    from app.pipeline.common import is_individual
    p = _pairs().get(lot_id, {})
    out = {}
    for side, s, stir_key in (("winner", "w", "winner_stir"), ("reserve", "r", "reserve_stir")):
        key, name = p.get(s, ("", ""))
        if not key and case:
            key = case.get(stir_key) or ""
        f = (item or {}).get(side) or {}
        individual = bool(f.get("individual")) or is_individual(name) or is_individual(f.get("name"))
        stir = None if individual else _legal_stir(key, name)
        out[side] = dict(individual=individual, known=bool(key or f.get("firm_id")),
                         orginfo_url=ORGINFO_SEARCH.format(stir=stir) if stir else None)
    return out


def _agent_case(lot_id):
    try:
        from app.api import agent_feed
        return agent_feed.case_for(lot_id)
    except Exception:
        return None


def lot_points(lot_id, full: bool = True) -> dict:
    """{total, band, groups:[{key,label,points,matched,note,status,fields}], unchecked:[...], ...}."""
    lot_id = str(lot_id)
    item = _index().get(lot_id)
    case = _agent_case(lot_id)
    state = {f: None for g in GROUPS for f, _, _ in g["fields"]}
    info, source, checked_at, trade_id = None, None, None, None
    if item is not None:
        trade_id = item.get("trade_id")
        if item.get("registry_checked"):
            m = set(item.get("matches") or [])
            for f in REGISTRY_FIELDS:
                state[f] = f in m
            source = item.get("source_registry")
            checked_at = item.get("orginfo_as_of")
        state["new_pair"] = item.get("new_pair")
        info = item.get("new_pair_info") or None
        state["weekend"] = bool(item.get("weekend")) if item.get("protocol_date") else None
    elif case is not None:
        # risk_cases.json da yo'q agent loti (reestr tekshirilmagan / 2-o'rindagi firma yo'q): faqat agent links{}
        trade_id = case.get("trade_id")
        links = case.get("links") if isinstance(case.get("links"), dict) else {}
        if "new_pair" in links:
            state["new_pair"] = bool(links["new_pair"])
        if "weekend_protocol" in links:
            state["weekend"] = bool(links["weekend_protocol"])
    out = score_fields(state)
    np_info = None
    if info and info.get("winner_prior_wins") is not None:
        np_info = dict(winner_prior_wins=int(info["winner_prior_wins"]), reserve_prior_wins=int(info["reserve_prior_wins"]))
    for g in out["groups"]:
        if g["key"] == "D":
            g["new_pair_info"] = np_info
    reg_checked = any(state[f] is not None for f in REGISTRY_FIELDS)
    out.update(
        lot_id=lot_id, registry_checked=reg_checked, registry_source=source if reg_checked else None,
        registry_checked_at=checked_at if reg_checked else None,
        pair_known=bool((item is not None and (item.get("reserve") or {}).get("firm_id"))
                        or (case and case.get("reserve_stir"))),
        firms=_firm_links(lot_id, item, case),
        etender_url=ETENDER_LOT.format(trade_id=trade_id) if trade_id else None,
        protocol_url=None,      # bayonnoma PDF faqat POST (xeshlangan kalit) orqali: ochiq GET havola yo'q
        disclaimer=DISCLAIMER, cap=CAP,
        compared=dict(n=2, n_participants=_n_participants(item, case),
                      text="2 firma solishtirildi: g'olib va 2-o'rindagi firma"),
        frequency=_frequency(lot_id, state) if reg_checked else None,
        registry_as_of=(checked_at or (item or {}).get("orginfo_as_of")) if reg_checked else None,
        protocol_date=(item or {}).get("protocol_date") or (case or {}).get("protocol_date"),
        next_step=_next_step(out["groups"]),
        net_pair=_net_pair(lot_id, item, case) if full else None,
    )
    return out


# ---------------------------------------------------------------- lot sahifasi: chastota, keyingi qadam, Tarmoq
NEXT_STEP = {
    "A": "tender sanasidagi ta'sischi va rahbar tarkibini so'rash (Adliya vazirligi)",
    "B": "tender sanasidagi aloqa ma'lumotini tekshirish",
    "C": "manzil turini tekshirish: biznes markazmi yoki bitta xonadonmi",
    "D": "ikki firmaning boshqa lotlarini va reestrini tekshirish",
}
FREQ_FIELDS = (("same_address_house", "address", "bu manzil"), ("same_phone", "phone", "bu telefon"),
               ("same_email", "email", "bu email"))
# maydoni ma'lum firmalar (maxraj) — registry_freq.json "n_known"; hamma firmada bo'lmasa shu son bilan yoziladi
FREQ_KNOWN = {"address": "Manzili", "phone": "Telefoni", "email": "Emaili"}
FREQ_SHARED = 3          # >= 3 firmada uchrasa: biznes markaz / umumiy buxgalter bo'lishi mumkin
FREQ_NOTE = "biznes markaz / umumiy buxgalter bo'lishi mumkin"
_F = {"doc": None, "mtime": None}


def _freq_doc():
    """app/data/registry_freq.json (pipeline/registry_freq.py): faqat sonlar, xom qiymat yo'q."""
    from app.pipeline.risk_cases import DATA
    import json
    p = DATA / "registry_freq.json"
    mt = p.stat().st_mtime if p.exists() else None
    with _lock:
        if _F["mtime"] != mt:
            _F.update(doc=json.loads(p.read_text(encoding="utf-8")) if p.exists() else None, mtime=mt)
        return _F["doc"]


def _frequency(lot_id, state):
    doc = _freq_doc()
    if not doc:
        return None
    rec = (doc.get("lots") or {}).get(lot_id) or {}
    n_firms = int(doc.get("n_firms") or 0)
    known = doc.get("n_known") or {}
    items = []
    for field, key, what in FREQ_FIELDS:
        if state.get(field) is not True:
            continue
        n = rec.get(key)
        if n is None:
            continue
        m = int(known.get(key) or n_firms)
        text = (f"{FREQ_KNOWN[key]} ma'lum {m} firmadan {int(n)} tasida uchraydi" if 0 < m < n_firms
                else f"{what} bizdagi {n_firms} firmaning {int(n)} tasida uchraydi")
        items.append(dict(field=field, n=int(n), n_firms=n_firms, n_known=m, shared=int(n) >= FREQ_SHARED,
                          text=text, note=FREQ_NOTE if int(n) >= FREQ_SHARED else None))
    return dict(n_firms=n_firms, n_known={k: int(known.get(k) or n_firms) for k in FREQ_KNOWN},
                as_of=doc.get("as_of"), items=items, cross_role=rec.get("cross_role"))


def _next_step(groups):
    """Eng kuchli mos guruh bo'yicha bitta jumla: A > B > C > D."""
    for g in groups:
        if g["status"] == "matched" and g["points"] > 0:
            return dict(group=g["key"], text=NEXT_STEP[g["key"]])
    return None


def _n_participants(item, case):
    for src in (item, case):
        v = (src or {}).get("n_participants")
        if v:
            try:
                return int(v)
            except (TypeError, ValueError):
                pass
    return None


def _net_pair(lot_id, item, case):
    """Tarmoq havolasi: /tarmoq?pair=<a>,<b>&from=<lot_id> — grafdagi tugun idlari (s:<STIR>; yakka tadbirkor uchun taxallus id)."""
    p = _pairs().get(lot_id, {})
    keys = []
    for s, stir_key in (("w", "winner_stir"), ("r", "reserve_stir")):
        k = p.get(s, ("", ""))[0] or ("S:" + str((case or {}).get(stir_key)) if (case or {}).get(stir_key) else "")
        keys.append(k)
    if not all(k.startswith("S:") and k[2:].isdigit() for k in keys) or keys[0] == keys[1]:
        return None
    try:
        from app.api import network
        N = network._net_or_none()
    except Exception:
        N = None
    if N is None:
        return None
    ids = []
    for k in keys:
        pos = N.pos.get("s:" + k[2:])
        if pos is None:
            return None
        ids.append(str(N.nodes.at[pos, "mid"]))      # niqobli id: yuridik shaxs -> s:<STIR>, YTT -> s:YTT-xxxxxx
    return dict(a=ids[0], b=ids[1], url=f"/tarmoq?pair={ids[0]},{ids[1]}&from={lot_id}")


def reason_of(groups) -> str | None:
    """Ro'yxat qatori uchun BITTA asosiy sabab: ball bergan eng kuchli guruh (A > B > C > D)."""
    for g in groups:
        if g["points"] > 0 and g["matched"]:
            return f"{g['label']}: {', '.join(g['matched'])}"
    return None


def lot_brief(lot_id) -> tuple[int, str | None, str | None]:
    """(jami ball, daraja nomi, asosiy sabab) — navbat qatorlari uchun."""
    try:
        p = lot_points(lot_id, full=False)
    except Exception:
        return 0, None, None
    return p["total"], (p["band"] or {}).get("label"), reason_of(p["groups"])


def lot_total(lot_id) -> tuple[int, str | None]:
    """Ro'yxatlar uchun qisqa: (jami ball, daraja nomi yoki None)."""
    try:
        p = lot_points(lot_id, full=False)     # ro'yxatlar: Tarmoq havolasi kerak emas (tez)
    except Exception:
        return 0, None
    return p["total"], (p["band"] or {}).get("label")


# ---------------------------------------------------------------- so'z: "zahira" -> "2-o'rindagi firma"
import re as _re  # noqa: E402

_AP = "['‘’ʻʼ`]"
_SUFFIX = {"": "", "i": "", "ni": "ni", "ning": "ning", "ga": "ga", "da": "da", "lar": "lar", "lari": "lari"}
_RX_WIN = _re.compile(r"\b[Zz]a[hx]ira\s+g" + _AP + r"olib(i|ni|ning|ga|da|lar|lari)?\b")
_RX_DASH = _re.compile(r"g" + _AP + r"olib\s*[-–]\s*[Zz]a[hx]ira")
_RX_BARE = _re.compile(r"\b[Zz]a[hx]ira(dagi|ni|ning|ga|da|lar|lari)?\b")
NEW_WORD = "2-o'rindagi firma"


def fix_text(t: str) -> str:
    if not t or ("ahira" not in t and "axira" not in t):
        return t
    t = _RX_DASH.sub("g'olib – " + NEW_WORD, t)
    t = _RX_WIN.sub(lambda m: NEW_WORD + _SUFFIX.get(m.group(1) or "", ""), t)
    return _RX_BARE.sub(lambda m: "2-o'rindagi" if m.group(1) == "dagi" else NEW_WORD + _SUFFIX.get(m.group(1) or "", ""), t)


def fix_wording(o):
    """Ko'rinadigan matnlardagi "zahira" so'zini almashtiradi (kalitlar, kodlar o'zgarmaydi)."""
    if isinstance(o, dict):
        return {k: fix_wording(v) for k, v in o.items()}
    if isinstance(o, list):
        return [fix_wording(v) for v in o]
    if isinstance(o, str):
        return fix_text(o)
    return o
