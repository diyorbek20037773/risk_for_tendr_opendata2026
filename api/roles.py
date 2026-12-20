"""/api/role/{who}/* — uchta rolga asoslangan kabinet (shablon matnlar, LLM chaqiruvi yo'q).

who:
- agency        Korrupsiyaga qarshi kurashish agentligi: manfaatlar to'qnashuvi, affillanganlik, korrupsiyaviy xavf;
- antimonopoly  Raqobat qo'mitasi: VM-653 2-ilovasidagi 25 ta xavf indikatori bo'yicha;
- commission    buyurtmachining xarid komissiyasi: o'z lotlarida talablar / affillanganlik / manfaatlar to'qnashuvi.

Har bir lot uchun "topilma" (finding) aynan shu organ vakolatidagi funksiyaga bog'lanadi va izoh shu funksiya tilida
yoziladi. Hamma matn ehtiyotkor ("ehtimol", "belgisi"): bu ayblov emas, tekshirishga arziydigan signal.

Ma'lumot (faqat o'qiladi, fayllar o'zgarmaydi): lots / signals / bids parquet (main.store orqali, yakka tadbirkorlar
allaqachon taxallusda), data/risk_cases.json (reestr bog'lanishlari, risks._load), data/meta.json, data/mandates.json
(vakolatlar; bo'lmasa yoki maydon yetishmasa ichki o'zbekcha nomlar ishlatiladi).

Qarindoshlik ma'lumoti YO'Q: hech qachon "aka-uka / qarindosh" deb da'vo qilinmaydi. Affillanganlik dalili faqat reestr
mosliklari (ta'sischi, rahbar, manzil, telefon, email) va xulq-atvor signallari.

Runtime indikatorlar (xotirada, parquet o'zgarmaydi):
- brand_in_title (VM-653 #1): lot nomida brend/ishlab chiqaruvchi, "ekvivalent"siz, ta'mir/ehtiyot qism/xizmat va mavjud
  uskunaga moslik kontekstlari chiqarib tashlangan;
- mass_disqualification (VM-653 #6, 5-band bilan bog'liq): bayonnomada >=2 ishtirokchi chetlatilgan. Chetlatilgan
  takliflarning narxi ma'lumotda yo'q, shuning uchun "eng arzon taklif chetlatildi" tekshirib bo'lmaydi;
- single_bidder (VM-653 #7): faqat bitta ishtirokchi;
- repeat_winner: bir firma shu buyurtmachining lotlarining katta qismini yutgan (lots.parquet dan);
- dq_conflict: bayonnomada chetlatish sababi "manfaatlar to'qnashuvi" (operator ma'lumoti).
- #14 (mahalliy ishlab chiqaruvchi): lots.local_producer barcha lotlarda False — tekshirib bo'lmaydi, soxtalashtirilmaydi.

Ball (score, 0-100): har bir topilmaning kuchi (STRENGTH) bir marta (kod bo'yicha) qo'shiladi, ko'pi bilan 100.
Reestr: bitta shaxs boshqaradi 50, bitta aloqa 40, bitta joy 20 (points.py bilan bir xil). Kontekst / zaif belgilar 5-10.
Bilvosita (INDIRECT) VM-653 moslamasi yarim kuch. Daraja: high >= 40, medium >= 25, aks holda low.
medium chegarasi 25: bitta 20 ballik belgi yolg'iz o'zi (masalan, faqat komissiya konsentratsiyasi) "kuzatuv"da qoladi,
aks holda kabinetdagi lotlarning ko'pi bir xil "sariq" ko'rinib, inspektor nimadan boshlashni bilmaydi.
Arxiv: bayonnoma ma'lumot sanasidan (meta.data_as_of) 12 oydan eski bo'lsa; o'z darajasi ichida oxiriga tushadi.
"""
from __future__ import annotations

import json
import re
import threading
import time
from collections import defaultdict
from pathlib import Path
from typing import Optional

import pandas as pd
from fastapi import APIRouter, HTTPException, Query

from app.pipeline import vm653

router = APIRouter(prefix="/api/role", tags=["role-cabinets"])

DATA = Path(__file__).resolve().parents[1] / "data"
MANDATES_FILE = DATA / "mandates.json"
ROLES = ("agency", "antimonopoly", "commission")
DISCLAIMER = "Bu ayblov emas — vakolatingiz doirasida tekshirishga arziydigan signal. Yakuniy qarorni inson qabul qiladi."
KIN_NOTE = "Qarindoshlik yoki tanishlikni tasdiqlash uchun reestr/rasmiy so'rov kerak."
LEVELS = {"high": 0, "medium": 1, "low": 2}
MEDIUM_MIN = 25
ARCHIVE_DAYS = 365

# ====================================================================== vakolatlar (mandates.json, ichki zaxira)
BUILTIN = {
    "agency": dict(
        name="O'zbekiston Respublikasi Korrupsiyaga qarshi kurashish agentligi",
        short="Korrupsiyaga qarshi kurashish agentligi",
        legal_basis=[dict(title="\"Korrupsiyaga qarshi kurashish to'g'risida\"gi Qonun", number="O'RQ-419",
                          date="2017-01-03", url=None, verified=False)],
        functions=[
            dict(id="conflict_of_interest", title="Manfaatlar to'qnashuvini aniqlash va oldini olish"),
            dict(id="affiliation", title="Affillanganlik va yakuniy benefitsiarlarni tekshirish"),
            dict(id="corruption_risk", title="Davlat xaridlarida korrupsiyaviy xavflarni tahlil qilish"),
        ]),
    "antimonopoly": dict(
        name="Raqobatni rivojlantirish va iste'molchilar huquqlarini himoya qilish qo'mitasi",
        short="Raqobat qo'mitasi",
        legal_basis=[dict(title="\"Raqobat to'g'risida\"gi Qonun", number="O'RQ-850", date="2023-07-03", url=None,
                          verified=False),
                     dict(title="Vazirlar Mahkamasining 653-son qarori (2-ilova: 25 ta xavf indikatori)", number="653",
                          date="2026-12-01", url=None, verified=False)],
        functions=[
            dict(id="anticompetitive_agreement", title="Tenderlardagi raqobatga qarshi kelishuvlar (til biriktirish)"),
            dict(id="restrictive_requirements", title="Raqobatni cheklovchi talablar va shartlar"),
            dict(id="procedure_violation", title="Savdo tartibini buzish, asossiz rad etish va chetlatish"),
        ]),
    "commission": dict(
        name="Davlat buyurtmachisining xarid komissiyasi", short="Xarid komissiyasi",
        legal_basis=[dict(title="\"Davlat xaridlari to'g'risida\"gi Qonun", number="O'RQ-684", date="2021-04-22",
                          url=None, verified=False)],
        functions=[
            dict(id="requirements", title="Talablar raqobatni cheklamasligi"),
            dict(id="affiliation", title="Ishtirokchilar o'rtasida affillanganlik"),
            dict(id="conflict", title="Manfaatlar to'qnashuvi va tanish-bilishchilik"),
        ]),
}
_mlock = threading.Lock()
_M = {"mtime": None, "doc": None, "checked": 0.0}


def _mandates_raw() -> dict:
    now = time.monotonic()
    if _M["doc"] is not None and now - _M["checked"] < 2.0:      # stat() ko'pi bilan 2 soniyada bir marta
        return _M["doc"]
    _M["checked"] = now
    try:
        mt = MANDATES_FILE.stat().st_mtime if MANDATES_FILE.exists() else None
    except OSError:
        mt = None
    with _mlock:
        if _M["doc"] is not None and _M["mtime"] == mt:
            return _M["doc"]
        doc = {}
        if mt is not None:
            try:
                doc = json.loads(MANDATES_FILE.read_text(encoding="utf-8"))
                if not isinstance(doc, dict):
                    doc = {}
            except Exception:
                doc = {}
        _M.update(mtime=mt, doc=doc)
        return doc


