"""/api/agent/* — NeoTech "jurnalist usuli" agentining faoliyati (Risk AI agent: NeoTech). Faqat inspektor.

Manba: NeoTech tomonida e'lon qilinadigan ikki ochiq JSON (qayta o'ynatish rejimi, saytlarga jonli yuklama yo'q):
- agent_feed.json  = {meta, events[]}: agentning har bir qadami (watch|read|lookup|compare|score|queue);
- agent_cases.json = {meta, cases[]}: har bir tekshirilgan lot bo'yicha xulosa (lot_id = biz bilan bog'lash kaliti).

Ishlash tartibi:
- Ishga tushishda va har 5 daqiqada fon oqimida yuklanadi (bitta so'rov <= 8 s). Muvaffaqiyatli javob tozalanib
  xotirada va app/data/agent/*.json da saqlanadi; tarmoq bo'lmasa shu (repoga qo'shilgan) nusxalar ishlatiladi.
- Maxfiylik: shaxs ismi yoki JShShIR (PINFL) ga o'xshagan har qanday maydon olib tashlanadi; yakka tadbirkorlar faqat
  "YTT-xxxxxx" taxallusi bilan; jismoniy shaxs STIR i (4-6 bilan boshlanadigan 9 xonali) va unga havola chiqmaydi.
- Ball BIZNING qoida bilan qayta hisoblanadi (pipeline/common.aggregate_raw, SIGNALS og'irliklari):
  registry_* -> registry_link (30, boglanish); qolganlari mos kelsa bizning kodga. NeoTech balli `agent_score`.
- Navbatga qo'shish: merge_queue() — main.queue() dan chaqiriladi (faqat inspektor).
"""
from __future__ import annotations

import copy
import json
import logging
import math
import os
import re
import threading
import time
import urllib.request
from datetime import datetime
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, HTTPException

from app.pipeline.common import GROUP_REST_SHARE, SIGNALS, aggregate_raw, is_individual, mask_name

router = APIRouter(prefix="/api/agent", tags=["agent"])
log = logging.getLogger("uvicorn.error")

BASE = "https://raw.githubusercontent.com/diyorbek20037773/risk_for_consumer_projection/agent-feed/"
URLS = {
    "feed": os.environ.get("RISK_AGENT_FEED_URL") or BASE + "agent_feed.json",
    "cases": os.environ.get("RISK_AGENT_CASES_URL") or BASE + "agent_cases.json",
}
DIR = Path(__file__).resolve().parents[1] / "data" / "agent"
FILES = {"feed": DIR / "agent_feed.json", "cases": DIR / "agent_cases.json"}
REFRESH_S = 300
TIMEOUT_S = 8
SCORE_SCALE = 20.0
CREDIT = "Risk AI agent: NeoTech"

# NeoTech kodi -> bizning signal kodi (mos kelmaganlari ballga kirmaydi, faqat matn sifatida ko'rsatiladi)
REGISTRY_CODES = {"registry_same_address_house", "registry_same_founder", "registry_same_director",
                  "registry_cross_role", "registry_founder_chain", "registry_same_phone", "registry_same_email"}
CODE_MAP = {
    "fast_submissions": "near_simultaneous",
    "low_comp_no_drop": "low_comp_no_drop",
    "cover_pair": "always_loser_pair",
    "perennial_runner_up": "perennial_runner_up",
    "commission_concentration": "nt_commission_concentration",
    "price_clustering": "price_clustering",
    "vat_anomaly": "vat_anomaly",
    "rotation": "rotation",
    "refusal_chain": "refusal_chain",
    "lot_splitting": "lot_splitting",
    "new_firm_winner": "nt_new_firm_winner",
    "within_package_cover": "within_package_cover",
    "info_leak": "info_leak",
}
for _c in REGISTRY_CODES:
    CODE_MAP[_c] = "registry_link"
REGISTRY_LABEL = {
    "registry_same_address_house": "bir manzil (uy)", "registry_same_founder": "umumiy ta'sischi",
    "registry_same_director": "bir rahbar", "registry_cross_role": "biri rahbar, boshqasida ta'sischi",
    "registry_founder_chain": "uchinchi firma orqali zanjir", "registry_same_phone": "bir telefon",
    "registry_same_email": "bir email",
}
REGISTRY_NOTE = {
    "evaluated": None,
    "registry_not_fetched": "reestr hali tekshirilmagan",
    "no_reserve": "zahira g'olib yo'q yoki yakka tadbirkor — reestr solishtirilmagan",
}
STEPS = ("watch", "read", "lookup", "compare", "score", "queue")
STATUSES = ("ok", "skipped", "error")

