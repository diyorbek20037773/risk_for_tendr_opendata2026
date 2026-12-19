"""Familiya va otasining ismi (sharif) bo'yicha ehtimoliy qarindoshlik belgilari.

Bu AYBLOV EMAS va qarindoshlikni TASDIQLAMAYDI: faqat "tekshiring" degan tavsiya. Yakuniy tekshiruv FHDYo
(ZAGS) / reestr ma'lumotlari va rasmiy so'rov orqali bo'ladi. Huquqiy asos: "Manfaatlar to'qnashuvi to'g'risida"gi
Qonun (O'RQ-931) 3-modda — yaqin qarindoshlar (ota-ona, aka-uka, opa-singil, farzandlar, er-xotin); VM 653-son
qaror 1-ilova (qaror qabul qilishga ta'sir qiluvchi shaxslar ro'yxati, ishtirokchilar ma'lumotlarini o'rganish).

O'zbek F.I.Sh. tartibi: FAMILIYA ISM OTASINING_ISMI [O'G'LI|QIZI] yoki ruscha -OVICH / -OVNA.
Qoidalar (frontend web/src/lib/kinship.ts bilan bir xil — birini o'zgartirsangiz, ikkinchisini ham):
  1. familiya bir xil (ayol shakli -A olib tashlanadi) + otasining ismi bir xil  -> "aka-uka / opa-singil" (kuchli)
  2. familiya bir xil + birining otasining ismi = ikkinchisining ismi            -> "ota-bola" (kuchli)
  3. familiya bir xil (boshqa belgisiz)                                         -> "qarindosh" (o'rta; juda keng
     tarqalgan familiyada past)
  4. familiya har xil, lekin otasining ismi bir xil va kamida biri ayol           -> "opa-singil (turmushdan keyin
     familiya o'zgargan)" (past)
Yozilish farqi (Qodirov/Kadirov, Xasanov/Hasanov, kirill/lotin) normallashtiriladi.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

CYR = {
    "А": "A", "Б": "B", "В": "V", "Г": "G", "Д": "D", "Е": "E", "Ё": "YO", "Ж": "J", "З": "Z", "И": "I", "Й": "Y",
    "К": "K", "Л": "L", "М": "M", "Н": "N", "О": "O", "П": "P", "Р": "R", "С": "S", "Т": "T", "У": "U", "Ф": "F",
    "Х": "X", "Ц": "TS", "Ч": "CH", "Ш": "SH", "Щ": "SH", "Ъ": "", "Ы": "I", "Ь": "", "Э": "E", "Ю": "YU", "Я": "YA",
    "Ў": "O'", "Қ": "Q", "Ғ": "G'", "Ҳ": "H",
}
APOS = re.compile(r"[‘’ʻʼ`´]")
PATRO_WORD = {"O'G'LI", "OGLI", "O'GLI", "OG'LI", "UGLI", "UG'LI", "QIZI", "KIZI"}
FEMALE_WORD = {"QIZI", "KIZI"}
PATRO_SUFFIX = re.compile(r"^(.+?)(OVICH|EVICH|YEVICH|ICH|OVNA|EVNA|YEVNA|ICHNA|INICHNA)$")
SURNAME_SUFFIX = re.compile(r"^(.{2,}?)(OVA|EVA|YEVA|OV|EV|YEV|ZODA|ZADE)$")
# Tashkilot shakllari va oddiy so'zlar: ism emas
ORG_WORDS = {
    "MCHJ", "MChJ", "XK", "OK", "FX", "DM", "AJ", "QK", "YTT", "YATT", "LLC", "OOO", "ООО", "SP", "СП", "ЧП", "ИП",
    "MAS'ULIYATI", "CHEKLANGAN", "JAMIYATI", "JAMIYAT", "XUSUSIY", "KORXONA", "KORXONASI", "FERMER", "XO'JALIGI",
    "GROUP", "SERVIS", "SERVICE", "BIZNES", "TRADE", "SAVDO", "BUILD", "STROY", "PLYUS", "PLUS", "INVEST", "LIDER",
    "GARDEN", "NOMIDAGI", "DAVLAT", "UNIVERSITETI", "TEXNIKA", "YAKKA", "TARTIBDAGI", "TADBIRKOR",
}
# -ov bilan tugaydigan, lekin familiya bo'lmagan so'zlar / joy nomlari
NOT_SURNAME = {
    "DENOV", "SINOV", "O'LCHOV", "OLCHOV", "TAYYORLOV", "BAHOLOV", "QURILISHOV", "XOVOS", "TOSHKENTOV",
    "TEXNOLOGIYA", "NOVA", "EASTNOVA", "MIRANOVA", "KOROV",
}
# Juda keng tarqalgan familiyalar: faqat familiya mos kelsa ishonch past
COMMON = {"KARIMOV", "RAHIMOV", "XASANOV", "HASANOV", "USMONOV", "ALIYEV", "TOSHMATOV", "YUSUPOV", "ISMOILOV",
          "SAIDOV", "RASULOV", "ERGASHEV", "QODIROV", "NAZAROV", "ABDULLAYEV", "MIRZAYEV", "SOBIROV", "XOLMATOV",
          "NURMATOV", "JURAYEV", "ROZIYEV", "AHMEDOV", "AXMEDOV", "SULTONOV", "UMAROV", "YULDASHEV", "SHARIPOV"}


def latin(s: str) -> str:
    s = "".join(CYR.get(ch, ch) for ch in str(s).upper())
    s = APOS.sub("'", s)
    return re.sub(r"[^A-Z' -]", " ", s)


def key(tok: str) -> str:
    """Yozilish farqlariga chidamli kalit: O'/G' -> O/G, KH/H -> X, Q -> K, YE -> E, IY -> I, takror harf bitta."""
    t = tok.replace("'", "")
    t = t.replace("KH", "X").replace("H", "X").replace("Q", "K").replace("YE", "E").replace("IY", "I")
    t = re.sub(r"(.)\1+", r"\1", t)
    return t


def loose(tok: str) -> str:
    """Unlilarsiz kalit (Qodirov ~ Kadirov): faqat 'yozilishi farqli bo'lishi mumkin' darajasi uchun."""
    k = key(tok)
    return k[0] + re.sub(r"[AEIOUY]", "", k[1:])