_MC: dict = {}


def _mandate(who: str) -> dict:
    """{name, short, legal_basis[], functions[{id,title,description,legal_ref,url,verified}]} — hech qachon yiqilmaydi."""
    raw = _mandates_raw()
    hit = _MC.get(who)
    if hit and hit[0] is raw:
        return hit[1]
    out = _mandate_build(who, raw)
    _MC[who] = (raw, out)
    return out


def _mandate_build(who, raw):
    b = BUILTIN[who]
    m = raw.get(who)
    m = m if isinstance(m, dict) else {}
    lb = m.get("legal_basis") if isinstance(m.get("legal_basis"), list) else b["legal_basis"]
    mf = {f.get("id"): f for f in (m.get("functions") or []) if isinstance(f, dict) and f.get("id")}
    funcs = []
    for f in b["functions"]:
        x = mf.get(f["id"]) or {}
        funcs.append(dict(id=f["id"], title=x.get("title") or f["title"], description=x.get("description"),
                          legal_ref=x.get("legal_ref"), url=x.get("url"), verified=bool(x.get("verified", False))))
    for fid, x in mf.items():          # mandates.json dagi qo'shimcha funksiyalar (topilmasi bo'lmasa n_lots=0)
        if fid not in {f["id"] for f in funcs}:
            funcs.append(dict(id=fid, title=x.get("title") or fid, description=x.get("description"),
                              legal_ref=x.get("legal_ref"), url=x.get("url"), verified=bool(x.get("verified", False))))
    return dict(name=m.get("name") or b["name"], short=m.get("short") or b["short"], legal_basis=lb, functions=funcs)


def _ftitle(who, fid):
    return next((f for f in _mandate(who)["functions"] if f["id"] == fid), {"title": fid, "legal_ref": None})


def _ind_title(n: int) -> str:
    raw = _mandates_raw()
    hit = _MC.get(("ind", n))
    if hit and hit[0] is raw:
        return hit[1]
    t = _ind_title_build(n, raw)
    _MC[("ind", n)] = (raw, t)
    return t


def _ind_title_build(n, raw):
    v = (raw.get("antimonopoly") or {})
    v = v.get("vm653") if isinstance(v, dict) else None
    for x in ((v or {}).get("indicators") or []) if isinstance(v, dict) else []:
        if isinstance(x, dict) and x.get("n") == n and x.get("text"):
            return x["text"]
    return vm653.INDICATORS.get(n, f"{n}-indikator")


# ====================================================================== format yordamchilari
def _pct(x, nd=0):
    try:
        return f"{float(x) * 100:.{nd}f}".replace(".", ",")
    except (TypeError, ValueError):
        return "?"


def _som(x):
    try:
        return f"{float(x):,.0f}".replace(",", " ")
    except (TypeError, ValueError):
        return "?"


def _cut(s, n=160):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


_FC: dict = {}


def _firm(name, key=None):
    """Firma nomi: yakka tadbirkor (YTT/XK/ЯТТ/ИП/ЧП belgisi istalgan joyda) — taxallus; yuridik shaxs — nomi."""
    k = (name, key)
    v = _FC.get(k)
    if v is None:
        from app.api.open_data import _safe_firm
        v = _FC[k] = _safe_firm(name, key) or "noma'lum firma"
    return v


# ====================================================================== VM-653 #1: brend lot nomida
# (nom, naqsh). Kirillcha qisqa so'zlar yolg'on moslik beradi va chiqarib tashlangan: "Бош" (bosh), "Сони" (soni),
# "Рош", "Канон". "LG" faqat katta harf. Hammasi so'z chegarasi bilan.
BRANDS = [
    ("HP", r"HP|Hewlett[\s-]?Packard"), ("Canon", r"Canon|Кэнон|Кенон"), ("Samsung", r"Samsung|Самсунг"),
    ("Lenovo", r"Lenovo|Леново"), ("Dell", r"Dell|Делл"), ("Toyota", r"Toyota|Тойота"), ("Chevrolet", r"Chevrolet|Шевроле"),
    ("Hyundai", r"Hyundai|Хендай|Хундай|Хёндэ|Хюндай"), ("Kia", r"KIA|Kia"), ("Mercedes", r"Mercedes|Мерседес"),
    ("Bosch", r"Bosch"), ("Siemens", r"Siemens|Сименс"), ("Philips", r"Philips|Филипс"), ("Xerox", r"Xerox"),
    ("Epson", r"Epson|Эпсон"), ("Cisco", r"Cisco|Циско"), ("Huawei", r"Huawei|Хуавей|Хуавэй"),
    ("Apple", r"Apple|iPhone|iPad|MacBook"), ("Acer", r"Acer"), ("Asus", r"Asus|ASUS"), ("LG", r"LG"),
    ("Mitsubishi", r"Mitsubishi|Мицубиси|Митсубиси"), ("Caterpillar", r"Caterpillar|Катерпиллар"),
    ("Komatsu", r"Komatsu|Комацу"), ("Bayer", r"Bayer|Байер"), ("Pfizer", r"Pfizer|Пфайзер"),
    ("Kyocera", r"Kyocera|Киосера"), ("Brother", r"Brother"), ("Ricoh", r"Ricoh"), ("Sharp", r"Sharp|SHARP"),
    ("Panasonic", r"Panasonic|Панасоник"), ("Sony", r"Sony"), ("Microsoft", r"Microsoft|Майкрософт"),
    ("Intel", r"Intel"), ("MikroTik", r"Mikrotik|MikroTik|Микротик"), ("Hikvision", r"Hikvision"), ("Dahua", r"Dahua"),
    ("TP-Link", r"TP[\s-]?Link"), ("Nissan", r"Nissan|Ниссан"), ("Volkswagen", r"Volkswagen|Фольксваген"),
    ("Isuzu", r"Isuzu|Исузу"), ("MAN", r"MAN"), ("KAMAZ", r"KAMAZ|Kamaz|КамАЗ|КАМАЗ"), ("Damas", r"Damas|Дамас"),
    ("Cobalt", r"Cobalt"), ("Nexia", r"Nexia|Нексия"), ("Gentra", r"Gentra|Джентра|Жентра"), ("Malibu", r"Malibu|Малибу"),
    ("Captiva", r"Captiva|Каптива"), ("Lacetti", r"Lacetti|Ласетти|Лачетти"), ("BYD", r"BYD"),
    ("John Deere", r"John\s?Deere"), ("Claas", r"Claas|Клаас"), ("Mindray", r"Mindray|Миндрей"), ("Roche", r"Roche"),
    ("Novartis", r"Novartis|Новартис"), ("Sanofi", r"Sanofi|Санофи"), ("Daikin", r"Daikin|Дайкин"),
    ("Grundfos", r"Grundfos|Грундфос"), ("Schneider", r"Schneider|Шнайдер"), ("ABB", r"ABB"),
    ("Honeywell", r"Honeywell"), ("Midea", r"Midea"), ("Haier", r"Haier"), ("Xiaomi", r"Xiaomi|Сяоми"),
    ("Kaspersky", r"Kaspersky|Касперск\w*"), ("Oracle", r"Oracle"), ("1C", r"1С|1C"),
    ("Shacman", r"Shacman|Шакман"), ("HOWO", r"HOWO|Howo"), ("Yutong", r"Yutong|Ютонг"), ("Ford", r"Ford|Форд"),
    ("UAZ", r"UAZ|УАЗ"), ("JCB", r"JCB"), ("Liebherr", r"Liebherr|Либхер"), ("Volvo", r"Volvo|Вольво"),
    ("Scania", r"Scania|Скания"), ("Renault", r"Renault"), ("Olympus", r"Olympus|Олимпус"),
    ("GE Healthcare", r"GE\s+Healthcare"), ("Dräger", r"Dr[äa]ger|Дрегер"), ("Fujifilm", r"Fujifilm"),
    ("Konica Minolta", r"Konica"), ("Pantum", r"Pantum|Пантум"), ("Lexmark", r"Lexmark"),
]
_B_ONE = [(n, re.compile(r"(?<![\w-])(?:" + p + r")(?![\w])")) for n, p in BRANDS]
_B_ANY = re.compile(r"(?<![\w-])(?:" + "|".join(p for _, p in BRANDS) + r")(?![\w])")
_EQUIV = re.compile(r"эквивалент|ekvivalent|equivalent|analog|аналог", re.I)
# Brend mavjud uskunaga xizmat / moslik uchun tilga olingan kontekstlar (qonuniy) — chiqarib tashlanadi.
_CTX = re.compile(
    r"mavjud|мавжуд|существующ|rusumli|русумли|маркали|markali|ta['‘’`ʼ]?mir|таъ?мир|ремонт|ehtiyot|эх?ҳ?тиёт|запас|"
    r"запчаст|butlovchi|бутловчи|xizmat|хизмат|услуг|service|сервис|обслужив|qo['‘’`ʼ]?llab|куллаб|қўллаб|кувват|"
    r"quvvat|texnik yordam|сопровожд|поддержк|support|obuna|подписк|uzaytir|узайтир|продлен|moderniz|модерниз|"
    r"diagnostik|диагностик|mahalliylashtir|ishlab chiqar|ишлаб чиқар|производств|bahola|баҳола|бахола|оценк|tarjima|"
    r"таржима|marketing|маркетинг|reklam|реклам|ўрнат|o['‘’`ʼ]rnat|установк|монтаж|montaj|balon|балон|баллон|"
    r"shin[ay]|шин[аы]|tizimiga|тизимига|aylantir|переоборуд|qism|қисм|кисм|детал|imtihon|экзамен|sertifikat|сертифика|формат|на базе|negizida|негизида|внедрен|"
    r"joriy etish|integratsiya|интеграц", re.I)
