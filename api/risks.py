"""/api/risks — bitta isbotlangan usul (faqat inspektor):
bayonnoma (g'olib + zahira) -> orginfo.uz reestri -> solishtirish -> xavf kartochkasi.

Ma'lumot: app/data/risk_cases.json (pipeline/risk_cases.py). Fayl bo'lmasa ishga tushishda build() chaqiriladi.
Maxfiylik: xom manzil, telefon, email, shaxs ismi yo'q — faqat qaysi maydon mos keladi (va ko'pi bilan tuman nomi).
masked=1 (standart) -> firmalar "Firma A" (g'olib) / "Firma B" (zahira), buyurtmachi niqoblangan nomda.
"""
from __future__ import annotations

import copy
import json
import threading

from fastapi import APIRouter, HTTPException

from app.pipeline import risk_cases, vm653

router = APIRouter(prefix="/api/risks", tags=["risks"])
_lock = threading.Lock()
_S = {"doc": None, "mtime": None}

CREDIT = "Risk AI agent: NeoTech"
DISCLAIMER = "Bu ayblov emas — tekshirishga arziydigan signal. Yakuniy qarorni inson qabul qiladi."
CHECK_BY_FIELD = {
    "same_address_house": "Ikkala firmaning yuridik manzili va ijara/mulk hujjatlarini (bir bino, bir ofis) tekshiring.",
    "same_founder": "Ta'sischilar ro'yxatini rasmiy reestrdan (soliq / adliya) so'rang va ulushlarni solishtiring.",
    "same_director": "Rahbar tayinlangan sanani va boshqa firmalardagi lavozimlarini rasmiy so'rov bilan aniqlang.",
    "cross_role": "Bir firmaning rahbari boshqasida ta'sischi bo'lgan davrni lot sanasi bilan solishtiring.",
    "founder_chain": "Uchinchi firma orqali egalik zanjirini reestrdan tekshiring.",
    "same_phone": "Telefon raqami egasini va ikkala firmaning aloqa ma'lumotlari qachon kiritilganini tekshiring.",
    "same_email": "Email egasini va takliflar qaysi ERI kalitidan imzolanganini UZEX'dan so'rang.",
}


def _load():
    p = risk_cases.OUT_FILE
    mt = p.stat().st_mtime if p.exists() else None
    with _lock:
        if _S["doc"] is not None and _S["mtime"] == mt:
            return _S["doc"]
        doc = json.loads(p.read_text(encoding="utf-8")) if p.exists() else risk_cases.build()
        _S.update(doc=doc, mtime=mt)
        return doc


# research/16-usullar-reestri.md (usullar reestri): jurnalist holatlari vs moslangan nazorat
LEDGER = dict(
    new_pair=dict(case_share=0.238, control_share=0.049, lift=4.9,
                  label="ikkala firmada oldingi g'alaba qaydi topilmadi"),
    combined=dict(case_share=0.375, control_share=0.063,
                  label="kamida bitta usul signal bergan: reestr bog'lanishi yoki yangi juftlik (>=20 ball; jurnalist holatlari 112 vs oddiy lotlar 96)"),
    address=dict(case_share=0.116, control_share=0.0), cross_role=dict(case_share=0.089, control_share=0.0),
    weekend=dict(case_share=0.138, control_share=0.047, note="faqat kontekst, ballga alohida ta'sir qilmaydi"),
    source="research/16-usullar-reestri.md",
)


def _proof():
    """21% vs 1% — research/registry_test/results.md, data/metrics.json (moslangan holat-nazorat)."""
    from app.api.main import store
    cc = ((store.metrics.get("journalist") or {}).get("case_control_registry") or {})
    a = cc.get("registry_any_link") or {}
    sens, fpr = a.get("sensitivity"), a.get("false_positive_rate")
    return dict(case_share=sens if sens is not None else 0.214, control_share=fpr if fpr is not None else 0.01,
                cases=cc.get("cases", 112), controls=cc.get("controls", 96),
                label="jurnalist tekshirgan lotlar vs oddiy (moslangan) lotlar",
                source="research/registry_test/results.md")


def _agent_score(lot_id):
    try:
        from app.api import agent_feed
        c = agent_feed.case_for(lot_id)
        return int(c["lot_score"]) if c and c.get("lot_score") is not None else None
    except Exception:
        return None


def _view(o, masked, full=False):
    x = copy.deepcopy(o)
    if x["origin"] == "agent":
        s = _agent_score(x["lot_id"])
        if s is not None:
            x["score"] = max(int(x.get("score") or 0), s)
    # yakka tadbirkor (YTT / ЧП / YaTT): fayl oldindan tayyorlangan bo'lsa ham javob vaqtida taxallus
    from app.pipeline.common import is_individual
    for side, s in (("winner", "w"), ("reserve", "r")):
        f = x.get(side) or {}
        if f.get("name") and is_individual(f["name"]):
            from app.api import points
            from app.api.main import mask_individual
            key = points._pairs().get(x["lot_id"], {}).get(s, ("", ""))[0] or None
            x[side] = dict(f, name=mask_individual(f["name"], key), individual=True)
    if masked:
        x["customer"] = x.get("customer_masked") or x["customer"]
        x["winner"] = dict(x["winner"], name="Firma A")
        x["reserve"] = dict(x["reserve"], name="Firma B")
    x.pop("customer_masked", None)
    x["lot_page"] = f"/lot/{x['lot_id']}"
    if not full:
        x.pop("fields", None)
    return x


