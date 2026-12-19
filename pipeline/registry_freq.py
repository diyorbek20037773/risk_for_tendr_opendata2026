"""Reestr mosligining chastotasi: mos kelgan manzil / telefon / email bizdagi reestr firmalarining nechtasida bor.

Maqsad: "bir manzil" yolg'iz o'zi biznes markaz yoki umumiy buxgalter bo'lishi mumkin. Agar shu qiymat bizdagi
firmalarning 3 va undan ko'pida uchrasa, lot sahifasida "biznes markaz / umumiy buxgalter bo'lishi mumkin" deyiladi.

Manba (faqat lokal, repoga kirmaydi): research/registry_test/firms.csv — orginfo.uz sahifalaridan olingan, telefon va
email faqat tuzli sha256 xesh (phone_h, email_h), manzil normallashgan (address_norm, address_core, street, house).
Firmalar to'plami (maxraj): app/data/registry.parquet dagi g'olib va 2-o'rindagi firmalarning STIR lari.

Natija: app/data/registry_freq.json — FAQAT sonlar (qiymat, xesh yoki manzil yo'q):
  {n_firms, as_of, source, lots: {lot_id: {address: N, phone: N, email: N, cross_role: "winner_director" | ...}}}
Moslik qoidasi research/registry_test/scripts/s5_links.py bilan bir xil.

Ishga tushirish:  python -m app.pipeline.registry_freq
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pandas as pd

from app.pipeline.common import ROOT

DATA = Path(__file__).resolve().parents[1] / "data"
FIRMS = ROOT / "research" / "registry_test" / "firms.csv"
OUT_FILE = DATA / "registry_freq.json"


def _district(a):
    if not isinstance(a, str):
        return None
    m = re.search(r"(\S+) tuman", a) or re.search(r"(\S+) shahar", a)
    return m.group(1) if m else None


def _ph(t):
    return t.replace("o", "a").replace("x", "h").replace("y", "i").replace("q", "k")


def _street_match(a, b):
    if not (isinstance(a, str) and isinstance(b, str)):
        return False
    ta = [_ph(t) for t in a.split() if len(t) >= 4]
    tb = [_ph(t) for t in b.split() if len(t) >= 4]
    return any(x[:5] == y[:5] for x in ta for y in tb)


def _same_house(A, B) -> bool:
    if isinstance(A.address_norm, str) and A.address_norm == B.address_norm:
        return True
    if isinstance(A.address_core, str) and A.address_core == B.address_core and isinstance(A.house, str):
        return True
    return bool(_street_match(A.street, B.street) and isinstance(A.house, str) and A.house == B.house
                and _district(A.address_norm) == _district(B.address_norm))


def _sets(v):
    return {x for x in str(v).split(";") if x and x != "nan"}


def build() -> dict:
    reg = pd.read_parquet(DATA / "registry.parquet")
    docs = {str(x.lot_id): json.loads(x.registry) for x in reg.itertuples()}
    stirs = {str((d.get(s) or {}).get("stir")) for d in docs.values() for s in ("winner", "reserve")
             if (d.get(s) or {}).get("stir")}
    f = pd.read_csv(FIRMS, dtype=str)
    f = f[f.stir.isin(stirs) & (f.found == "True")].drop_duplicates("stir").set_index("stir", drop=False)
    rows = list(f.itertuples())
    lots = {}
    for lot, d in docs.items():
        w, r = str((d.get("winner") or {}).get("stir")), str((d.get("reserve") or {}).get("stir"))
        if w not in f.index or r not in f.index:
            continue
        m = {x["field"] for x in d.get("matches", []) if x.get("match")}
        A, B = f.loc[w], f.loc[r]
        out = {}
        if m & {"same_address_house", "same_address_exact"}:
            out["address"] = sum(1 for x in rows if _same_house(A, x) or _same_house(B, x))
        if "same_phone" in m and isinstance(A.phone_h, str):
            out["phone"] = int((f.phone_h == A.phone_h).sum())
        if "same_email" in m and isinstance(A.email_h, str):
            out["email"] = int((f.email_h == A.email_h).sum())
        if "cross_role" in m:
            wd = isinstance(A.director_h, str) and A.director_h in _sets(B.founders_person_h)
            rd = isinstance(B.director_h, str) and B.director_h in _sets(A.founders_person_h)
            out["cross_role"] = "both" if wd and rd else "winner_director" if wd else "reserve_director" if rd else None
        if out:
            lots[lot] = out
    as_of = max((str(x) for x in f.fetch_date.dropna()), default=None)
    return dict(n_firms=int(len(f)), as_of=as_of, source="orginfo.uz", lots=lots,
                note="Faqat sonlar: bizdagi reestr firmalaridan nechtasida shu manzil / telefon / email bor.")


def main():
    doc = build()
    OUT_FILE.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{OUT_FILE}: {doc['n_firms']} firma, {len(doc['lots'])} lot")


if __name__ == "__main__":
    main()