_OWN_BRAND_CUSTOMER = re.compile(r"uz\s?auto|узавто|byd|alyans auto|проекта|avtomobil zavodi|автомобил\w* завод|"
                                 r"samauto|сэмюнг", re.I)


def _brand_hit(title: str, customer: str) -> Optional[list]:
    t = title or ""
    if not _B_ANY.search(t) or _EQUIV.search(t) or _CTX.search(t) or _OWN_BRAND_CUSTOMER.search(t) \
            or _OWN_BRAND_CUSTOMER.search(customer or ""):
        return None
    hs = [n for n, rx in _B_ONE if rx.search(t)]
    if not hs or re.fullmatch(r"[\W\d_]*", _B_ANY.sub("", t)):       # nom faqat brend + raqam: tovar qatori bo'lagi
        return None
    for n, rx in _B_ONE:
        if n in hs and rx.search(customer or ""):               # buyurtmachi brendning o'zi (masalan BYD zavodi)
            return None
    for n in hs:                                                  # "для MAN", "Isuzu ... uchun": moslik
        p = dict(BRANDS)[n]
        if re.search(r"(?:для|for|на)\s+(?:\S+\s+){0,2}(?:" + p + r")|(?:" + p + r")[\s\"”»]+(?:\S+\s+){0,2}"
                     r"(?:uchun|учун|avtomobil|автомобил|автомашин|avtobus|автобус|ekskavator|экскаватор)", t, re.I):
            return None
    return hs


# ====================================================================== kuch (ball) jadvali
STRENGTH = {
    "same_founder": 50, "same_director": 50, "cross_role": 50, "founder_chain": 50,   # A: bitta shaxs boshqaradi
    "same_phone": 40, "same_email": 40,                                                 # B: bitta aloqa
    "same_address_house": 20,                                                            # C: bitta joy
    "reg_within_30d": 10, "new_winner": 10,                                              # qo'llab-quvvatlovchi
    "perennial_runner_up": 35, "always_loser_pair": 30, "within_package_cover": 20, "price_clustering": 20,
    "rotation": 20, "refusal_chain": 20, "nt_commission_concentration": 20, "dq_conflict": 40,
    "captured_customer": 15, "tech_decided": 15, "lot_splitting": 15, "brand_in_title": 15,
    "mass_disqualification": 15, "single_bidder": 15, "repeat_winner": 10, "decorative_bid": 10,
    "near_simultaneous": 10, "vat_anomaly": 10, "info_leak": 10, "nt_new_firm_winner": 10,
    "low_comp_no_drop": 5, "name_similarity": 5,
}
CONTROL = ("same_founder", "same_director", "cross_role", "founder_chain")
CONTACT = ("same_phone", "same_email")
PLACE = ("same_address_house",)
FIELD_TXT = {
    "same_founder": "ta'sischisi bir shaxs", "same_director": "rahbari bir shaxs",
    "cross_role": "birining rahbari ikkinchisida ta'sischi (rollar kesishgan)",
    "founder_chain": "ta'sischilari uchinchi firma orqali bog'langan",
    "same_phone": "reestrda bir xil telefon raqami ko'rsatilgan", "same_email": "reestrda bir xil email ko'rsatilgan",
    "same_address_house": "yuridik manzili bitta binoda (uy raqami bir xil)",
}
# VM-653 indikatori -> Raqobat qo'mitasi funksiyasi (mandates.json legal_ref: talablar 1-3, 12-13; tartib 5-7, 25)
IND_FUNC = {**{n: "restrictive_requirements" for n in (1, 2, 3, 12, 13, 14)},
            **{n: "procedure_violation" for n in (4, 5, 6, 7, 10, 15, 16, 17, 18, 19, 25)},
            **{n: "anticompetitive_agreement" for n in (8, 9, 11, 20, 21, 22, 23, 24)}}
# reestr maydoni -> VM-653 indikatori (bilvositami): boshqaruv -> 8; manzil -> 21; telefon/email -> 22
REG_IND = {**{f: (8, False) for f in CONTROL}, "same_address_house": (21, True),
           "same_phone": (22, True), "same_email": (22, True)}


def _check_reg(fields):
    from app.api.risks import CHECK_BY_FIELD
    parts = [CHECK_BY_FIELD[f] for f in fields if f in CHECK_BY_FIELD]
    return " ".join(dict.fromkeys(parts)) or vm653.CHECK_GENERIC["registry_link"]


# ====================================================================== lot faktlari
class _Facts:
    __slots__ = ("lot_id", "row", "sig", "reg", "bids", "brand", "rep")

    def __init__(self, lot_id, row):
        self.lot_id, self.row = lot_id, row
        self.sig, self.reg, self.bids, self.brand, self.rep = {}, None, None, None, None


def _ev(x):
    if isinstance(x, dict):
        return x
    try:
        v = json.loads(x) if x else {}
        return v if isinstance(v, dict) else {}
    except Exception:
        return {}