# ---------------------------------------------------------------- maxfiylik
_AP = r"['‘’ʻʼ`]?"
PERSON_RX = re.compile(
    r"[A-ZА-ЯЎҚҒҲЁ][\w'‘’ʻʼ`-]+\s+(?:o" + _AP + r"g" + _AP + r"li|qizi|ўғли|угли|ўгли|қизи|кизи)\b"
    r"|\b[\w]+(?:ovich|evich|ovna|evna|ович|евич|овна|евна)\b", re.IGNORECASE)
PINFL_RX = re.compile(r"(?<!\d)[3-6]\d{13}(?!\d)")
PERSON_TIN_RX = re.compile(r"(?<!\d)[4-6]\d{8}(?!\d)")     # jismoniy shaxs / YTT STIR i
ID_KEYS = {"lot_id", "lot", "batch_lot_ids", "trade_id", "ts", "run_id", "processed_at", "protocol_date",
           "generated_at", "mode", "step", "status", "code", "family", "registry_status"}
NAME_KEYS = {"customer"}
TEXT_KEYS = {"message_uz", "title", "text_uz", "check_uz"}


def _looks_personal(s: str) -> bool:
    return bool(PERSON_RX.search(s) or PINFL_RX.search(s))


class _Scrub:
    def __init__(self):
        self.dropped = 0
        self.aliased = 0

    def name(self, v):
        if not isinstance(v, str):
            return v
        if is_individual(v) or PERSON_RX.search(v):
            self.aliased += 1
            return mask_name(v) if is_individual(v) else mask_name("YTT " + v)
        if PINFL_RX.search(v):
            self.dropped += 1
            return None
        return v

    def walk(self, o, key=None):
        """Rekursiv: shaxsga o'xshagan satr maydonlari olib tashlanadi (dict kaliti / ro'yxat elementi)."""
        if isinstance(o, dict):
            out = {}
            for k, v in o.items():
                if k in ID_KEYS:
                    out[k] = v
                elif k in NAME_KEYS:
                    out[k] = self.name(v)
                elif k in ("winner_stir", "reserve_stir"):
                    if isinstance(v, str) and PERSON_TIN_RX.fullmatch(v.strip()):
                        self.dropped += 1
                        out[k] = None
                    else:
                        out[k] = v
                elif k == "source_urls" and isinstance(v, list):
                    keep = [u for u in v if isinstance(u, str) and u.startswith("https://")
                            and not PERSON_TIN_RX.search(u) and not PINFL_RX.search(u)]
                    self.dropped += len(v) - len(keep)
                    out[k] = keep
                else:
                    w = self.walk(v, k)
                    if w is _DROP:
                        self.dropped += 1
                        if k in TEXT_KEYS:       # shakl saqlansin, matn chiqmasin
                            out[k] = None
                    else:
                        out[k] = w
            return out
        if isinstance(o, list):
            res = []
            for v in o:
                w = self.walk(v, key)
                if w is _DROP:
                    self.dropped += 1
                else:
                    res.append(w)
            return res
        if isinstance(o, str) and _looks_personal(o):
            return _DROP
        return o


_DROP = object()


def sanitize(doc: dict, kind: str) -> dict:
    s = _Scrub()
    out = s.walk(doc)
    meta = dict(out.get("meta") or {})
    meta["privacy"] = dict(dropped_fields=s.dropped, aliased_names=s.aliased,
                           rule="shaxs ismi / JShShIR ko'rinishidagi maydonlar olib tashlanadi; YTT faqat taxallus")
    out["meta"] = meta
    key = "events" if kind == "feed" else "cases"
    out[key] = [x for x in (out.get(key) or []) if isinstance(x, dict)]
    return out


def _valid(doc, kind) -> bool:
    key = "events" if kind == "feed" else "cases"
    return isinstance(doc, dict) and isinstance(doc.get("meta"), dict) and isinstance(doc.get(key), list)


# ---------------------------------------------------------------- yuklash va kesh
_lock = threading.Lock()
_S = {"feed": None, "cases": None, "version": 0, "source": "none", "fetched_at": None, "error": None,
      "started": False, "derived": None}


