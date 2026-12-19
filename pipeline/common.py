"""Umumiy yordamchilar: yo'llar, nom normallashtirish, maskalash, viloyat kodlari, signal katalogi."""
from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]          # C:\Hakatonlar\Tender
RAW_DEALS = ROOT / "data" / "raw" / "etender_deals.csv"
PROC = ROOT / "data" / "processed"
EXT_DEMO = ROOT / "external" / "risk" / "data" / "demo"
OUT = ROOT / "app" / "data"

REFUSED_SUPPLIER = "Етказиб берувчи томонидан рад етилган"
PRECONTRACT = "Баённома шакллантирилган"
STATUS_UZ = {
    "Ғолиб томонидан қабул қилинган (Амалга ошган)": "G'olib qabul qilgan",
    "Шартнома бекор қилинган": "Shartnoma bekor qilingan",
    "Буюртмачи томонидан рад етилган": "Buyurtmachi rad etgan",
    REFUSED_SUPPLIER: "Yetkazib beruvchi rad etgan",
    "Бажарилган": "Bajarilgan",
    PRECONTRACT: "Bayonnoma shakllantirilgan (shartnomadan oldin)",
}
# Taxminiy kurs: faqat summalarni bitta valyutada solishtirish uchun (02_network.py bilan bir xil).
RATE = {"Сум": 1.0, "Доллар": 12_000.0, "Евро": 13_500.0, "Рубль": 150.0, "Юань": 1_650.0}

REGION_CODES = {
    "Andijon": "UZ-AN", "Buxoro": "UZ-BU", "Farg'ona": "UZ-FA", "Jizzax": "UZ-JI", "Namangan": "UZ-NG",
    "Navoiy": "UZ-NW", "Qashqadaryo": "UZ-QA", "Qoraqalpog'iston": "UZ-QR", "Samarqand": "UZ-SA",
    "Sirdaryo": "UZ-SI", "Surxondaryo": "UZ-SU", "Toshkent shahri": "UZ-TK", "Toshkent viloyati": "UZ-TO",
    "Xorazm": "UZ-XO",
}
CODE_NAMES = {v: k for k, v in REGION_CODES.items()}