# ---------------------------------------------------------------- signal faktlari: (fakt jumlasi, dalillar)
def _sig_fact(code, ev, expl, f: _Facts):
    """Signal dalilidan lotga xos fakt jumlasi va dalil qatorlari. Nomlar _firm() orqali (YTT taxallusda)."""
    W = _firm(f.row["winner_masked"], f.row["winner_key"])
    C = f.row["customer"]
    try:
        if code == "captured_customer":
            return (f"«{C}» buyurtmachisining oldingi {ev['prior_customer_events']} ta xarid kunidan "
                    f"{ev['winner_prior_events']} tasida ({_pct(ev['share'])}%) aynan «{W}» yutgan, holbuki shu bozorda "
                    f"{ev.get('market_winners_12m', '?')} ta sotuvchi bor",
                    [f"Buyurtmachi ulushi: {_pct(ev['share'])}% ({ev['winner_prior_events']}/{ev['prior_customer_events']})"])
        if code == "nt_commission_concentration":
            return (f"shu tarkibdagi xarid komissiyasi o'tkazgan oldingi savdolarning yarmidan ko'pini «{W}» yutgan",
                    ["Komissiya tarkibi bo'yicha g'olib ulushi > 50% (NeoTech v2, bayonnomalar)"])
        if code == "name_similarity":
            words = ", ".join(ev.get("common_words") or [])
            return (f"buyurtmachi va g'olib «{W}» nomlarida bir xil noyob so'zlar bor ({words}) — ular bir tizimga "
                    f"tegishli bo'lishi mumkin", [f"Umumiy so'zlar: {words}"])
        if code == "nt_new_firm_winner":
            return (f"g'olib «{W}» tenderdan 6 oydan kam vaqt oldin ro'yxatdan o'tgan, lekin {_som(f.row['amount_som'])} "
                    f"so'mlik lotni yutgan", ["G'olib ro'yxatdan o'tganiga < 6 oy (reestr)"])
        if code == "refusal_chain":
            ch = (ev.get("chains") or [{}])[0]
            up = ch.get("price_uplift")
            ups = f", narx {_pct(up, 1)}% ga oshgan" if up else ""
            return (f"«{_firm(ch.get('refuser'))}» g'olib bo'lib shartnomadan voz kechgan, lot «{_firm(ch.get('taker'))}» "
                    f"ga o'tgan{ups}", [f"Rad etish: {str(ch.get('refused_at') or '')[:10]}",
                                         f"Teskari yo'nalishdagi oldingi holatlar: {ch.get('prior_reverse_events', 0)}"])
        if code == "rotation":
            return (f"buyurtmachining oldingi {ev['prior_lots']} ta xarid kunida {ev['k']} ta firma navbatma-navbat yutgan "
                    f"(tasodif ehtimoli p={_pct(ev.get('p_value'), 1)}%), shu lot g'olibi ulardan biri",
                    [f"Navbat naqshi: {ev.get('pattern', '')}", f"{ev['k']} ta firma, {ev['prior_lots']} ta xarid kuni"])
        if code == "perennial_runner_up":
            x = (ev.get("firms") or [{}])[0]
            return (f"«{_firm(x.get('firm'))}» oldingi {x.get('lots')} ta lotda {x.get('wins', 0)} marta yutgan, "
                    f"{x.get('reserve_lots')} marta 2-o'rinda qolgan ({x.get('customers')} ta buyurtmachi)",
                    [f"Kutilgan g'alabalar ≈ {x.get('expected_wins')}, p≈{x.get('p_value')}"])
        if code == "always_loser_pair":
            x = (ev.get("pairs") or [{}])[0]
            return (f"ikki firma oldingi {x.get('together', '?')} ta lotda birga qatnashgan va bittasi doim yutqazgan",
                    [_cut(expl, 200)])
        if code == "decorative_bid":
            x = (ev.get("firms") or [{}])[0]
            return (f"«{_firm(x.get('firm'))}» boshlang'ich narxning {_pct(x.get('current_ratio'), 1)}% ini taklif qilgan "
                    f"va oldingi {x.get('times')} ta xaridda ham shunday 'bezak' taklif bergan",
                    [f"Oldingi 'bezak' takliflar: {x.get('times')} ({x.get('customers')} ta buyurtmachi)"])
        if code == "price_clustering":
            return (f"{ev['n_bids']} ta taklif chegirmalari bir-biriga juda yaqin (o'rtacha {_pct(ev['mean_discount'], 1)}%, "
                    f"o'zgaruvchanlik {_pct(ev['cv_discount'], 1)}%)", [f"CV {_pct(ev['cv_discount'], 1)}% < chegara 10%"])
        if code == "near_simultaneous":
            return (f"«{_firm(ev.get('first'))}» va «{_firm(ev.get('second'))}» takliflari {ev['gap_min']} daqiqa farq bilan "
                    f"topshirilgan", [f"{ev.get('first_at')} va {ev.get('second_at')}"])
        if code == "low_comp_no_drop":
            return (f"faqat {ev['n_participants']} ishtirokchi qatnashgan va narx {_pct(ev.get('price_drop'), 1)}% ga "
                    f"tushgan", [f"Ishtirokchilar: {ev['n_participants']}, narx pasayishi {_pct(ev.get('price_drop'), 1)}%"])
        if code == "vat_anomaly":
            x = (ev.get("bids") or [{}])[0]
            return (f"«{_firm(x.get('firm'))}» taklifida QQS sof narxning {_pct(x.get('ratio'), 2)}% i (odatda 12%)",
                    [f"QQS: {_som(x.get('vat'))} so'm, sof narx: {_som(x.get('net'))} so'm"])
        if code == "tech_decided":
            return (f"g'olib eng arzon taklifdan {_pct(ev['winner_more_expensive'], 0)}% qimmat bo'lsa ham ekspert "
                    f"(sub'ektiv) mezonlardagi ball ustunligi ({_pct(ev.get('tech_advantage'), 0)}%) hisobiga yutgan",
                    [f"Shu buyurtmachida oldingi shunday holatlar: {ev.get('prior_events_same_customer', 0)}"])
        if code == "within_package_cover":
            return (f"shu xaridning {ev['lots_same_reserve']} ta lotida 2-o'rinda doim «{_firm(ev.get('firm'))}» bo'lgan va "
                    f"boshlang'ich narxning ≥99% ini taklif qilgan", [f"Paketdagi lotlar: {ev.get('lots_in_package_so_far')}"])
        if code == "lot_splitting":
            return (f"bir buyurtmachi shu g'olib bilan 30 kun ichida {ev['n']} ta lot tuzgan, har biri 25 000 BHM "
                    f"chegarasidan biroz past, jami {_som(ev.get('sum_bhm'))} BHM",
                    [f"Lotlar: {', '.join((ev.get('lots') or [])[:5])}"])
    except (KeyError, IndexError, TypeError, ValueError):
        pass
    return (_cut(expl, 220).rstrip("."), [])


# ====================================================================== indeks (bir marta, lazy)
_lock = threading.Lock()
_IDX: dict = {"key": None}


def _store():
    from app.api.main import store
    return store


def _index():
    from app.api import risks
    doc = risks._load()
    _mandates_raw()
    key = (id(doc), _M["mtime"])          # reestr fayli yoki mandates.json o'zgarsa qayta quriladi
    with _lock:
        if _IDX.get("key") == key:
            return _IDX
        _IDX.clear()
        _IDX.update(_build(doc))
        _IDX["key"] = key
        return _IDX


