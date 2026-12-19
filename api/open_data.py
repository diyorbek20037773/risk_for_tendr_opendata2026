"""/api/open/* — Ochiq ma'lumotlar: fuqaro, jurnalist va dasturchilar uchun yuklab olinadigan to'plamlar.

Tamoyil: ochiq ma'lumotni olamiz (etender.uzex.uz, xarid.icppa.uz, orginfo.uz) va tozalangan, tushuntirilgan holda
yana ochiq ma'lumot sifatida qaytaramiz. Hamma to'plam rol so'ramaydi va faqat ochiq faktlardan iborat:
- barcha lotlar: ichki xavf balli va faqat-inspektor signallari YO'Q, yakka tadbirkorlar taxallusda;
- xavfli lotlar: saytdagi ochiq ball, firmalar "Firma A / Firma B" (niqoblangan), shaxs ismi yo'q;
- AI tushuntirishlar: data/explanations.json (pipeline/explain_gpt.py, offline yaratilgan).
Litsenziya: CC BY 4.0 (manba ko'rsatilishi shart: etender.uzex.uz, xarid.icppa.uz, orginfo.uz, NeoTech "Risk").
"""
from __future__ import annotations

import csv
import io
import json
import re
import threading
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, HTTPException, Response

router = APIRouter(prefix="/api/open", tags=["open-data"])

DATA = Path(__file__).resolve().parents[1] / "data"
EXPL_FILE = DATA / "explanations.json"
LICENSE = dict(name="CC BY 4.0", url="https://creativecommons.org/licenses/by/4.0/deed.uz")
ATTRIBUTION = ("Manba: etender.uzex.uz (UZEX), xarid.icppa.uz, orginfo.uz; qayta ishlash: NeoTech jamoasi, "
               "\"Risk\" loyihasi (Open Data Challenge 2026)")
DISCLAIMER = "Bu ayblov emas — tekshirishga arziydigan signal. Yakuniy qarorni inson qabul qiladi."
_lock = threading.Lock()
_cache: dict = {}


def _store():
    from app.api.main import store
    return store


def _cached(key, fn):
    with _lock:
        if key not in _cache:
            _cache[key] = fn()
        return _cache[key]


def _split(s) -> list[str]:
    return [c for c in re.split(r"[;,|\s]+", str(s or "")) if c]


def _csv(rows: list[dict], cols: list[str]) -> bytes:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore", lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow({k: ("; ".join(v) if isinstance(v, list) else v) for k, v in r.items()})
    return ("﻿" + buf.getvalue()).encode("utf-8")      # BOM: Excel kirillcha/lotinchani to'g'ri ochadi