# ------------------------------------------------------------------ signal katalogi
# roles: "both" = inspektor va komissiya; "inspector" = faqat inspektor.
# needs: "protocol" = faqat bayonnomasi bor lotlarda hisoblanadi; "deals" = barcha lotlarda.
SIGNALS = {
    "perennial_runner_up": dict(family="ishtirok", label="Doim 2-o'rinda", weight=25, roles="both", needs="protocol",
                                definition="Firma kamida 2 ta oldingi alohida xaridda (buyurtmachi x topshirish oynasi +-3 kun) qatnashib, lot darajasida kutilganidan ancha kam yutgan: beta-binomial test (xarid ichidagi bog'liqlik rho=0.3, p = 1/ishtirokchilar), lotdagi firmalar soni bo'yicha Holm tuzatishi bilan < 0.05, kamida 2 zahira; yoki aniq qoida: >= 10 oldingi lot, 0 g'alaba, >= 80% zahira va >= 2 alohida xarid."),
    "always_loser_pair": dict(family="ishtirok", label="Doim yutqazadigan juftlik", weight=20, roles="both", needs="protocol",
                              definition="Ikki firma kamida 2 ta oldingi alohida xaridda birga qatnashgan; biri lot darajasida kutilganidan ancha kam yutgan (beta-binomial, yutqazuvchi tanlangani uchun p x 2, < 0.05), sherigi lotlarning kamida yarmini yutgan; yoki >= 10 birga lot, 0 g'alaba va >= 2 xarid."),
    "refusal_chain": dict(family="ishtirok", label="Rad etish zanjiri", weight=10, roles="inspector", needs="deals",
                          definition="G'olib rad etib, lot boshqa firmaga o'tgan va u shartnomani QABUL QILGAN (yoki kutilmoqda); juftlik oxirgi 12 oyda alohida xaridlarda takrorlangan / ikki tomonlama / halqada. Vaqt = rad etilgan bitim vaqti. Firmaning oldingi nomlari ko'rsatiladi."),
    "decorative_bid": dict(family="narx", label="Bezak taklif", weight=0, roles="both", needs="protocol",
                           definition="KONTEKST: firma SHU lotda boshlang'ich narxning >=99% ini taklif qilgan, g'olib emas, va oxirgi 12 oyda >=2 alohida xaridda ham g'olib >=5% tushirganda >=99% bilan qatnashgan. Placeboda shovqindan ajralmagani uchun ballga kirmaydi (og'irlik 0)."),
    "rotation": dict(family="ishtirok", label="Navbat bilan yutish", weight=12, roles="inspector", needs="deals",
                     definition="Buyurtmachi x soha bo'yicha oldingi alohida xarid kunlarida 2-4 firma navbatma-navbat yutgan (qamrov >=60%, tekislik >=0.85, permutatsiya p<=0.1), ular bayonnomada bir-biriga qarshi taklif bergan va shu lot g'olibi ular orasida."),
    "price_clustering": dict(family="narx", label="Narxlar to'planishi", weight=10, roles="both", needs="protocol",
                             definition=">= 3 malakali taklifda chegirmalar (1 - taklif/start, QQS bilan) bir-biriga juda yaqin (CV <= 0.10) va eng arzon ajralib turadi (RD >= 1.0; CV va RD bir xil asosda — QQS bilan). Hamma takliflar teng yoki o'rtacha chegirma < 2% bo'lsa ishlatilmaydi; ball usulida g'olib eng arzon bo'lmasa ham ishlatilmaydi."),
    "captured_customer": dict(family="boglanish", label="Egallangan buyurtmachi", weight=3, roles="inspector", needs="deals",
                              definition="KONTEKST: buyurtmachining oldingi >= 10 alohida xarid kunining >= 50% ida shu g'olib yutgan; lot summasi >= 50 mln so'm; icppa bo'yicha g'olibning ENKT sinfi x viloyat bozorida oldingi 12 oyda >= 3 xil sotuvchi. Viloyat noma'lum, tartibga solinadigan yoki takroriy xizmat (laboratoriya, ovqatlanish, baholash) bo'lsa yonmaydi."),
    "near_simultaneous": dict(family="vaqt", label="Yaqin topshirish", weight=4, roles="both", needs="protocol",
                              definition="Ikki malakali, narxi bor taklif <= X daqiqa farq bilan topshirilgan (X kalibrlash davridagi tasodifiy lotlarning 5-persentili). Zaif belgi."),
    "low_comp_no_drop": dict(family="narx", label="Narx tushmagan savdo", weight=2, roles="inspector", needs="deals",
                             definition="KONTEKST: <=2 ishtirokchi va narx pasayishi <1%."),
    "name_similarity": dict(family="boglanish", label="Nom o'xshashligi", weight=0, roles="inspector", needs="deals",
                            definition="KONTEKST (ballga kirmaydi): buyurtmachi va g'olib nomida >=2 ta bir xil noyob so'z (viloyat va soha so'zlari hisobga olinmaydi)."),
    "vat_anomaly": dict(family="narx", label="QQS anomaliyasi", weight=8, roles="both", needs="protocol",
                        definition="Taklifda QQS / sof narx nisbati 0 dan katta va 0.01 dan kichik. Kiritish xatolari (QQS = 1, 3, 12, 12000) chiqariladi. Bir lotda >= 2 taklifda AYNAN bir xil g'ayrioddiy QQS summasi bo'lsa alohida aytiladi."),
    "tech_decided": dict(family="ishtirok", label="Texnik ball hal qildi", weight=3, roles="inspector", needs="protocol",
                         definition="KONTEKST: ball usulidagi lotda g'olib eng arzon emas (QQS bilan taqqoslanadi) va ekspert mezonlardagi ball ulushi >=0.30 yuqori; shu buyurtmachida >=2 alohida xaridda takrorlangan."),
    "info_leak": dict(family="vaqt", label="Ma'lumot sizishi belgisi", weight=5, roles="inspector", needs="protocol",
                      definition="G'olib eng arzon, oxirgi bo'lib topshirgan va 2-taklifdan 0 dan katta, lekin < 0.5% past; kamida bitta taklif boshlang'ich narxning 99% idan past (narx shipi artefakti chiqariladi); shu buyurtmachida >= 2 alohida xaridda takrorlangan. Zaif belgi."),
    "within_package_cover": dict(family="ishtirok", label="Paket ichidagi qopqoq", weight=10, roles="both", needs="protocol",
                                 definition="Bitta xarid (topshirish oynasi +-3 kun) ichida shu paytgacha chiqqan >= 5 lotda zahira g'olib hamisha bir firma va u boshlang'ich narxning >= 99% ini taklif qilgan. Tarixsiz, faqat shu xarid ichidagi naqsh."),
    # Bog'liqlik (reestr) faqat inspektor: komissiya a'zosiga affillanganlik matni ko'rsatilmaydi.
    "registry_link": dict(family="boglanish", label="Reestr bog'lanishi (g'olib-zahira)", weight=30, roles="inspector",
                          needs="registry", source="orginfo.uz",
                          definition="G'olib va zahira g'olib reestrda bog'liq: umumiy ta'sischi, bir rahbar, biri rahbar boshqasida ta'sischi, uchinchi firma orqali zanjir, bir manzil, telefon yoki email (orginfo.uz ochiq sahifalari). Affillangan firmalarning bitta lotda qatnashishi qonun bilan taqiqlangan. Hozircha faqat tekshirilgan namunadagi lotlarda."),
    "lot_splitting": dict(family="narx", label="Xaridni bo'lish", weight=10, roles="inspector", needs="deals",
                          definition="Bir buyurtmachi + bir g'olib + bir soha (ENKT o'rniga) 30 kun ichida >=2 lot; har biri 25 000 BHM chegarasidan 2% gacha past, yig'indisi chegaradan yuqori."),
    # NeoTech v2 (Risk) dan import: ular tomonida faqat oldingi ma'lumotdan hisoblangan; B yo'nalish -> faqat inspektor.
    "nt_commission_concentration": dict(family="boglanish", label="Komissiya konsentratsiyasi (NeoTech v2)", weight=10,
                                        roles="inspector", needs="protocol", source="NeoTech v2",
                                        definition="Shu tarkibdagi komissiyaning oldingi savdolarining yarmidan ko'pini o'sha firma yutgan (NeoTech v2, faqat oldingi ma'lumot; komissiya a'zolari ismlari ishlatilmaydi)."),
    "nt_new_firm_winner": dict(family="boglanish", label="Yangi firma g'olib (NeoTech v2)", weight=3, roles="inspector",
                               needs="deals", source="NeoTech v2",
                               definition="G'olib firma tenderdan 6 oydan kam vaqt oldin ro'yxatdan o'tgan (NeoTech v2, orginfo.uz reyestri)."),
}
FAMILIES = ["narx", "ishtirok", "vaqt", "boglanish"]