def surname_root(tok: str) -> str:
    """ALIYEVA -> ALIYEV; TURAJANOVA -> TURAJANOV; ZODA o'zgarmaydi."""
    if re.search(r"(OVA|EVA|YEVA)$", tok):
        return tok[:-1]
    return tok


@dataclass
class Person:
    raw: str
    surname: Optional[str] = None      # ildiz, erkak shakli
    given: Optional[str] = None
    father: Optional[str] = None
    female: bool = False
    tokens: list = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return bool(self.surname and (self.given or self.father))


def parse(name: str) -> Person:
    p = Person(raw=name)
    toks = [t.strip("'-") for t in latin(name).split()]
    toks = [t for t in toks if t and t not in ORG_WORDS and len(t) > 1]
    # O'G'LI / QIZI -> oldingi so'z otasining ismi
    i = next((j for j, t in enumerate(toks) if t in PATRO_WORD), None)
    if i is not None:
        p.female = toks[i] in FEMALE_WORD
        if i >= 1:
            p.father = toks[i - 1]
        toks = toks[: max(i - 1, 0)]
    else:
        for j, t in enumerate(toks):
            m = PATRO_SUFFIX.match(t)
            if m and j > 0:
                p.father = m.group(1)
                p.female = t.endswith("NA")
                toks = toks[:j]
                break
    # familiya: qo'shimchali birinchi so'z; yo'q bo'lsa F.I.Sh. tartibida birinchi so'z (faqat otasining ismi bo'lsa)
    sj = next((j for j, t in enumerate(toks) if SURNAME_SUFFIX.match(t) and t not in NOT_SURNAME), None)
    if sj is None and p.father and toks:
        sj = 0
    if sj is not None:
        s = toks[sj]
        if re.search(r"(OVA|EVA|YEVA)$", s):
            p.female = True
        p.surname = surname_root(s)
        rest = [t for j, t in enumerate(toks) if j != sj]
        p.given = rest[0] if rest else None
    p.tokens = toks
    return p


def _same(a: Optional[str], b: Optional[str]) -> Optional[str]:
    """'exact' | 'variant' | None"""
    if not a or not b:
        return None
    if key(a) == key(b):
        return "exact"
    if len(a) >= 5 and len(b) >= 5 and loose(a) == loose(b):
        return "variant"
    return None


def _father_of(child: Person, parent: Person) -> bool:
    return bool(child.father and parent.given and key(child.father) == key(parent.given))