def version() -> int:
    """Navbat keshi kaliti uchun: agent ma'lumoti yangilansa o'zgaradi."""
    _ensure_loaded()
    return _S["version"]


def _read_file(kind):
    p = FILES[kind]
    try:
        doc = json.loads(p.read_text(encoding="utf-8"))
        return doc if _valid(doc, kind) else None
    except Exception:
        return None


def _write_file(kind, doc):
    try:
        DIR.mkdir(parents=True, exist_ok=True)
        body = json.dumps(doc, ensure_ascii=False, indent=1)
        p = FILES[kind]
        if p.exists() and p.read_text(encoding="utf-8") == body:
            return
        tmp = p.with_suffix(".tmp")
        tmp.write_text(body, encoding="utf-8")
        tmp.replace(p)
    except Exception as e:  # faqat o'qiladigan disk (Docker) — xotiradagi kesh yetarli
        log.warning("agent: keshni yozib bo'lmadi: %r", e)


def _fetch(kind):
    req = urllib.request.Request(URLS[kind], headers={"User-Agent": "risk-app/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
        doc = json.loads(r.read().decode("utf-8"))
    if not _valid(doc, kind):
        raise ValueError(f"{kind}: kutilgan shakl emas")
    return doc


def _set(kind, doc, source):
    with _lock:
        if _S[kind] != doc:
            _S[kind] = doc
            _S["version"] += 1
            _S["derived"] = None
        _S["source"] = source


def _ensure_loaded():
    if _S["feed"] is None or _S["cases"] is None:
        for kind in ("feed", "cases"):
            if _S[kind] is None:
                doc = _read_file(kind)
                if doc is not None:
                    _set(kind, sanitize(doc, kind), "bundled")


def refresh_once() -> bool:
    """Ikkala faylni yuklaydi; xato bo'lsa oldingi kesh / repo nusxasi qoladi. True = jonli manba."""
    _ensure_loaded()
    try:
        docs = {kind: sanitize(_fetch(kind), kind) for kind in ("feed", "cases")}
    except Exception as e:
        _S["error"] = f"{type(e).__name__}: {e}"[:200]
        if _S["source"] == "live":
            _S["source"] = "cache"
        log.warning("agent: jonli manba olinmadi, keshdagi nusxa ishlatiladi (%s)", _S["error"])
        return False
    for kind, doc in docs.items():
        _write_file(kind, doc)
        _set(kind, doc, "live")
    _S["fetched_at"] = datetime.now().isoformat(timespec="seconds")
    _S["error"] = None
    return True


def _loop():
    while True:
        try:
            refresh_once()
        except Exception as e:  # oqim hech qachon to'xtamasin
            log.warning("agent: yangilashda xato: %r", e)
        time.sleep(REFRESH_S)


def start():
    if _S["started"]:
        return
    _S["started"] = True
    _ensure_loaded()
    if os.environ.get("RISK_AGENT_OFFLINE") == "1":
        log.warning("agent: RISK_AGENT_OFFLINE=1 — faqat repodagi nusxa")
        return
    threading.Thread(target=_loop, name="agent-feed", daemon=True).start()


@router.on_event("startup")
def _startup():
    start()


# ---------------------------------------------------------------- ball (bizning qoida)
WMAP = {c: s["weight"] for c, s in SIGNALS.items()}


def our_score(codes):
    """pipeline.score_lots bilan bir xil: guruhda eng katta og'irlik + qolganlarining 25% i; 100*(1-e^(-S/20))."""
    codes = sorted({c for c in codes if c in SIGNALS})
    if not codes:
        return 0, 0.0
    raw = float(aggregate_raw(pd.DataFrame(dict(lot_id="x", code=codes)), WMAP).get("x", 0.0))
    return int(round(100 * (1 - math.exp(-raw / SCORE_SCALE)))), round(raw, 2)


def _mapped_codes(case, registry_ok=True):
    out = []
    for s in case.get("signals") or []:
        c = CODE_MAP.get(s.get("code"))
        if c == "registry_link" and not registry_ok:
            continue
        if c and c not in out:
            out.append(c)
    return out


def _registry_ok(case):
    return case.get("registry_status") == "evaluated"


def _registry_source(case):
    return f"manba: agent (orginfo.uz, {case.get('processed_at') or '?'})"


def _registry_hits(case):
    hits = [REGISTRY_LABEL.get(s.get("code"), s.get("code")) for s in case.get("signals") or []
            if s.get("code") in REGISTRY_CODES]
    return hits


def _store():
    from app.api.main import store  # kech import: main shu routerni ulaydi
    return store


def _derived():
    """Keshlangan hisob: har bir holat uchun bizning ball, mos kodlar, bizda borligi."""
    _ensure_loaded()
    d = _S["derived"]
    if d is not None and d["v"] == _S["version"]:
        return d
    st = _store()
    cases = []
    for c in (_S["cases"] or {}).get("cases", []):
        lot = str(c.get("lot_id") or "")
        reg_ok = _registry_ok(c)
        codes = _mapped_codes(c, reg_ok)
        sc, raw = our_score(codes)
        in_ours = lot in st.L.index
        sigs = []
        for s in c.get("signals") or []:
            oc = CODE_MAP.get(s.get("code"))
            if oc == "registry_link" and not reg_ok:
                oc = None
            sigs.append(dict(s, our_code=oc, our_label=SIGNALS[oc]["label"] if oc else None,
                             our_weight=SIGNALS[oc]["weight"] if oc else None))
        item = dict(c, signals=sigs, agent_score=c.get("agent_score", c.get("score")),
                    agent_score_raw=c.get("score_raw"), score=sc, score_raw=raw, our_codes=codes,
                    unmapped_codes=[s.get("code") for s in sigs if not s["our_code"]],
                    registry_note_uz=REGISTRY_NOTE.get(c.get("registry_status"), None),
                    registry_link=reg_ok and "registry_link" in codes,
                    registry_text_uz=_registry_source(c) if reg_ok and "registry_link" in codes else None,
                    registry_hits_uz=_registry_hits(c) if reg_ok else [],
                    in_our_data=in_ours, our_lot_score=int(st.L.at[lot, "score"]) if in_ours else None,
                    lot_url=f"/lot/{lot}" if in_ours else None)
        # navbat / lot sahifasidagi ball (bitta qoida: combined); bizda yo'q lot uchun agent kodlari bo'yicha
        item["lot_score"] = max(combined(item, st)[2], item["our_lot_score"] or 0) if in_ours else sc
        cases.append(item)
    d = dict(v=_S["version"], cases=cases, by_lot={x["lot_id"]: x for x in cases})
    _S["derived"] = d
    return d


def _summary(feed, cases):
    done = next((e for e in (feed.get("events") or []) if e.get("step") == "queue" and e.get("lot") is None
                 and isinstance(e.get("details"), dict) and "n_lots" in e["details"]), None)
    if done:
        dt = done["details"]
        return dict(lots_checked=int(dt.get("n_lots") or 0), links_found=int(dt.get("n_links") or 0),
                    recommended=int(dt.get("n_recommended") or 0))
    return dict(lots_checked=len(cases), links_found=sum(1 for c in cases if c["registry_link"]),
                recommended=sum(1 for c in cases if c.get("status") == "agent_recommended"))


def _mode(doc):
    return (doc.get("meta") or {}).get("mode") or "replay"


# ---------------------------------------------------------------- endpointlar
@router.get("/feed")
def agent_feed(role: str = "inspector"):
    if role == "commission":
        raise HTTPException(403, "Agent jurnali faqat inspektor uchun.")
    _ensure_loaded()
    feed = _S["feed"] or {"meta": {}, "events": []}
    d = _derived()
    # seq = agent yozgan tartib (bir soniyada bir nechta qadam bo'ladi); javob eng yangisi birinchi
    ev = [dict(e, seq=i, step=e.get("step") if e.get("step") in STEPS else "watch",
               status=e.get("status") if e.get("status") in STATUSES else "error")
          for i, e in enumerate(feed.get("events") or [])]
    ev.sort(key=lambda e: (str(e.get("ts") or ""), e["seq"]), reverse=True)
    lots = {e["lot"] for e in ev if e.get("lot")}
    st = _store()
    return dict(meta=dict(feed.get("meta") or {}, credit=CREDIT), mode=_mode(feed), source=_S["source"],
                fetched_at=_S["fetched_at"], error=_S["error"], refresh_s=REFRESH_S,
                summary=dict(_summary(feed, d["cases"]),
                             queued=sum(1 for c in d["cases"] if c.get("status") == "agent_recommended")),
                known_lots=sorted(x for x in lots if x in st.L.index), events=ev)


@router.get("/cases")
def agent_cases(role: str = "inspector"):
    if role == "commission":
        raise HTTPException(403, "Agent holatlari faqat inspektor uchun.")
    _ensure_loaded()
    doc = _S["cases"] or {"meta": {}, "cases": []}
    d = _derived()
    return dict(meta=dict(doc.get("meta") or {}, credit=CREDIT), mode=_mode(doc), source=_S["source"],
                fetched_at=_S["fetched_at"],
                score_rule=f"bizning qoida: guruhda eng katta og'irlik + qolganlarining {int(GROUP_REST_SHARE * 100)}% i, "
                           f"ball = 100*(1-e^(-S/20)); NeoTech balli agent_score",
                cases=d["cases"])


# ---------------------------------------------------------------- navbatga qo'shish (main.queue dan)
def merge_queue(items, role, masked=1, region=None, sector=None, family=None, from_commission=None):
    """Inspektor navbatiga agent holatlarini qo'shadi. Komissiyaga hech narsa qo'shilmaydi.
    - Lot (yoki uning paketi) navbatda bo'lsa: shu qator boyitiladi (registry_link chipi faqat reestr tekshirilgan
      va bog'lanish topilgan bo'lsa), takror qator qo'shilmaydi.
    - Aks holda status=agent_recommended holatlar `source:"agent"` bilan qo'shiladi (bizda bo'lsa bizning
      ma'lumotdan, bo'lmasa agent ma'lumotidan)."""
    if role != "inspector":
        return items
    try:
        d = _derived()
    except Exception as e:
        log.warning("agent: navbatga qo'shib bo'lmadi: %r", e)
        return items
    if not d["cases"]:
        return items
    from app.api import main as M
    st = M.store
    items = copy.deepcopy(items)
    pos = {}
    for i, it in enumerate(items):
        for lid in it.get("batch_lot_ids") or [it["lot_id"]]:
            pos.setdefault(lid, i)
    added = []
    for c in d["cases"]:
        lot = c["lot_id"]
        if lot in pos:
            _enrich(items[pos[lot]], c, st)
            continue
        if c.get("status") != "agent_recommended" or from_commission:
            continue
        row = _agent_row(c, st, M, masked)
        if region and row.get("region") != region:
            continue
        if sector and row.get("sector") != sector:
            continue
        if family and not any(s["family"] == family for s in row["signals"]):
            continue
        added.append(row)
    added.sort(key=lambda r: -(r["score"] or 0))
    # ochiq qatorlardan keyin, qaror qilinganlardan oldin
    cut = next((i for i, it in enumerate(items) if it.get("status") not in (None, "open")), len(items))
    return items[:cut] + added + items[cut:]


def _chip(code, label=None, text=None, detail=None):
    s = SIGNALS[code]
    ch = dict(code=code, family=s["family"], label=label or s["label"])
    if text:
        ch["text"] = text
    if detail:
        ch["detail_uz"] = detail
    return ch


def _reg_chip(c):
    return _chip("registry_link", text=c["registry_text_uz"], detail="; ".join(c["registry_hits_uz"]) or None)


def _agent_meta(c):
    return dict(status=c.get("status"), agent_score=c.get("agent_score"), registry_status=c.get("registry_status"),
                registry_note_uz=c.get("registry_note_uz"), processed_at=c.get("processed_at"),
                mode=c.get("mode"), credit=CREDIT)


def extra_codes(c):
    """Agentdan bizning ballga qo'shiladigan kodlar — navbat va lot sahifasi uchun BITTA qoida:
    tekshiruvga tavsiya etilgan holat -> agentning barcha mos kodlari; kuzatuvdagi holat -> faqat tekshirilgan
    (registry_status=evaluated) reestr bog'lanishi."""
    if c.get("status") == "agent_recommended":
        return list(c["our_codes"])
    return ["registry_link"] if c["registry_link"] else []


def _ours(lot, st):
    return [x for x in str(st.L.at[lot, "codes"] or "").split(",") if x] if lot in st.L.index else []


def combined(c, st):
    """(kodlar, bizning kodlar, ball, raw): bizning kodlar + extra_codes, pipeline bilan bir xil aggregate."""
    ours = _ours(c["lot_id"], st)
    codes = list(dict.fromkeys(ours + extra_codes(c)))
    sc, raw = our_score(codes)
    return codes, ours, sc, raw


def _enrich(it, c, st):
    it["agent"] = _agent_meta(c)
    codes, ours, sc, raw = combined(c, st)
    added = [x for x in codes if x not in ours]
    if not added:
        return                       # registry_not_fetched / no_reserve / bog'lanish yo'q: signal qo'shilmaydi
    reg = [_reg_chip(c)] if "registry_link" in added else []
    rest = [s for s in it.get("signals") or [] if s.get("code") != "registry_link" and s.get("code") not in added]
    rest += [_chip(x) for x in added if x != "registry_link"]
    rest.sort(key=lambda ch: -WMAP.get(ch["code"], 0))
    it["signals"] = (reg + rest)[:3]
    if it.get("score") is None or sc > it["score"]:
        it["score"], it["score_raw"] = sc, raw


def _agent_row(c, st, M, masked):
    lot = c["lot_id"]
    reg_chip = [_reg_chip(c)] if c["registry_link"] else []
    if lot in st.L.index:
        rep = M.reported_lots(M.load_state())
        row = dict(M.queue_item(next(st.L.loc[[lot]].itertuples()), "inspector", masked, rep))
        codes, _, sc, raw = combined(c, st)
        other = [_chip(x) for x in codes if x != "registry_link"]
        other.sort(key=lambda ch: -WMAP.get(ch["code"], 0))
        row.update(score=max(sc, int(row.get("score") or 0)), score_raw=raw, signals=(reg_chip + other)[:3])
    else:
        m = M.is_masked("inspector", masked)
        other = [_chip(x) for x in c["our_codes"] if x != "registry_link"]
        other.sort(key=lambda ch: -WMAP.get(ch["code"], 0))
        row = dict(lot_id=lot, trade_id=int(c.get("trade_id") or 0), title=c.get("title") or "",
                   customer=(mask_name(c.get("customer")) if m else c.get("customer")) or "",
                   region=c.get("region"), region_name=c.get("region_name"), sector=c.get("sector"),
                   amount_som=float(c.get("amount_som") or 0), score=c["score"], score_raw=c["score_raw"],
                   ai_top_pct=None, ai_top_decile=False, signals=(reg_chip + other)[:3], hours_to_contract=None,
                   has_protocol=bool(c.get("has_protocol")), n_participants=int(c.get("n_participants") or 0),
                   protocol_date=c.get("protocol_date"), batch_size=int(c.get("batch_size") or 1),
                   batch_lot_ids=list(c.get("batch_lot_ids") or [lot]), from_commission=False, status="open")
    row["source"] = "agent"
    row["agent"] = _agent_meta(c)
    return row


# ---------------------------------------------------------------- lot sahifasi (main._lot_detail dan, faqat inspektor)
LINK_FIELDS = (("same_founder", "Umumiy ta'sischi", True), ("same_director", "Bir rahbar", True),
               ("cross_role", "Biri rahbar, boshqasida ta'sischi", True),
               ("founder_chain", "Uchinchi firma orqali zanjir", True),
               ("same_address_house", "Bir manzil (uy raqami)", True), ("same_phone", "Bir telefon raqami", True),
               ("same_email", "Bir email manzili", True),
               ("reg_within_30d", "Ikkalasi 30 kun ichida ro'yxatdan o'tgan", False),
               ("new_winner", "G'olib tenderdan 180 kundan kam vaqt oldin ochilgan", False))
CASE_KEYS = ("lot_id", "trade_id", "title", "customer", "region", "region_name", "sector", "amount_som",
             "n_participants", "protocol_date", "has_protocol", "batch_size", "batch_lot_ids", "winner_stir",
             "reserve_stir", "evidence_uz", "checks_uz", "vm653", "source_urls")


def case_for(lot_id):
    try:
        return _derived()["by_lot"].get(str(lot_id))
    except Exception as e:
        log.warning("agent: holat o'qilmadi: %r", e)
        return None


def lot_overlay(lot_id):
    """Bizdagi lot uchun: agent holati, ballga qo'shilgan kodlar va navbatdagi bilan bir xil qayta hisoblangan ball."""
    c = case_for(lot_id)
    if not c:
        return None
    codes, ours, sc, raw = combined(c, _store())
    return dict(case=c, added=[x for x in codes if x not in ours], score=sc, score_raw=raw)


def registry_evaluated_at(c):
    return c.get("processed_at") if _registry_ok(c) else None


def agent_registry(c, winner_name=None, reserve_name=None):
    """Agentning orginfo.uz solishtiruvi -> LotDetail.registry shakli (shaxs ismi yo'q, faqat moslik belgilari)."""
    links = c.get("links") if isinstance(c.get("links"), dict) else None
    if not _registry_ok(c) or not links:
        return None

    def firm(label, name, stir):
        return dict(label=label, name=name, stir=stir, reg_date=None, status=None, address=None, oked=None)

    return dict(
        source="Agent: orginfo.uz (ochiq sahifa)", checked_at=str(c.get("processed_at") or "")[:10] or None,
        management_data_as_of=None, by_agent=True,
        note="NeoTech agenti g'olib va zahira g'olibni orginfo.uz da solishtirgan. Shaxs ismlari ko'rsatilmaydi, "
             "faqat moslik belgilari.",
        winner=firm("G'olib", winner_name, c.get("winner_stir")),
        reserve=firm("Zahira g'olib", reserve_name, c.get("reserve_stir")),
        matches=[dict(field=f, match=bool(links.get(f)), detail_uz=f"{lbl}: {'ha' if links.get(f) else 'yo‘q'}",
                      link=is_link) for f, lbl, is_link in LINK_FIELDS if f in links])


def lot_block(c):
    """LotDetail.agent: agent xulosasi, dalillar va signallar (faqat inspektor)."""
    sigs = [dict(code=s.get("code"), family=s.get("family"), text_uz=s.get("text_uz"), check_uz=s.get("check_uz"),
                 vm653=s.get("vm653"), our_code=s.get("our_code"), our_label=s.get("our_label"),
                 our_weight=s.get("our_weight")) for s in c.get("signals") or []]
    return dict(_agent_meta(c), score=c["score"], score_raw=c["score_raw"], our_codes=c["our_codes"],
                counted_codes=extra_codes(c), signals=sigs, evidence_uz=list(c.get("evidence_uz") or []),
                checks_uz=list(c.get("checks_uz") or []), source_urls=list(c.get("source_urls") or []),
                registry_link=c["registry_link"], registry_hits_uz=c["registry_hits_uz"],
                registry_text_uz=c["registry_text_uz"], registry_evaluated_at=registry_evaluated_at(c),
                winner_stir=c.get("winner_stir"), reserve_stir=c.get("reserve_stir"), in_our_data=c["in_our_data"])


def agent_card_text(c, code):
    """Agent qo'shgan signal kartasi uchun (izoh, tekshiruv matni)."""
    s = next((s for s in c.get("signals") or [] if s.get("our_code") == code), {})
    if code == "registry_link":
        hits = "; ".join(c["registry_hits_uz"]) or "bog'lanish"
        when = str(c.get("processed_at") or "")[:10]
        return (f"Reestr (agent, orginfo.uz, {when}): g'olib va zahira g'olib bog'liq — {hits}. Affillangan firmalarning "
                f"bitta lotda qatnashishi taqiqlangan; rasmiy so'rov bilan tasdiqlang.", s.get("check_uz"))
    return (f"Agent: {s.get('text_uz') or SIGNALS[code]['label']}", s.get("check_uz"))


def agent_only_lot(lot_id, masked=1):
    """Bizning ma'lumotda yo'q, faqat agent topgan lot (inspektor). Yo'q bo'lsa None (-> 404)."""
    c = case_for(lot_id)
    if not c or c["in_our_data"]:
        return None
    from app.api import main as M
    m = M.is_masked("inspector", masked)
    out = {k: copy.deepcopy(c.get(k)) for k in CASE_KEYS}
    if m and out.get("customer"):
        out["customer"] = mask_name(out["customer"])
    portal = next((u for u in out.get("source_urls") or [] if "etender" in u or "xarid" in u), None)
    out.update(agent_only=True, score=c["score"], score_raw=c["score_raw"], lot_url=portal,
               processed_at=c.get("processed_at"), registry_evaluated_at=registry_evaluated_at(c),
               agent=lot_block(c), disclaimer=M.DISCLAIMER, credit=CREDIT)
    return out
