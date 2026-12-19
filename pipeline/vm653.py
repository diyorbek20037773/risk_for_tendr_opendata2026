"""VM 653-son qarori (01.12.2026), 2-nizom ilovasi: 25 ta raqobatga qarshi xavf indikatori va bizning signallar.

Manba: Risk jamoasining ochiq (MIT) hujjati external/risk-latest/docs/vm653_mapping.md. U qaror matnining skaner
nusxasiga asoslangan, iqtiboslar mazmunan berilgan. Qamrov holati BIZNING signallar to'plami uchun alohida va halol
baholangan: Risk ilovasining baholari ko'chirilmagan.
"""

CITATION = ("VM 653-son qaror, 01.12.2026; 5-band: sun'iy intellekt asosida avtomatik tahlil qiluvchi modullarni "
            "ishlab chiqish va joriy etish; raqobatga qarshi kelishuvlarni Raqobat qo'mitasi baholaydi va ularni "
            "avtomatlashtirilgan tahlillar orqali aniqlashi mumkin (2-nizom 7, 10, 11-bandlar).")
SOURCE_NOTE = "manba: qaror matni (skaner); iqtiboslar mazmunan, lex.uz havolasi hali tekshirilmagan"

INDICATORS = {
    1: "Hujjatlarda aniq ishlab chiqaruvchini ko'rsatish",
    2: "Tovar ko'rsatkichlarini bitta ishlab chiqaruvchiga moslash",
    3: "Asossiz, raqobatni cheklovchi talablar qo'yish",
    4: "Noto'g'ri ma'lumot tarqatish yoki ma'lumotni cheklash",
    5: "Takliflarni hujjatlarga zid baholash, asossiz chetlatish",
    6: "Hujjatlarni qabul qilishni asossiz rad etish",
    7: "Ishtirokchilar sonini asossiz cheklash",
    8: "Manfaatlar to'qnashuvi, affillanganlik",
    9: "Boshqa ishtirokchining g'olib bo'lishi uchun shart-sharoit yaratish maqsadida taklif berish",
    10: "Raqobatli usul o'rniga to'g'ridan-to'g'ri shartnoma tuzish",
    11: "Soxtalashtirilgan taklif, avtomatik baholashga noto'g'ri ma'lumot kiritish",
    12: "Bir necha tovarni bitta lot yoki ofertaga joylash",
    13: "Tovar tasnifi uning nomiga mos kelmasligi",
    14: "Mahalliy ishlab chiqaruvchi sahifasida boshqa ishtirokchi",
    15: "Insofsiz ijrochilar reyestridagi ishtirokchi",
    16: "Soliq qarzi yoki sud qarori bo'yicha bajarilmagan majburiyat",
    17: "To'lovga qobiliyatsizlik (bankrotlik)",
    18: "Litsenziya yoki sertifikatsiz ishtirokchi",
    19: "Ajratilgan mablag'dan ortiq xarid",
    20: "Ishtirokchilarning bir-biridan subsidiya yoki moliyaviy yordam olgani",
    21: "Turli manzildagi ishtirokchilar bitta manzil yoki bitta IP'dan hujjat topshirgan",
    22: "Affillanmagan ishtirokchilarning takliflari bitta shaxs tomonidan berilgan",
    23: "Buyurtmachi va ishtirokchining yuridik manzili, telefoni yoki emaili bir xil",
    24: "Taklif hujjatlarini tayyorlashdagi bir xillik",
    25: "G'olibning taklif akseptini yoki shartnomani asossiz rad etishi",
}