def _build(doc):
    _FC.clear()
    st = _store()
    L = st.L
    cols = ["lot_id", "trade_id", "title", "customer_name", "customer_masked", "customer_stir", "winner_masked",
            "winner_key", "region", "region_name", "amount_som", "n_participants", "protocol_date", "lot_url"]
    rows = {}
    for r in L[cols].itertuples(index=False):
        # NaN -> None: pandas versiyasiga qarab bo'sh satr NaN (float) bo'lib keladi; NaN rost qiymat sifatida
        # `or` dan o'tib ketadi va JSON'da 500 beradi (serverdagi Python 3.11 / pandas'da shunday bo'ldi)
        d = {k: (None if isinstance(v, float) and v != v else v) for k, v in r._asdict().items()}
        d["customer"] = d["customer_masked"] or d["customer_name"] or ""
        d["ckey"] = str(d["customer_stir"]) if d["customer_stir"] else (d["customer_name"] or "")
        rows[d["lot_id"]] = d
    facts: dict[str, _Facts] = {}

    def F(lid):
        f = facts.get(lid)
        if f is None and lid in rows:
            f = facts[lid] = _Facts(lid, rows[lid])
        return f

    # signallar (remask qilingan nusxa)
    S = st.S
    for lid, code, expl, ev in zip(S.lot_id, S.code, S.expl_mask, S.ev_mask):
        f = F(lid)
        if f is not None:
            f.sig[code] = (_ev(ev), expl)
    # reestr bog'lanishlari
    for o in doc.get("lots") or []:
        f = F(o.get("lot_id"))
        if f is None:
            continue
        m = {x["field"] for x in (o.get("fields") or []) if x.get("match")}
        if m:
            f.reg = dict(fields=m, winner=o.get("winner") or {}, reserve=o.get("reserve") or {},
                         as_of=o.get("orginfo_as_of"), source=o.get("source_registry"))
    # bayonnoma takliflari: chetlatishlar va zahira
    B = st.B
    rz = B[B.is_reserve].drop_duplicates("lot_id")
    reserve = {lid: (fm, k) for lid, fm, k in zip(rz.lot_id, rz.firm_masked, rz.key)}
    n_bids = B.groupby("lot_id").size().to_dict()
    DQ = B[~B.qualified]
    for lid, fm, k, rs in zip(DQ.lot_id, DQ.firm_masked, DQ.key, DQ.disqualify_reason.fillna("")):
        f = F(lid)
        if f is None:
            continue
        if f.bids is None:
            f.bids = dict(n=int(n_bids.get(lid, 0)), dq=0, reasons=[], conflict=[])
        f.bids["dq"] += 1
        if str(rs):
            f.bids["reasons"].append(str(rs))
        if re.search(r"манфаатлар\s+тўқнашуви|manfaatlar\s+to.qnashuvi|конфликт\s+интерес", str(rs), re.I):
            f.bids["conflict"].append((fm, k, rs))
    # yagona ishtirokchi (VM-653 #7): boshqa dalili bo'lmasa ham
    for lid, d in rows.items():
        if _int(d["n_participants"]) == 1:
            F(lid)
    # VM-653 #1 brend
    for lid, d in rows.items():
        t = d["title"] or ""
        if not _B_ANY.search(t):
            continue
        hs = _brand_hit(t, d["customer_name"] or "")
        if hs:
            F(lid).brand = hs
    # takroriy g'olib: buyurtmachida >=5 lot va >=60% ulush
    Lc = pd.DataFrame({"lot_id": L.lot_id.values, "ck": [rows[x]["ckey"] for x in L.lot_id.values],
                       "w": L.winner_key.values})
    n_c = Lc.groupby("ck").size()
    gw = Lc.groupby(["ck", "w"]).size().rename("k").reset_index()
    gw["n"] = gw.ck.map(n_c)
    gw = gw[(gw.k >= 5) & (gw.k / gw.n >= 0.6)]
    hot = {(a, b): (k, n) for a, b, k, n in zip(gw.ck, gw.w, gw.k, gw.n)}
    for lid, ck, w in zip(Lc.lot_id, Lc.ck, Lc.w):
        h = hot.get((ck, w))
        if h:
            F(lid).rep = h

    out = {"reserve": reserve, "rows": rows, "counts": {}}
    as_of = pd.to_datetime(str((st.meta or {}).get("data_as_of") or "")[:10] or None, errors="coerce")
    cut = (as_of - pd.Timedelta(days=ARCHIVE_DAYS)).strftime("%Y-%m-%d") if not pd.isna(as_of) else None
    for who in ROLES:
        entries, by_id = [], {}
        for lid, f in facts.items():
            fs = FINDERS[who](f)
            if not fs:
                continue
            item = _item(f, fs, reserve)
            item["archive"] = bool(cut and item["protocol_date"] and item["protocol_date"] < cut)
            row = f.row
            e = dict(item=item, s=(str(item["title"] or "") + " " + str(item["customer"] or "")).lower(),
                     region=row["region"], region_name=(row["region_name"] or ""), ckey=row["ckey"],
                     funcs={x["function_id"] for x in fs})
            entries.append(e)
            by_id[lid] = e
        entries.sort(key=lambda e: (LEVELS[e["item"]["level"]], e["item"]["archive"], -e["item"]["score"], -(e["item"]["amount_som"] or 0)))
        out[who] = dict(entries=entries, by_id=by_id)
    # komissiya: buyurtmachilar
    n_lots = Lc.groupby("ck").size().to_dict()
    flagged = defaultdict(int)
    for e in out["commission"]["entries"]:
        flagged[e["ckey"]] += 1
    names = {}
    for d in rows.values():
        names.setdefault(d["ckey"], d["customer"])
    out["customers"] = [dict(key=k, name=names.get(k) or k, n_lots=int(n), n_flagged=int(flagged.get(k, 0)))
                        for k, n in n_lots.items() if k]
    out["customers"].sort(key=lambda c: (-c["n_flagged"], -c["n_lots"]))
    out["n_brand"] = sum(1 for f in facts.values() if f.brand)
    out["n_disq"] = sum(1 for f in facts.values() if f.bids and f.bids["dq"] >= 2)
    return out


def _clean(v):
    try:
        if v is None or pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    return v.item() if hasattr(v, "item") else v


def _item(f: _Facts, findings, reserve):
    r = f.row
    findings.sort(key=lambda x: -x.get("_w", 0))   # eng kuchli topilma birinchi
    score = 0
    seen = {}
    for x in findings:
        s = x.pop("_w", 0)
        seen[x["code"]] = max(seen.get(x["code"], 0), s)
    score = min(100, int(round(sum(seen.values()))))
    level = "high" if score >= 40 else "medium" if score >= MEDIUM_MIN else "low"
    rz = reserve.get(f.lot_id)
    rname = _firm(*rz) if rz else (_firm(f.reg["reserve"].get("name")) if f.reg and f.reg["reserve"].get("name") else None)
    pd_ = r["protocol_date"]
    return dict(
        lot_id=f.lot_id, trade_id=_clean(r["trade_id"]), title=r["title"], customer=r["customer"],
        region_name=r["region_name"] or None, amount_som=_clean(r["amount_som"]),
        protocol_date=str(pd_)[:10] if _clean(pd_) is not None else None,
        etender_url=f"https://etender.uzex.uz/lot/{int(r['trade_id'])}" if _clean(r["trade_id"]) else r["lot_url"],
        winner=_firm(r["winner_masked"], r["winner_key"]), reserve=rname,
        n_participants=_clean(r["n_participants"]), level=level, score=score, findings=findings)


def _fd(who, fid, code, title, explanation, evidence, check, w, indicator=None, aspect=None):
    ft = _ftitle(who, fid)
    return dict(function_id=fid, function_title=ft.get("title"), legal_ref=ft.get("legal_ref"), indicator=indicator,
                aspect=aspect, code=code, title=title, explanation=explanation, evidence=[e for e in evidence if e],
                check=check, _w=w)


def _label(code):
    s = _store().signals_cat.get(code)
    return (s or {}).get("label") or {
        "brand_in_title": "Lot nomida brend", "mass_disqualification": "Ommaviy chetlatish",
        "single_bidder": "Yagona ishtirokchi", "repeat_winner": "Takroriy g'olib", "dq_conflict": "Chetlatish: manfaatlar to'qnashuvi",
        "reg_within_30d": "30 kun ichida ochilgan", "new_winner": "Yangi g'olib firma"}.get(code, code)


def _reg_groups(f: _Facts):
    """Reestr mosliklari guruhlari: [(group_key, fields_sorted, strength)]."""
    if not f.reg:
        return []
    m = f.reg["fields"]
    out = []
    for key, grp in (("A", CONTROL), ("B", CONTACT), ("C", PLACE)):
        hit = [x for x in grp if x in m]
        if hit:
            out.append((key, hit, max(STRENGTH[x] for x in hit)))
    return out


def _wr(f: _Facts):
    W = _firm(f.row["winner_masked"], f.row["winner_key"])
    rn = f.reg["reserve"].get("name") if f.reg else None
    R = _firm(rn) if rn else "2-o'rindagi firma"
    return W, R