# Kuchli bog'liq signallar guruhi: ball = har guruhda eng katta og'irlik + qolganlarining 25% i (bir fakt ikki marta
# sanalmasin). KONTEKST signallar yolg'iz o'zi kuzatuv/navbatga kiritmaydi.
SIGNAL_GROUPS = {
    "soxta_raqib": ["perennial_runner_up", "always_loser_pair", "nt_commission_concentration", "within_package_cover",
                    "decorative_bid"],
    "bir_qol": ["near_simultaneous", "info_leak", "vat_anomaly", "price_clustering"],
    "uzatish": ["refusal_chain"],
    "navbat": ["rotation"],
    "bolish": ["lot_splitting"],
    "reestr": ["registry_link"],
    "kontekst": ["captured_customer", "low_comp_no_drop", "tech_decided", "nt_new_firm_winner", "name_similarity"],
}
CODE_GROUP = {c_: g_ for g_, cs in SIGNAL_GROUPS.items() for c_ in cs}
CONTEXT_CODES = {"captured_customer", "low_comp_no_drop", "tech_decided", "nt_new_firm_winner", "name_similarity",
                 "decorative_bid"}
GROUP_REST_SHARE = 0.25
COMMISSION_CODES = {c for c, s in SIGNALS.items() if s["roles"] == "both"}