# Bizning signal -> indikator(lar). Har biri hujjatdagi jadvalga qarab tekshirildi. "indirect" = bilvosita (zaif) proksi.
SIGNAL_MAP = {
    "perennial_runner_up": [9],
    "always_loser_pair": [9],
    "decorative_bid": [9],
    "price_clustering": [9, 24],          # 24: hujjatda "bir xil ... jami narx" shu indikator ostida
    "rotation": [],                        # 2-nizom 17-band "d" (CLAUSES): g'oliblar ketma-ketligi
    "refusal_chain": [25],
    "captured_customer": [8],
    "name_similarity": [8, 23],
    "near_simultaneous": [22],
    "low_comp_no_drop": [7],
    "vat_anomaly": [11],
    "nt_commission_concentration": [8],
    "nt_new_firm_winner": [8],
    "tech_decided": [5],
    "within_package_cover": [9],
    "registry_link": [8, 21],
    "info_leak": [9],
    "lot_splitting": [10],
    # Runtime indikatorlar (api/roles.py xotirada hisoblaydi, parquet fayllar o'zgarmaydi):
    "brand_in_title": [1],                 # lot nomida brend/ishlab chiqaruvchi, "ekvivalent"siz
    "mass_disqualification": [6],          # bayonnomada >=2 ishtirokchi chetlatilgan (5-band bilan ham bog'liq)
}
INDIRECT = {("info_leak", 9), ("lot_splitting", 10), ("near_simultaneous", 22), ("name_similarity", 23), ("price_clustering", 24), ("captured_customer", 8),
            ("name_similarity", 8)}
CLAUSES = {
    "info_leak": [dict(no=None, clause="2-nizom 17-band d",
                       title_uz="Kelishuv alomati: takliflarning narx bo'yicha o'zgarishi va baholash natijalari")],
    "rotation": [dict(no=None, clause="2-nizom 17-band d",
                      title_uz="Kelishuv alomati: g'oliblarning hududlar, sohalar, buyurtmachilar kesimidagi "
                               "ketma-ketligi")],
}
CONNECTOR_REFS = [21, 22, 23]

# Qamrov: bizning signallar to'plami bo'yicha halol baho
COVERAGE = {
    1: ("qisman", "Lot nomida brend yoki ishlab chiqaruvchi nomi ('ekvivalent'siz) qidiriladi; ta'mir, ehtiyot qism, "
                  "xizmat va mavjud uskunaga moslik kontekstlari chiqarib tashlanadi. Texnik topshiriq matni tahlil qilinmaydi."),
    2: ("integratsiya kerak", "Texnik topshiriq hujjatlari kerak."),
    3: ("qamrab olinmagan", "Malaka talablari ma'lumotda yo'q."),
    4: ("qamrab olinmagan", "Ochiq ma'lumotdan aniqlab bo'lmaydi."),
    5: ("qisman", "'Texnik ball hal qildi': g'olib eng arzon emas, ekspert ballari ustunlik bergan va takrorlangan (faqat NeoTech bayonnomalarida mezon ballari bor)."),
    6: ("qisman", "Bayonnomada kamida 2 ishtirokchi chetlatilgan lotlar, chetlatish sababi bilan (faqat bayonnomasi bor "
                  "lotlar). Chetlatilganlarning narxi ma'lumotda yo'q, shuning uchun 'eng arzon taklif chetlatildi' tekshirilmaydi."),
    7: ("qisman", "Natija ko'rinadi (<=2 ishtirokchi, narx tushmagan), cheklash sababi emas."),
    8: ("qisman", "Reestr bog'lanishi (umumiy ta'sischi/rahbar, orginfo.uz, hozircha namunada) va bilvosita belgilar: buyurtmachi ulushi, nom o'xshashligi; NeoTech v2 dan komissiya konsentratsiyasi va "
                  "yangi firma g'olib (reyestr). Affillanganlik reyestrlari ulanmagan."),
    9: ("to'liq", "Soxta taklif naqshlari: bezak taklif, doim 2-o'rinda, doim yutqazadigan juftlik, narxlar "
                  "to'planishi. Bayonnoma signallari hozircha faqat 1 425 lotda."),
    10: ("qisman", "Bilvosita: 'xaridni bo'lish' (25 000 BHM chegarasidan qochish). To'g'ridan-to'g'ri shartnomalar ma'lumoti yig'ilmagan."),
    11: ("qisman", "Faqat QQS anomaliyasi (zaif belgi)."),
    12: ("qamrab olinmagan", "Tovar qatorlari soni tahlil qilinmaydi."),
    13: ("qamrab olinmagan", "Klassifikator kodi ma'lumotda yo'q."),
    14: ("qamrab olinmagan", "Mahalliy ishlab chiqaruvchi maydoni barcha lotlarda bo'sh (False): tekshirib bo'lmaydi."),
    15: ("integratsiya kerak", "Insofsiz ijrochilar reyestri kerak."),
    16: ("integratsiya kerak", "Soliq va MIB ma'lumotlari kerak."),
    17: ("integratsiya kerak", "Bankrotlik reyestri kerak."),
    18: ("integratsiya kerak", "Litsenziyalar reyestri kerak."),
    19: ("qamrab olinmagan", "Byudjet ma'lumoti yo'q."),
    20: ("integratsiya kerak", "E-faktura (Soliq qo'mitasi) ma'lumoti kerak."),
    21: ("qisman", "Reestr bog'lanishi: g'olib va zahira bir manzil/telefon (orginfo.uz, hozircha namunada). IP ma'lumoti UZEX'dan kerak."),
    22: ("qisman", "Yaqin topshirish vaqti zaif proksi; ERI imzolovchisi va IP UZEX'dan kerak."),
    23: ("qisman", "Nom o'xshashligi zaif proksi; manzil va telefon reyestrdan kerak."),
    24: ("qisman", "Narxlar to'planishi (CV/RD) hujjat bir xilligining bilvosita belgisi."),
    25: ("to'liq", "Rad etish -> zahira g'olib zanjirlari barcha bitimlarda hisoblanadi."),
}