def _reg_evidence(f, fields):
    src = f"{f.reg.get('source') or 'orginfo.uz'}, {f.reg.get('as_of') or '?'}"
    return [f"Reestr ({src}): {FIELD_TXT[x]} — mos" for x in fields]


def _disq_text(f):
    b = f.bids
    rs = [x for x in b["reasons"] if x]
    specific = [x for x in rs if not x.startswith("Final table")] or rs
    q = _cut(specific[0], 140) if specific else "sabab ko'rsatilmagan"
    return b, q


# ====================================================================== agency
def _agency(f: _Facts):
    out = []
    for key, fields, w in _reg_groups(f):
        W, R = _wr(f)
        txt = ", ".join(FIELD_TXT[x] for x in fields)
        if key == "A":
            ex = (f"Manfaatlar to'qnashuvini aniqlash vakolatingizga taalluqli: g'olib «{W}» va 2-o'rindagi «{R}» "
                  f"firmalarining {txt} — bu affillanganlik belgisi, bitta shaxs ikkala taklifni nazorat qilgan va "
                  f"raqobat soxta bo'lgan bo'lishi ehtimoli bor. {KIN_NOTE}")
            fid = "conflict_of_interest"
        else:
            extra = "umumiy buxgalter yoki registrator bo'lishi ham mumkin" if key == "B" else "biznes markaz bo'lishi ham mumkin"
            ex = (f"Affillanganlik va yakuniy benefitsiarlarni tekshirish vakolatingizga taalluqli: g'olib «{W}» va "
                  f"2-o'rindagi «{R}» firmalarining {txt}. Bu {extra}, lekin ikkala firmaning yakuniy benefitsiari bir "
                  f"bo'lishi ehtimolini tekshirishga arziydi. {KIN_NOTE}")
            fid = "affiliation"
        out.append(_fd("agency", fid, fields[0], "Reestr bog'lanishi: " + ", ".join(FIELD_TXT[x] for x in fields),
                       ex, _reg_evidence(f, fields), _check_reg(fields), w))
    if f.bids and f.bids["conflict"]:
        fm, k, rs = f.bids["conflict"][0]
        out.append(_fd("agency", "conflict_of_interest", "dq_conflict", _label("dq_conflict"),
                       f"Manfaatlar to'qnashuvini aniqlash vakolatingizga taalluqli: bayonnomada «{_firm(fm, k)}» "
                       f"ishtirokchisi davlat xaridlari operatori ma'lumotiga ko'ra manfaatlar to'qnashuvi aniqlangani "
                       f"sababli chetlatilgan. Buyurtmachi mas'ullari bilan qanday bog'liqlik bo'lgani va boshqa lotlarda "
                       f"takrorlanmaganini aniqlash ehtimoliy korrupsiyaviy holatni ko'rsatishi mumkin. {KIN_NOTE}",
                       [f"Chetlatish sababi: «{_cut(rs, 160)}»"],
                       "Operator (UZEX) aniqlagan manfaatlar to'qnashuvi asosini va qaysi mansabdor shaxs bilan bog'liqligini "
                       "rasmiy so'rov bilan aniqlang.", STRENGTH["dq_conflict"]))
    amap = {"captured_customer": "conflict_of_interest", "nt_commission_concentration": "conflict_of_interest",
            "name_similarity": "conflict_of_interest", "nt_new_firm_winner": "corruption_risk",
            "refusal_chain": "corruption_risk", "rotation": "corruption_risk"}
    lead = {"conflict_of_interest": "Manfaatlar to'qnashuvini aniqlash vakolatingizga taalluqli",
            "corruption_risk": "Korrupsiyaviy xavflarni tahlil qilish vakolatingizga taalluqli"}
    tail = {"captured_customer": "buyurtmachi mas'ullari va g'olib o'rtasida yaqinlik (manfaatlar to'qnashuvi) belgisi bo'lishi mumkin",
            "nt_commission_concentration": "komissiya a'zolari va g'olib o'rtasida manfaatlar to'qnashuvi ehtimoli bor",
            "name_similarity": "bu buyurtmachi va g'olib bir-biriga bog'liq bo'lishi (manfaatlar to'qnashuvi) belgisi bo'lishi mumkin",
            "nt_new_firm_winner": "'bir martalik' firma orqali mablag' olish xavfi belgisi",
            "refusal_chain": "kelishilgan rad etish orqali g'olibni oldindan belgilash ehtimoli bor",
            "rotation": "buyurtmachi tomonidan g'oliblarni oldindan taqsimlash xavfi belgisi"}
    for code, fid in amap.items():
        if code in f.sig:
            ev, expl = f.sig[code]
            fact, evid = _sig_fact(code, ev, expl, f)
            ex = f"{lead[fid]}: {fact} — {tail[code]}."
            if fid == "conflict_of_interest":
                ex += " " + KIN_NOTE
            out.append(_fd("agency", fid, code, _label(code), ex, evid, vm653.check_text(code, ev), STRENGTH.get(code, 5)))
    if f.reg and out:       # qo'llab-quvvatlovchi dalil: faqat boshqa topilma bo'lganda
        W, R = _wr(f)
        for code, txt in (("reg_within_30d", f"g'olib «{W}» va 2-o'rindagi «{R}» bir-biridan 30 kun ichida ro'yxatdan o'tgan"),
                          ("new_winner", f"g'olib «{W}» tenderdan 180 kundan kam vaqt oldin ochilgan")):
            if code in f.reg["fields"]:
                out.append(_fd("agency", "corruption_risk", code, _label(code),
                               f"Korrupsiyaviy xavflarni tahlil qilish vakolatingizga taalluqli (qo'shimcha dalil): {txt} — "
                               f"'tender uchun' ochilgan firmalar belgisi bo'lishi mumkin.",
                               [f"Reestr: {_label(code)}"],
                               "Firmalarning ro'yxatdan o'tish hujjatlari va ta'sischilarini reestrdan solishtiring.",
                               STRENGTH[code]))
    return out


# ====================================================================== antimonopoly
def _am(f: _Facts, code, n, indirect, fact, evid, check, w, clause=None):
    title_n = _ind_title(n) if n else None
    head = (f"VM-653 2-ilovaning {n}-bandi («{title_n}») buzilishi ehtimoli" if n else
            f"VM-653 {clause or '2-nizom 17-band d'} (kelishuv alomati) bo'yicha ehtimol")
    ex = f"{head}{' (bilvosita belgi)' if indirect else ''}: {fact}" + ("" if fact.endswith(".") else ".")
    fid = IND_FUNC.get(n, "anticompetitive_agreement")
    return _fd("antimonopoly", fid, code, (f"№{n}: " if n else "") + _label(code), ex, evid, check,
               w / 2 if indirect else w, indicator=n)


AM_TAIL = {9: "boshqa ishtirokchining g'olib bo'lishi uchun 'qopqoq' taklif berilgan bo'lishi mumkin",
           24: "takliflar bitta joyda tayyorlangan bo'lishi mumkin", 22: "takliflarni bitta shaxs topshirgan bo'lishi mumkin",
           25: "kelishilgan holda g'olibni almashtirish belgisi", 8: "ishtirokchi va buyurtmachi/komissiya o'rtasida affillanganlik belgisi",
           23: "buyurtmachi va ishtirokchi bog'liq bo'lishi mumkin", 7: "ishtirokchilar soni cheklangan bo'lishi mumkin",
           11: "avtomatik baholashga noto'g'ri ma'lumot kiritilgan bo'lishi mumkin",
           5: "takliflar hujjatlarga zid baholangan bo'lishi mumkin", 10: "raqobatli usuldan qochish uchun xarid bo'lingan bo'lishi mumkin"}