# ------------------------------------------------------------------ nomlar
LEGAL_PHRASES = [
    r"MAS ?ULIYATI CHEKLANGAN JAMIYATI", r"MASULIYATI CHEKLANGAN JAMIYATI", r"XUSUSIY KORXONA(SI)?",
    r"ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ", r"МАСЪУЛИЯТИ ЧЕКЛАНГАН ЖАМИЯТИ", r"MAS ULIYATI CHEKLANGAN JAMIYAT",
    r"ХУСУСИЙ КОРХОНА(СИ)?", r"ЧАСТНОЕ ПРЕДПРИЯТИЕ",
]
LEGAL_TOKENS = {"MCHJ", "МЧЖ", "ООО", "OOO", "LLC", "XK", "ХК", "QK", "ҚК", "AJ", "АЖ", "AO", "АО", "MCHJ.",
                "LTD", "CO", "MChJ", "ЧП", "OAJ", "ОАЖ", "UK", "УК", "XF", "ХФ", "DUK", "ДУК"}
_PH = re.compile("|".join(LEGAL_PHRASES))


def norm_name(name) -> str:
    s = str(name or "").upper()
    s = re.sub(r"[\"'`‘’ʻʼ«»“”]", "", s)
    s = re.sub(r"[^0-9A-ZА-ЯЁЎҚҒҲ]+", " ", s)
    s2 = _PH.sub(" ", s)
    toks = [t for t in s2.split() if t not in LEGAL_TOKENS]
    out = " ".join(toks).strip()
    return out or s.strip()


# Yakka tadbirkor / xususiy korxona (egasi bitta jismoniy shaxs): YTT, YaTT/YATT (IGNORECASE), ЯТТ, XK, ЧП, ИП.
# "ЧП ..." (частный предприниматель / частное предприятие) ham egasi ismi bilan keladi: doim taxallus (egasi qarori).
_IND = re.compile(r"^\s*[\"'«]*\s*(YTT|ЯТТ|YATT|ЯККА ТАРТИБДАГИ|YAKKA TARTIBDAGI|XK|ХК|ЧП|ИП(?!\s*[\"'«]*\s*(ООО|OOO|АО|AO|MCHJ|МЧЖ|LLC|ЧП|СП|\"|«)))\b",
                  re.IGNORECASE)


def is_individual(name) -> bool:
    return bool(_IND.match(str(name or "")))


def _load_salt():
    """Taxallus tuzi: RISK_MASK_SALT muhit o'zgaruvchisi yoki app/data/.mask_salt (birinchi ishga tushishda tasodifiy
    yaratiladi, repoga qo'shilmaydi). Qattiq yozilgan tuz yo'q, shuning uchun taxalluslarni qayta tiklab bo'lmaydi."""
    env = os.environ.get("RISK_MASK_SALT")
    if env:
        return env
    f = OUT / ".mask_salt"
    if f.exists():
        return f.read_text(encoding="utf-8").strip()
    import secrets
    OUT.mkdir(parents=True, exist_ok=True)
    val = secrets.token_hex(32)
    f.write_text(val, encoding="utf-8")
    gi = OUT / ".gitignore"
    if not gi.exists() or ".mask_salt" not in gi.read_text(encoding="utf-8"):
        with open(gi, "a", encoding="utf-8") as fh:
            fh.write(".mask_salt\nstate.json\n")
    return val