CHECK_GENERIC = {
    "perennial_runner_up": "Zahira g'olib firmaning oldingi takliflarini va g'olib bilan bog'liqligini (ta'sischi, manzil) tekshiring.",
    "always_loser_pair": "Ikkala firmaning ta'sischilari va manzillarini reyestrdan solishtiring.",
    "refusal_chain": "Rad etgan va lotni olgan firmalarning ta'sischi, manzil va bank hisoblarini solishtiring, rad etish sababini so'rang.",
    "decorative_bid": "Firmaning oldingi 'bezak' takliflari qaysi g'oliblar foydasiga bo'lganini solishtiring.",
    "rotation": "Navbatlashgan firmalar o'rtasida umumiy ta'sischi yoki manzil bor-yo'qligini tekshiring.",
    "price_clustering": "Takliflar smetasi va hujjatlarini bir xillik (bir xil xato, format) uchun solishtiring.",
    "captured_customer": "Buyurtmachi mas'ullari va g'olib firma o'rtasida manfaatlar to'qnashuvi yo'qligini tekshiring.",
    "near_simultaneous": "Takliflar qaysi IP-manzil va ERI kalitidan yuborilganini UZEX'dan so'rang.",
    "low_comp_no_drop": "E'londa ishtirokchilar sonini cheklagan talablar (malaka, muddat) bor-yo'qligini tekshiring.",
    "name_similarity": "Buyurtmachi va g'olibning yuridik manzili, telefoni va rahbarlarini solishtiring.",
    "vat_anomaly": "Taklifdagi QQS summasini firmaning soliq rejimi bilan solishtiring (xato yoki soxta ma'lumot).",
    "nt_commission_concentration": "Komissiya a'zolari va g'olib o'rtasida manfaatlar to'qnashuvi yo'qligini tekshiring.",
    "nt_new_firm_winner": "Yangi ochilgan g'olibning tajribasi va buyurtmachi bilan bog'liqligini tekshiring.",
    "registry_link": "Reestrdagi bog'lanishni (ta'sischi, rahbar, manzil, telefon) rasmiy so'rov bilan tasdiqlang va firmalarning affillanganligini aniqlang.",
    "within_package_cover": "Zahira firmaning shu paketdagi barcha takliflari qanday tayyorlanganini va g'olib bilan bog'liqligini (ta'sischi, manzil) tekshiring.",
    "tech_decided": "Ekspert mezonlari bo'yicha ballar asosini va baholagan a'zolar izohlarini bayonnomadan solishtiring.",
    "info_leak": "Takliflar ochilishidan oldin boshqa takliflarga kim kirish huquqiga ega bo'lganini va g'olib oxirgi taklifini qaysi IP'dan yuborganini UZEX'dan so'rang.",
    "lot_splitting": "Lotlar bitta ehtiyojga tegishli-yo'qligini va nega bo'lib e'lon qilinganini buyurtmachidan so'rang.",
    "brand_in_title": "Texnik topshiriqda 'yoki ekvivalent' iborasi bor-yo'qligini va brendni ko'rsatish asosini (mavjud "
                      "uskunaga moslik, kafolat) buyurtmachidan so'rang.",
    "mass_disqualification": "Chetlatilgan ishtirokchilarning hujjatlarini va chetlatish sababini xarid hujjatlaridagi "
                             "talablar bilan solishtiring: talab qonuniy va hammaga bir xil qo'llanganmi.",
}