def _antimonopoly(f: _Facts):
    out = []
    for code, (ev, expl) in f.sig.items():
        if code == "registry_link":
            continue                                 # reestr maydonlari bo'yicha alohida (quyida)
        fact, evid = _sig_fact(code, ev, expl, f)
        chk = vm653.check_text(code, ev)
        w = STRENGTH.get(code, 5)
        nums = vm653.SIGNAL_MAP.get(code, [])
        for n in nums:
            tail = AM_TAIL.get(n)
            out.append(_am(f, code, n, (code, n) in vm653.INDIRECT, fact + (f" — {tail}" if tail else ""), evid, chk, w))
        if not nums and code in vm653.CLAUSES:
            out.append(_am(f, code, None, False, fact + " — kelishilgan holda g'oliblarni navbatlash belgisi", evid, chk, w,
                           clause=vm653.CLAUSES[code][0]["clause"]))
    if f.reg:
        W, R = _wr(f)
        by_ind = defaultdict(list)
        for x in f.reg["fields"]:
            if x in REG_IND:
                by_ind[REG_IND[x]].append(x)
        for (n, indirect), fields in sorted(by_ind.items()):
            txt = ", ".join(FIELD_TXT[x] for x in fields)
            out.append(_am(f, fields[0], n, indirect,
                           f"g'olib «{W}» va 2-o'rindagi «{R}» firmalarining {txt} — affillangan ishtirokchilar bitta lotda "
                           f"raqobatlashgandek ko'ringan bo'lishi mumkin. {KIN_NOTE}",
                           _reg_evidence(f, fields), _check_reg(fields), max(STRENGTH[x] for x in fields)))
    if f.brand:
        out.append(_am(f, "brand_in_title", 1, False,
                       f"lot nomida «{', '.join(f.brand)}» brendi ko'rsatilgan, «yoki ekvivalent» iborasi yo'q — boshqa "
                       f"ishlab chiqaruvchilarning tovarlari chetlatilgan bo'lishi mumkin",
                       [f"Lot nomi: «{_cut(f.row['title'], 160)}»"], vm653.CHECK_GENERIC["brand_in_title"],
                       STRENGTH["brand_in_title"]))
    if f.bids and f.bids["dq"] >= 2:
        b, q = _disq_text(f)
        out.append(_am(f, "mass_disqualification", 6, False,
                       f"bayonnomada {b['n']} ishtirokchidan {b['dq']} tasi chetlatilgan (sabab: «{q}») — hujjatlar asossiz "
                       f"qabul qilinmagan yoki ishtirokchilar asossiz chetlatilgan (5-band) bo'lishi mumkin",
                       [f"Chetlatilgan: {b['dq']} / {b['n']}"] + [f"Sabab: «{_cut(x, 140)}»" for x in b["reasons"][:2]],
                       vm653.CHECK_GENERIC["mass_disqualification"],
                       STRENGTH["mass_disqualification"] + (5 if b["dq"] >= 3 else 0)))
    if _int(f.row["n_participants"]) == 1:
        out.append(_am(f, "single_bidder", 7, False,
                       "lotda faqat bitta ishtirokchi qatnashgan — e'lon shartlari boshqa ishtirokchilarni to'sib qo'ygan "
                       "bo'lishi mumkin", ["Ishtirokchilar soni: 1"], vm653.CHECK_GENERIC["low_comp_no_drop"],
                       STRENGTH["single_bidder"]))
    return out


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


# ====================================================================== commission
def _commission(f: _Facts):
    out = []

    def add(aspect, code, lead, fact, evid, check, w, indicator=None):
        ex = f"{lead}: {fact}" + ("" if fact.endswith(".") else ".")
        out.append(_fd("commission", aspect, code, _label(code), ex, evid, check, w, indicator=indicator, aspect=aspect))

    T, A, K = "Talablar bo'yicha", "Affillanganlik bo'yicha", "Manfaatlar to'qnashuvi bo'yicha"
    # --- requirements
    if f.brand:
        add("requirements", "brand_in_title", T,
            f"lot nomida «{', '.join(f.brand)}» brendi ko'rsatilgan va «yoki ekvivalent» iborasi yo'q — bu boshqa ishlab "
            f"chiqaruvchilarni chetlatib, raqobatni cheklashi mumkin (VM-653, 1-indikator)",
            [f"Lot nomi: «{_cut(f.row['title'], 160)}»"],
            "E'lon va texnik topshiriqqa «yoki ekvivalent» iborasini qo'shing yoki brendni ko'rsatish asosini (mavjud "
            "uskunaga moslik) hujjatlashtiring.", STRENGTH["brand_in_title"], 1)
    if f.bids and f.bids["dq"] >= 2:
        b, q = _disq_text(f)
        add("requirements", "mass_disqualification", T,
            f"{b['n']} ishtirokchidan {b['dq']} tasi talablarga mos emas deb chetlatilgan (sabab: «{q}») — talablar "
            f"ortiqcha qattiq yoki noaniq yozilgan bo'lishi ehtimoli bor (VM-653, 6-indikator)",
            [f"Chetlatilgan: {b['dq']} / {b['n']}"] + [f"Sabab: «{_cut(x, 140)}»" for x in b["reasons"][:2]],
            vm653.CHECK_GENERIC["mass_disqualification"], STRENGTH["mass_disqualification"] + (5 if b["dq"] >= 3 else 0), 6)
    if "tech_decided" in f.sig:
        ev, expl = f.sig["tech_decided"]
        fact, evid = _sig_fact("tech_decided", ev, expl, f)
        add("requirements", "tech_decided", T, fact + " — baholash mezonlari raqobatni cheklashi ehtimoli bor", evid,
            vm653.check_text("tech_decided", ev), STRENGTH["tech_decided"], 5)
    if _int(f.row["n_participants"]) == 1:
        add("requirements", "single_bidder", T,
            "lotda faqat bitta ishtirokchi qatnashgan — e'lon shartlari (malaka, muddat, hajm) boshqa ishtirokchilarni "
            "to'sib qo'ygan bo'lishi ehtimoli bor", ["Ishtirokchilar soni: 1"], vm653.CHECK_GENERIC["low_comp_no_drop"],
            STRENGTH["single_bidder"], 7)
    elif "low_comp_no_drop" in f.sig:
        ev, expl = f.sig["low_comp_no_drop"]
        fact, evid = _sig_fact("low_comp_no_drop", ev, expl, f)
        add("requirements", "low_comp_no_drop", T, fact + " — talablar ishtirokchilar sonini cheklagan bo'lishi ehtimoli bor",
            evid, vm653.check_text("low_comp_no_drop", ev), STRENGTH["low_comp_no_drop"], 7)
    # --- affiliation
    for key, fields, w in _reg_groups(f):
        W, R = _wr(f)
        txt = ", ".join(FIELD_TXT[x] for x in fields)
        add("affiliation", fields[0], A,
            f"g'olib «{W}» va 2-o'rindagi «{R}» firmalarining {txt} — bitta shaxsga tegishli firmalar bitta lotda "
            f"qatnashgan bo'lishi ehtimoli bor; takliflarni ko'rib chiqishda bu holatni tekshiring. {KIN_NOTE}",
            _reg_evidence(f, fields), _check_reg(fields), w, REG_IND.get(fields[0], (8,))[0])
    tails = {"always_loser_pair": "firmalar kelishilgan holda qatnashgan bo'lishi ehtimoli bor",
             "perennial_runner_up": "bu firma 'qopqoq' ishtirokchi bo'lishi ehtimoli bor",
             "within_package_cover": "bu firma 'qopqoq' ishtirokchi bo'lishi ehtimoli bor",
             "near_simultaneous": "takliflarni bitta shaxs topshirgan bo'lishi ehtimoli bor",
             "price_clustering": "takliflar bitta joyda tayyorlangan bo'lishi ehtimoli bor",
             "decorative_bid": "bu taklif raqobat ko'rinishini yaratish uchun berilgan bo'lishi ehtimoli bor",
             "vat_anomaly": "taklif ma'lumotlari noto'g'ri yoki soxta bo'lishi ehtimoli bor"}
    for code, tail in tails.items():
        if code in f.sig:
            ev, expl = f.sig[code]
            fact, evid = _sig_fact(code, ev, expl, f)
            nums = vm653.SIGNAL_MAP.get(code) or [None]
            add("affiliation", code, A, f"{fact} — {tail}", evid, vm653.check_text(code, ev), STRENGTH.get(code, 5), nums[0])
    # --- conflict
    ctails = {"captured_customer": "tashkilotingiz mas'ullari va g'olib o'rtasida tanish-bilishchilik bo'lmasligini tekshiring",
              "nt_commission_concentration": "komissiya a'zolari va g'olib o'rtasida manfaatlar to'qnashuvi ehtimoli bor",
              "name_similarity": "tashkilotingiz va g'olib bog'liq bo'lishi ehtimoli bor",
              "nt_new_firm_winner": "yangi firmaning tajribasi va tashkilotingiz xodimlari bilan bog'liqligini tekshiring"}
    for code, tail in ctails.items():
        if code in f.sig:
            ev, expl = f.sig[code]
            fact, evid = _sig_fact(code, ev, expl, f)
            add("conflict", code, K, f"{fact} — {tail}. {KIN_NOTE}", evid, vm653.check_text(code, ev),
                STRENGTH.get(code, 5), 8)
    if f.rep and "captured_customer" not in f.sig:
        k, n = f.rep
        W = _firm(f.row["winner_masked"], f.row["winner_key"])
        add("conflict", "repeat_winner", K,
            f"«{W}» tashkilotingizning {n} ta lotidan {k} tasini ({_pct(k / n)}%) yutgan — komissiya a'zolari yoki "
            f"mas'ullar bilan tanish-bilishchilik yo'qligini tekshirishga arziydi. {KIN_NOTE}",
            [f"G'alabalar: {k} / {n} lot (shu buyurtmachi, butun davr)"],
            "Komissiya a'zolaridan manfaatlar to'qnashuvi yo'qligi haqida deklaratsiya oling va shu firma bilan oldingi "
            "lotlarda raqobat bo'lganini (ishtirokchilar soni, narx pasayishi) solishtiring.", STRENGTH["repeat_winner"], 8)
    return out