def _send(rows, cols, fmt, name):
    if fmt == "csv":
        return Response(_csv(rows, cols), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{name}.csv"'})
    if fmt == "json":
        body = json.dumps(dict(license=LICENSE, attribution=ATTRIBUTION, disclaimer=DISCLAIMER, count=len(rows), rows=rows),
                          ensure_ascii=False, default=str)
        return Response(body, media_type="application/json; charset=utf-8",
                        headers={"Content-Disposition": f'inline; filename="{name}.json"'})
    raise HTTPException(404, "Format: csv yoki json")


# ---------------------------------------------------------------- AI tushuntirishlar
def explanations() -> dict:
    if not EXPL_FILE.exists():
        return {"meta": None, "items": {}}
    mt = EXPL_FILE.stat().st_mtime
    with _lock:
        hit = _cache.get("expl")
        if hit and hit[0] == mt:
            return hit[1]
        doc = json.loads(EXPL_FILE.read_text(encoding="utf-8"))
        _cache["expl"] = (mt, doc)
        return doc


@router.get("/explanations")
def all_explanations():
    d = explanations()
    return dict(meta=d.get("meta"), count=len(d.get("items", {})), items=d.get("items", {}), disclaimer=DISCLAIMER)


@router.get("/explanations/{lot_id}")
def one_explanation(lot_id: str):
    d = explanations()
    it = d.get("items", {}).get(lot_id)
    if not it:
        raise HTTPException(404, "Bu lot uchun tushuntirish yo'q")
    return dict(lot_id=lot_id, meta=d.get("meta"), **it, disclaimer=DISCLAIMER)


# ---------------------------------------------------------------- xavfli lotlar (121)
RISK_COLS = ["lot_id", "trade_id", "title", "customer", "region", "region_name", "amount_som", "protocol_date",
             "n_participants", "points_total", "points_band", "signals", "new_pair", "weekend", "winner_reg_year",
             "reserve_reg_year", "registry_as_of", "etender_url", "lot_page"]


def risk_rows() -> list[dict]:
    from app.api import risks
    doc = risks.risks(role="inspector", masked=1)        # niqoblangan: Firma A / Firma B, shaxs ismi yo'q
    labels = doc.get("field_labels") or {}
    if not labels:
        from app.pipeline import risk_cases
        labels = json.loads(risk_cases.OUT_FILE.read_text(encoding="utf-8")).get("field_labels", {})
    rows = []
    for l in doc["lots"]:
        sig = [labels.get(m, m) for m in (l.get("matches") or [])]
        if l.get("new_pair") and "yangi juftlik" not in sig:
            sig.append("yangi juftlik")
        rows.append(dict(
            lot_id=l["lot_id"], trade_id=l.get("trade_id"), title=l.get("title"), customer=l.get("customer"),
            region=l.get("region"), region_name=l.get("region_name"), amount_som=l.get("amount_som"),
            protocol_date=(l.get("protocol_date") or "")[:10] or None, n_participants=l.get("n_participants"),
            points_total=l.get("points_total"), points_band=l.get("points_band"), signals=sig,
            new_pair=bool(l.get("new_pair")), weekend=bool(l.get("weekend")),
            winner_reg_year=l.get("winner_reg_year"), reserve_reg_year=l.get("reserve_reg_year"),
            registry_as_of=l.get("orginfo_as_of"), etender_url=l.get("etender_url"), lot_page=l.get("lot_page"),
        ))
    return rows


@router.get("/risk-lots.{fmt}")
def risk_lots(fmt: str):
    return _send(risk_rows(), RISK_COLS, fmt, "risk_xavfli_lotlar")


@router.get("/citizen")
def citizen():
    """Fuqarolar sahifasi uchun: xavfli lotlar + AI tushuntirishi + viloyat kesimi (bitta so'rov)."""
    rows = risk_rows()
    ex = explanations()
    items = ex.get("items", {})
    for r in rows:
        r["explanation"] = items.get(r["lot_id"])
    st = _store()
    return dict(data_as_of=str(st.meta.get("data_as_of", ""))[:10], total_lots=int(st.meta.get("lots", 0)),
                explanations_meta=ex.get("meta"), lots=rows, license=LICENSE, attribution=ATTRIBUTION,
                disclaimer=DISCLAIMER)


# ---------------------------------------------------------------- barcha lotlar (86 851)
LOT_COLS = ["lot_id", "trade_id", "title", "customer", "customer_stir", "winner", "region", "region_name", "sector",
            "start_amount", "contract_amount", "amount_som", "price_drop", "n_participants", "status",
            "protocol_date", "local_producer", "has_protocol", "open_signals", "lot_url"]


# Ochiq to'plam uchun qat'iyroq: belgi nomning istalgan joyida bo'lsa ham (masalan "ALIYEV ANVAR YTT", "... XK")
# egasi bitta jismoniy shaxs deb hisoblanadi va taxallus beriladi.
_IND_ANY = re.compile(r"(?<![\w])(YTT|YATT|ЯТТ|XK|ХК|ЧП|ИП|YAKKA TARTIBDAGI|ЯККА ТАРТИБДАГИ)(?![\w])", re.IGNORECASE)


def _safe_firm(name, key=None):
    from app.pipeline.common import PREMASKED, norm_name, pseudonym
    s = str(name or "").strip()
    if not s or PREMASKED.match(s) or s.upper().startswith("YTT-"):
        return s or None
    if _IND_ANY.search(s):
        return pseudonym(key if key else norm_name(s))
    return s


def lot_rows() -> list[dict]:
    st = _store()
    cat = st.signals_cat
    open_codes = {c for c, s in cat.items() if s.get("roles") in ("both", "commission")}
    L = st.L
    rows = []
    for r in L.itertuples(index=False):
        sig = [c for c in _split(r.codes) if c in open_codes]
        rows.append(dict(
            lot_id=r.lot_id, trade_id=int(r.trade_id), title=r.title, customer=r.customer_masked or r.customer_name,
            customer_stir=r.customer_stir, winner=_safe_firm(r.winner_masked, r.winner_key or None), region=r.region, region_name=r.region_name,
            sector=r.sector, start_amount=_num(r.start_amount), contract_amount=_num(r.contract_amount),
            amount_som=_num(r.amount_som), price_drop=_num(r.price_drop, 4), n_participants=int(r.n_participants),
            status=r.status_uz, protocol_date=str(r.protocol_date)[:10] if pd.notna(r.protocol_date) else None,
            local_producer=bool(r.local_producer), has_protocol=bool(r.has_protocol), open_signals=sig,
            lot_url=r.lot_url,
        ))
    return rows


def _num(v, nd=2):
    return None if v is None or pd.isna(v) else round(float(v), nd)


@router.get("/lots.{fmt}")
def all_lots(fmt: str):
    if fmt == "csv":
        body = _cached("lots_csv", lambda: _csv(lot_rows(), LOT_COLS))
        return Response(body, media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="risk_barcha_lotlar.csv"'})
    if fmt == "json":
        def build():
            rows = lot_rows()
            return json.dumps(dict(license=LICENSE, attribution=ATTRIBUTION, count=len(rows), rows=rows),
                              ensure_ascii=False, default=str).encode("utf-8")
        body = _cached("lots_json", build)
        return Response(body, media_type="application/json; charset=utf-8",
                        headers={"Content-Disposition": 'attachment; filename="risk_barcha_lotlar.json"'})
    raise HTTPException(404, "Format: csv yoki json")


# ---------------------------------------------------------------- viloyatlar
REGION_COLS = ["region", "region_name", "lots", "amount_som", "low_competition_share", "risk_lots", "risk_amount_som"]


def region_rows() -> list[dict]:
    st = _store()
    L = st.L
    agg = L.groupby("region").agg(lots=("lot_id", "size"), amount_som=("amount_som", "sum"))
    risk = pd.DataFrame(risk_rows())
    ragg = risk.groupby("region").agg(risk_lots=("lot_id", "size"), risk_amount_som=("amount_som", "sum")) if len(risk) else None
    rows = []
    for r in st.regions.itertuples():
        a = agg.loc[r.code] if r.code in agg.index else None
        g = ragg.loc[r.code] if ragg is not None and r.code in ragg.index else None
        rows.append(dict(region=r.code, region_name=r.name, lots=int(a.lots) if a is not None else 0,
                         amount_som=_num(a.amount_som, 0) if a is not None else 0,
                         low_competition_share=_num(r.low_comp_share, 4),
                         risk_lots=int(g.risk_lots) if g is not None else 0,
                         risk_amount_som=_num(g.risk_amount_som, 0) if g is not None else 0))
    return rows


@router.get("/regions.{fmt}")
def regions(fmt: str):
    return _send(region_rows(), REGION_COLS, fmt, "risk_viloyatlar")


# ---------------------------------------------------------------- signallar lug'ati
SIGNAL_COLS = ["code", "label", "family", "audience", "needs", "definition"]


def signal_rows() -> list[dict]:
    from app.api.risks import CHECK_BY_FIELD
    st = _store()
    rows = [dict(code=c, label=s.get("label"), family=s.get("family"),
                 audience="ochiq" if s.get("roles") in ("both", "commission") else "inspektor",
                 needs=s.get("needs"), definition=s.get("definition")) for c, s in st.signals_cat.items()]
    from app.pipeline import risk_cases
    labels = json.loads(risk_cases.OUT_FILE.read_text(encoding="utf-8")).get("field_labels", {}) \
        if risk_cases.OUT_FILE.exists() else {}
    for c, lab in labels.items():
        rows.append(dict(code=c, label=lab, family="reestr", audience="ochiq (niqoblangan)", needs="orginfo.uz",
                         definition=CHECK_BY_FIELD.get(c) or "Reestr maydoni bo'yicha moslik (g'olib va 2-o'rin)."))
    return rows


@router.get("/signals.{fmt}")
def signals(fmt: str):
    return _send(signal_rows(), SIGNAL_COLS, fmt, "risk_signallar_lugati")


# ---------------------------------------------------------------- katalog
@router.get("/catalog")
def catalog():
    st = _store()
    as_of = str(st.meta.get("data_as_of", ""))[:10]
    ex = explanations()
    n_risk = len(risk_rows())

    def ds(id_, title, desc, rows, formats, fields, privacy):
        return dict(id=id_, title=title, description=desc, rows=rows, updated=as_of, license=LICENSE,
                    downloads={f: f"/api/open/{id_}.{f}" for f in formats}, fields=fields, privacy=privacy)

    datasets = [
        ds("lots", "Barcha davlat xaridi lotlari",
           "etender.uzex.uz bitimlari va bayonnomalaridan tozalangan, viloyat va soha bo'yicha normallashtirilgan lotlar; "
           "har bir lotda ochiq faktlarga asoslangan signallar.", int(st.meta.get("lots", len(st.L))), ["csv", "json"],
           LOT_COLS, "Yakka tadbirkorlar taxallusda (YTT-xxxxxx). Ichki xavf balli va faqat-inspektor signallari kiritilmagan."),
        ds("risk-lots", "Tekshirishga arziydigan lotlar",
           "Bayonnoma + orginfo.uz ochiq reestri solishtiruvi va 'yangi juftlik' usuli bilan topilgan lotlar, ochiq ball bilan.",
           n_risk, ["csv", "json"], RISK_COLS, "Firmalar 'Firma A / Firma B' ko'rinishida; shaxs ismi, telefon, manzil yo'q."),
        ds("regions", "Viloyatlar kesimi", "Har bir viloyat bo'yicha lotlar soni, summasi, past raqobat ulushi va xavfli lotlar.",
           len(st.regions), ["csv", "json"], REGION_COLS, "Faqat yig'ma ko'rsatkichlar."),
        ds("signals", "Signallar lug'ati", "Har bir signal nimani bildiradi, qaysi ma'lumotga tayanadi va kimga ko'rinadi.",
           len(st.signals_cat), ["csv", "json"], SIGNAL_COLS, "Metodologiya, shaxsiy ma'lumot yo'q."),
    ]
    return dict(
        title="Risk — davlat xaridlari bo'yicha ochiq ma'lumotlar",
        data_as_of=as_of, license=LICENSE, attribution=ATTRIBUTION, disclaimer=DISCLAIMER,
        datasets=datasets,
        explanations=dict(count=len(ex.get("items", {})), meta=ex.get("meta"), url="/api/open/explanations"),
        sources=[
            dict(name="etender.uzex.uz (UZEX)", what="Bitimlar, lotlar va bayonnomalar", url="https://etender.uzex.uz",
                 rows=int(st.meta.get("lots", 0))),
            dict(name="xarid.icppa.uz", what="Lot toifasi va buyurtmachi ma'lumotlari", url="https://xarid.icppa.uz"),
            dict(name="orginfo.uz", what="Yuridik shaxslar ochiq reestri: ta'sischi, rahbar, manzil (faqat moslik)",
                 url="https://orginfo.uz"),
            dict(name="geoBoundaries / OpenStreetMap", what="Viloyat chegaralari (ODbL)", url="https://www.geoboundaries.org"),
        ],
        api=[
            dict(path="/api/open/catalog", what="Shu katalog"),
            dict(path="/api/open/citizen", what="Fuqarolar sahifasi: xavfli lotlar + AI tushuntirish"),
            dict(path="/api/open/explanations/{lot_id}", what="Bitta lot uchun oddiy tildagi tushuntirish (uz/ru)"),
            dict(path="/api/risks?masked=1", what="Xavfli lotlar, to'liq dalillar bilan (niqoblangan)"),
            dict(path="/api/overview", what="Bosh sahifa ko'rsatkichlari"),
            dict(path="/api/lots/{lot_id}", what="Bitta lot: signallar va ochiq faktlar"),
            dict(path="/api/methodology", what="Hisoblash usuli"),
        ],
    )