def _guard(role):
    if role == "commission":
        raise HTTPException(403, "Reestr bog'lanishlari faqat inspektor uchun.")


@router.get("")
def risks(role: str = "inspector", masked: int = 1):
    _guard(role)
    doc = _load()
    from app.api import points
    lots = []
    for o in doc["lots"]:
        pt, band = points.lot_total(o["lot_id"])
        if not (o.get("methods") or pt >= 20):
            continue
        lots.append(dict(_view(o, bool(masked)), points_total=pt, points_band=band))
    # ochiq ball bo'yicha, keyin summa bo'yicha
    lots.sort(key=lambda x: (-x["points_total"], -(x.get("amount_som") or 0)))
    for x in lots:
        if x.get("new_pair_info"):
            x["new_pair_info"].pop("history", None)    # oylik tarix faqat /api/risks/{lot_id} da
    as_of = max((o.get("orginfo_as_of") or "" for o in doc["lots"] if o["origin"] == "tekshiruv"), default=None)
    from app.api.main import store
    data_as_of = str((store.meta or {}).get("data_as_of") or "")[:10] or None
    return dict(summary=dict(doc["summary"], orginfo_as_of=as_of or None, data_as_of=data_as_of), proof=_proof(), ledger=LEDGER,
                field_labels=doc["field_labels"], link_fields=doc["link_fields"],
                context_fields=doc["context_fields"], lots=lots, credit=CREDIT, disclaimer=DISCLAIMER)


@router.get("/{lot_id}")
def risk_detail(lot_id: str, role: str = "inspector", masked: int = 1):
    _guard(role)
    doc = _load()
    o = next((x for x in doc["lots"] if x["lot_id"] == lot_id), None)
    if o is None:
        raise HTTPException(404, f"Reestr tekshiruvida bunday lot yo'q: {lot_id}")
    x = _view(o, bool(masked), full=True)
    from app.api import points
    x["points_total"], x["points_band"] = points.lot_total(lot_id)
    labels = doc["field_labels"]
    links = x["link_matches"]
    parts = []
    if links:
        names = ", ".join(labels[f].replace("bir ", "") for f in links)
        parts.append(f"G'olib va 2-o'rindagi firma reestrda {len(links)} belgida mos: {names}. Bu bitta lotda affillangan "
                     f"ishtirokchilar bo'lishi mumkinligini ko'rsatadi.")
    elif x.get("registry_checked"):
        parts.append("Reestrda g'olib va 2-o'rindagi firma o'rtasida bog'lanish topilmadi (tekshirilgan belgilar bo'yicha).")
    else:
        parts.append("Reestr bu lot uchun hali tekshirilmagan.")
    if x.get("new_pair"):
        i = x.get("new_pair_info") or {}
        parts.append(f"Yangi juftlik: 2-o'rindagi firma shu lotgacha birorta ham bitim yutmagan "
                     f"({i.get('reserve_prior_bids', 0)} marta qatnashgan), g'olib esa birinchi marta yutmoqda. "
                     f"Bunday juftlik jurnalist lotlarida 24%, oddiy lotlarda 5% uchraydi.")
    if x.get("weekend"):
        parts.append("Kontekst: bayonnoma dam olish kunida tuzilgan.")
    parts.append("Tavsiya: tekshiruvga olish — bu tekshirishga arziydigan signal, isbot emas." if x.get("methods")
                 else "Signal yo'q.")
    summary = " ".join(parts)
    checks = [CHECK_BY_FIELD[f] for f in links if f in CHECK_BY_FIELD]
    if links:
        generic = vm653.CHECK_GENERIC.get("registry_link")
        if generic:
            checks.append(generic)
    if x.get("new_pair"):
        checks.append("2-o'rindagi firma nega hech qachon yutmasdan qatnashayotganini aniqlang: uning boshqa takliflari "
                      "qaysi g'oliblar foydasiga bo'lganini solishtiring.")
        checks.append("G'olib va 2-o'rindagi firmaning ta'sischi, rahbar va manzillarini reestrdan (orginfo / soliq) "
                      "rasmiy so'rov bilan solishtiring.")
    codes = (["registry_link"] if links else []) + (["perennial_runner_up"] if x.get("new_pair") else [])
    refs = list(dict.fromkeys(f"VM-653, 2-ilova, №{r['no']}: {r['title_uz']}" for c in codes for r in vm653.refs(c)
                              if r.get("no")))
    x.update(agent_summary_uz=summary, checks_uz=checks, vm653=refs, credit=CREDIT, disclaimer=DISCLAIMER)
    return x