FINDERS = {"agency": _agency, "antimonopoly": _antimonopoly, "commission": _commission}


@router.on_event("startup")
def _warm():
    """Indeksni fonda quradi (ishga tushishni to'xtatmaydi); birinchi so'rov tayyor bo'lmasa, qulf orqali kutadi."""
    def run():
        try:
            _index()
        except Exception:
            import logging
            logging.getLogger("uvicorn.error").exception("roles: indeks qurilmadi")
    threading.Thread(target=run, name="roles-warm", daemon=True).start()


# ====================================================================== endpointlar
def _who(who):
    if who not in ROLES:
        raise HTTPException(404, f"Rol topilmadi: {who}. Mavjud: {', '.join(ROLES)}")
    return who


def _function_list(who, entries):
    cnt = defaultdict(int)
    for e in entries:
        for fid in e["funcs"]:
            cnt[fid] += 1
    return [dict(f, n_lots=int(cnt.get(f["id"], 0))) for f in _mandate(who)["functions"]]


@router.get("/{who}/lots")
def role_lots(who: str, limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0),
              region: Optional[str] = None, q: Optional[str] = None, function: Optional[str] = None,
              customer: Optional[str] = None, indicator: Optional[int] = Query(None, ge=1, le=25),
              level: Optional[str] = Query(None, pattern="^(high|medium|low|all)$"), include_low: int = 0):
    _who(who)
    idx = _index()
    entries = idx[who]["entries"]
    m = _mandate(who)
    rows = entries
    if region:
        rg = region.strip().lower()
        rows = [e for e in rows if (e["region"] or "").lower() == rg or e["region_name"].lower() == rg]
    if customer and who == "commission":
        rows = [e for e in rows if e["ckey"] == customer]
    if q and q.strip():
        s = q.strip().lower()
        rows = [e for e in rows if s in e["s"]]
    if indicator and who == "antimonopoly":
        rows = [e for e in rows if any(x["indicator"] == indicator for x in e["item"]["findings"])]
    # Rang bo'yicha saralash (svetofor): inspektor avval qizil, keyin sariq, eng oxirida yashil lotlarni ko'radi.
    # level berilmasa birinchi bo'sh bo'lmagan daraja tanlanadi (odatda faqat qizillar); "all" = hammasi.
    # include_low (eski parametr) = hammasi.
    fn_rows = [e for e in rows if function in e["funcs"]] if function else rows
    levels = {k: 0 for k in LEVELS}
    archive = {k: 0 for k in LEVELS}
    for e in fn_rows:
        lv = e["item"]["level"]
        levels[lv] += 1
        archive[lv] += e["item"]["archive"]
    if not level:
        level = "all" if include_low else next((k for k in LEVELS if levels[k]), "high")
    if level != "all":
        rows = [e for e in rows if e["item"]["level"] == level]
    functions = _function_list(who, rows)
    if function:
        rows = [e for e in rows if function in e["funcs"]]
    items = []
    for e in rows[offset: offset + limit]:
        it = e["item"]
        if function:
            it = dict(it, findings=[x for x in it["findings"] if x["function_id"] == function])
        if indicator and who == "antimonopoly":   # so'ralgan band birinchi ko'rinsin
            it = dict(it, findings=sorted(it["findings"], key=lambda x: x["indicator"] != indicator))
        items.append(it)
    st = _store()
    return dict(role=who, body=dict(name=m["name"], short=m["short"], legal_basis=m["legal_basis"]),
                functions=functions, total=len(rows), hidden_low=0, level=level, levels=levels,
                levels_archive=archive,
                data_as_of=str((st.meta or {}).get("data_as_of") or "")[:10],
                disclaimer=DISCLAIMER, items=items)


@router.get("/commission/customers")
def commission_customers(q: Optional[str] = None, limit: int = Query(20, ge=1, le=200)):
    cs = _index()["customers"]
    if q and q.strip():
        s = q.strip().lower()
        cs = [c for c in cs if s in str(c["name"]).lower() or s in str(c["key"]).lower()]
    return cs[:limit]


@router.get("/antimonopoly/indicators")
def antimonopoly_indicators():
    idx = _index()
    n_lots = defaultdict(set)
    for e in idx["antimonopoly"]["entries"]:
        for x in e["item"]["findings"]:
            if x["indicator"]:
                n_lots[x["indicator"]].add(e["item"]["lot_id"])
    st_map = {"to'liq": "to'liq", "qisman": "qisman", "integratsiya kerak": "integratsiya", "qamrab olinmagan": "yo'q"}
    reg_codes = defaultdict(list)
    for fld, (n, _) in REG_IND.items():
        reg_codes[n].append(fld)
    out = []
    for n in sorted(vm653.INDICATORS):
        status, note = vm653.COVERAGE.get(n, ("qamrab olinmagan", ""))
        codes = [c for c, ns in vm653.SIGNAL_MAP.items() if n in ns and c != "registry_link"] + reg_codes.get(n, [])
        if n == 7:
            codes.append("single_bidder")
        out.append(dict(n=n, title=_ind_title(n), status=st_map.get(status, status), signals=codes,
                        n_lots=len(n_lots.get(n, ())), function_id=IND_FUNC.get(n), note=note))
    return out


@router.get("/{who}/lots/{lot_id}")
def role_lot(who: str, lot_id: str):
    _who(who)
    e = _index()[who]["by_id"].get(lot_id)
    if e is None:
        raise HTTPException(404, f"Bu lot uchun {who} vakolatiga oid topilma yo'q: {lot_id}")
    return e["item"]