def compare(a: Person, b: Person) -> Optional[dict]:
    """Ikki shaxs o'rtasidagi ehtimoliy qarindoshlik. {level, relation, reasons[]} yoki None."""
    if not (a.surname or a.father) or not (b.surname or b.father):
        return None
    if key(latin(a.raw)) == key(latin(b.raw)):
        return None  # bir xil yozuv — ehtimol bitta shaxs
    sur = _same(a.surname, b.surname)
    fat = _same(a.father, b.father)
    reasons = []
    if sur:
        reasons.append("familiyasi bir xil" if sur == "exact" else "familiyasi deyarli bir xil (yozilishi farqli bo'lishi mumkin)")
    if sur and (_father_of(a, b) or _father_of(b, a)):
        reasons.append("birining otasining ismi ikkinchisining ismiga mos")
        return dict(level="high", relation="ota-bola (yoki ota-qiz) bo'lishi mumkin", reasons=reasons)
    if sur and fat:
        reasons.append("otasining ismi bir xil")
        rel = "aka-singil yoki opa-uka bo'lishi mumkin"
        if a.female and b.female:
            rel = "opa-singil bo'lishi mumkin"
        elif not a.female and not b.female:
            rel = "aka-uka bo'lishi mumkin"
        return dict(level="high" if sur == "exact" and fat == "exact" else "medium", relation=rel, reasons=reasons)
    if sur:
        common = key(a.surname) in {key(c) for c in COMMON}
        if common:
            reasons.append("bu familiya juda keng tarqalgan — ishonch past")
        return dict(level="low" if common or sur == "variant" else "medium",
                    relation="qarindosh bo'lishi mumkin", reasons=reasons)
    if fat == "exact" and (a.female or b.female) and a.father and len(a.father) >= 4:
        return dict(level="low", relation="aka-singil / opa-singil bo'lishi mumkin (turmushdan keyin familiya o'zgargan bo'lishi mumkin)",
                    reasons=["otasining ismi bir xil", "familiyasi har xil, kamida biri ayol"])
    return None


CHECK = ("FHDYo (ZAGS) yozuvlari yoki rasmiy so'rov orqali qarindoshlikni tekshiring; tasdiqlansa, a'zo "
         "manfaatlar to'qnashuvi haqida xabar berishi va qarorda qatnashmasligi kerak (O'RQ-931; O'RQ-684, 20-modda).")


def firm_person(name: str) -> Optional[Person]:
    """Firma nomi ichidagi shaxs ismi (masalan 'TURAJANOVA MUNIRA RAFAEL QIZI MCHJ'). Faqat ism tuzilmasi aniq
    bo'lsa: familiya + ism, yoki otasining ismi belgisi. Joy nomi/oddiy so'zlar (DENOV, SINOV) chiqarib tashlanadi."""
    p = parse(name)
    if not p.surname:
        return None
    if p.father or (p.given and len(p.tokens) <= 3):
        return p
    return None


if __name__ == "__main__":
    cases = [
        ("KARIMOV ANVAR BAXTIYOR O'G'LI", "KARIMOV JASUR BAXTIYOR O'G'LI"),        # aka-uka
        ("Каримов Анвар Бахтиёрович", "KARIMOV JASUR BAXTIYOR O'G'LI"),            # kirill/lotin, aka-uka
        ("ALIYEVA MUNIRA RAFAEL QIZI", "ALIYEV SARDOR RAFAEL O'G'LI"),             # aka-singil
        ("TOSHPO'LATOV BAXTIYOR ERKIN O'G'LI", "TOSHPULATOV ANVAR BAXTIYOR O'G'LI"),  # ota-bola
        ("QODIROV ULUG'BEK", "KADIROV SHERZOD"),                                  # yozilish farqi
        ("XOLMATOVA DILNOZA ODIL QIZI", "SAIDOVA NIGORA ODIL QIZI"),               # opa-singil (familiya o'zgargan)
        ("DENOV BAXOLASH MCHJ", "DENOV EXSPERT BAHOLASH MCHJ"),                   # joy nomi -> yo'q
        ("SHERMATOV ALI", "USMONOV VALI"),                                        # yo'q
    ]
    for x, y in cases:
        a, b = parse(x), parse(y)
        print(f"{x!r} ~ {y!r}\n   {a.surname}/{a.given}/{a.father}  {b.surname}/{b.given}/{b.father}  -> {compare(a, b)}")