SALT = _load_salt()


def pseudonym(key: str) -> str:
    return "YTT-" + hashlib.sha256((SALT + str(key)).encode("utf-8")).hexdigest()[:6].upper()


PREMASKED = re.compile(r"^YTT-[0-9A-Fa-f]{6}$")


def mask_name(name, key=None) -> str:
    if PREMASKED.match(str(name or "").strip()):      # manbaning o'zida taxallus qilingan (Risk demo)
        return str(name).strip().upper()
    if is_individual(name):
        return pseudonym(key if key is not None else norm_name(name))
    return str(name or "").strip()


def stir_str(x) -> str | None:
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return None
    s = str(x).strip()
    s = re.sub(r"\.0$", "", s)
    if not s or s.lower() == "nan" or not s.isdigit() or int(s) == 0:
        return None
    return s


class FirmResolver:
    """Firma kaliti: STIR (agar ma'lum bo'lsa, shu nom bo'yicha boshqa manbadan ham) aks holda normallashgan nom."""

    def __init__(self):
        self.name2stir: dict[str, str] = {}

    def learn(self, names, stirs):
        tmp = pd.DataFrame({"n": [norm_name(x) for x in names], "s": [stir_str(x) for x in stirs]}).dropna()
        if len(tmp):
            m = tmp.groupby("n").s.agg(lambda s: s.value_counts().index[0])
            for k, v in m.items():
                self.name2stir.setdefault(k, v)

    def key(self, name, stir=None) -> str:
        s = stir_str(stir)
        if s:
            return "S:" + s
        n = norm_name(name)
        if n in self.name2stir:
            return "S:" + self.name2stir[n]
        return "N:" + n


def prior_counts(ev_key, ev_t, q_key, q_t) -> np.ndarray:
    """Har bir so'rov uchun: shu kalitli va vaqti q_t dan QAT'IY oldin bo'lgan hodisalar soni."""
    ev_key = np.asarray(ev_key, dtype=object)
    q_key = np.asarray(q_key, dtype=object)
    ev_t = np.asarray(ev_t, dtype="int64")
    q_t = np.asarray(q_t, dtype="int64")
    keys = pd.Index(pd.unique(np.concatenate([ev_key, q_key])))
    ek = keys.get_indexer(ev_key).astype(np.int64)
    qk = keys.get_indexer(q_key).astype(np.int64)
    times = np.unique(np.concatenate([ev_t, q_t]))
    M = len(times) + 1
    comp = np.sort(ek * M + np.searchsorted(times, ev_t))
    qv = qk * M + np.searchsorted(times, q_t)
    return np.searchsorted(comp, qv, "left") - np.searchsorted(comp, qk * M, "left")


APPRAISAL_RX = r"baholash|baxolash|оценк|баҳолаш|бахолаш|bahola"
RECURRING_MAX_SOM = 50_000_000


def aggregate_raw(S, wmap, exclude=None):
    """Guruh bo'yicha jamlash: har guruhda eng katta og'irlik + qolganlarining GROUP_REST_SHARE ulushi.
    Qaytaradi: lot_id -> xom ball (float)."""
    x = S[["lot_id", "code"]].drop_duplicates()
    if exclude:
        x = x[~x.code.isin(exclude)]
    x = x.assign(w=x.code.map(wmap).fillna(0.0), grp=x.code.map(CODE_GROUP).fillna("boshqa"))
    x = x.sort_values(["lot_id", "grp", "w"], ascending=[True, True, False])
    x["first"] = ~x.duplicated(["lot_id", "grp"])
    x["part"] = np.where(x["first"], x.w, x.w * GROUP_REST_SHARE)
    return x.groupby("lot_id").part.sum()