def refs(code):
    out = [dict(no=n, title_uz=INDICATORS[n], indirect=(code, n) in INDIRECT) for n in SIGNAL_MAP.get(code, [])]
    return out + [dict(c, indirect=False) for c in CLAUSES.get(code, [])]


def connector_refs():
    return [dict(no=n, title_uz=INDICATORS[n], indirect=False, status="integratsiya kerak") for n in CONNECTOR_REFS]


def check_text(code, ev):
    """Dalildagi raqamlar bilan aniqlashtirilgan 'Tekshirish' qadami."""
    ev = ev or {}
    if ev.get("check"):                      # import qilingan (NeoTech v2) signal: o'z tekshirish matni
        return ev["check"]
    try:
        if code == "perennial_runner_up" and ev.get("firms"):
            n = ev["firms"][0]["prior_reserve"]
            return (f"Oldingi {n} ta lotdagi zahira g'olib takliflarini ko'rib chiqing va firmaning g'olib bilan "
                    f"bog'liqligini (ta'sischi, manzil) tekshiring.")
        if code == "always_loser_pair" and ev.get("pairs"):
            n = ev["pairs"][0]["together"]
            return (f"Ikkala firmaning ta'sischilari va manzillarini reyestrdan solishtiring; oldingi {n} ta umumiy "
                    f"lotdagi takliflarni ko'rib chiqing.")
        if code == "decorative_bid" and ev.get("firms"):
            n = ev["firms"][0]["times"]
            return f"Firmaning oldingi {n} ta 'bezak' taklifi qaysi g'oliblar foydasiga bo'lganini solishtiring."
        if code == "rotation" and ev.get("k"):
            return (f"Buyurtmachida navbatlashgan {ev['k']} ta firma o'rtasida umumiy ta'sischi yoki manzil "
                    f"bor-yo'qligini tekshiring.")
        if code == "near_simultaneous" and ev.get("gap_min") is not None:
            return (f"{ev['gap_min']} daqiqa farq bilan yuborilgan takliflar qaysi IP-manzil va ERI kalitidan "
                    f"kelganini UZEX'dan so'rang.")
        if code == "captured_customer" and ev.get("prior_customer_deals"):
            return (f"Buyurtmachining oldingi {ev['prior_customer_deals']} ta bitimidagi g'olib bilan manfaatlar "
                    f"to'qnashuvi yo'qligini tekshiring.")
    except (KeyError, IndexError, TypeError):
        pass
    return CHECK_GENERIC.get(code, "Dalilni qo'lda tekshiring.")


def coverage_table(signals_cat):
    rows = []
    for no, title in INDICATORS.items():
        status, note = COVERAGE[no]
        codes = [c for c, ns in SIGNAL_MAP.items() if no in ns]
        rows.append(dict(no=no, title_uz=title, status=status, signals=codes,
                         signal_labels=[signals_cat[c]["label"] for c in codes if c in signals_cat], note=note))
    summary = {k: sum(r["status"] == k for r in rows) for k in ("to'liq", "qisman", "integratsiya kerak",
                                                                 "qamrab olinmagan")}
    cl_codes = ("rotation", "always_loser_pair", "decorative_bid")
    clauses = [dict(clause="2-nizom 17-band d", status="qisman", signals=list(cl_codes),
                    signal_labels=[signals_cat[c]["label"] for c in cl_codes if c in signals_cat],
                    note="Avvalgi ishtirok, g'oliblar ketma-ketligi va narx o'zgarishi tahlil qilinadi; hududlar va "
                         "sohalar kesimidagi ketma-ketlik faqat buyurtmachi darajasida.")]
    return rows, summary, clauses
