"""Bitta isbotlangan usul: bayonnoma (g'olib + zahira) -> orginfo.uz reestri -> solishtirish -> xavf kartochkasi.

Ikki manba bitta to'plamga birlashtiriladi (faqat TO'LIQ tekshirilgan lotlar):
- origin="tekshiruv": bizning reestr testimiz, data/registry.parquet (208 lot, research/registry_test);
- origin="agent": NeoTech avtomatik agenti, data/agent/agent_cases.json (registry_status == "evaluated").

Maxfiylik: xom manzil, telefon, email va shaxs ismlari CHIQMAYDI. Faqat QAYSI maydon mosligi va (manzil mos bo'lsa)
ko'pi bilan tuman nomi. Yakka tadbirkorlar faqat YTT taxallusi bilan.

Ishga tushirish:  python -m app.pipeline.risk_cases   -> app/data/risk_cases.json
API (api/risks.py) shu faylni o'qiydi; fayl bo'lmasa build() ni o'zi chaqiradi.
"""
from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

from app.pipeline.common import ROOT, SALT, is_individual, mask_name

DATA = Path(__file__).resolve().parents[1] / "data"
OUT_FILE = DATA / "risk_cases.json"

# Bog'lanish belgilari (21% vs 1% natijasi shu belgilar bo'yicha) va qo'shimcha kontekst belgilari.
LINK_FIELDS = ["same_address_house", "same_founder", "same_director", "cross_role", "founder_chain",
               "same_phone", "same_email"]
CONTEXT_FIELDS = ["reg_within_30d", "new_winner"]
ALL_FIELDS = LINK_FIELDS + CONTEXT_FIELDS
FIELD_LABEL = {
    "same_address_house": "bir manzil", "same_founder": "bir ta'sischi", "same_director": "bir rahbar",
    "cross_role": "rollar kesishgan", "founder_chain": "ta'sischilar zanjiri", "same_phone": "bir telefon",
    "same_email": "bir email", "reg_within_30d": "30 kun ichida ochilgan", "new_winner": "yangi g'olib firma",
}

REGION_NAMES = {
    "UZ-AN": "Andijon viloyati", "UZ-BU": "Buxoro viloyati", "UZ-FA": "Farg'ona viloyati",
    "UZ-JI": "Jizzax viloyati", "UZ-NG": "Namangan viloyati", "UZ-NW": "Navoiy viloyati",
    "UZ-QA": "Qashqadaryo viloyati", "UZ-QR": "Qoraqalpog'iston Respublikasi", "UZ-SA": "Samarqand viloyati",
    "UZ-SI": "Sirdaryo viloyati", "UZ-SU": "Surxondaryo viloyati", "UZ-TK": "Toshkent shahri",
    "UZ-TO": "Toshkent viloyati", "UZ-XO": "Xorazm viloyati",
}
# orginfo manzilining boshi -> viloyat kodi (lotda viloyat yo'q bo'lsa, g'olib firmaning yuridik manzili bo'yicha)
ADDR_REGION = [
    (r"^toshkent shahar", "UZ-TK"), (r"^toshkent viloyat", "UZ-TO"), (r"^andijon", "UZ-AN"), (r"^buxoro", "UZ-BU"),
    (r"^farg", "UZ-FA"), (r"^jizzax", "UZ-JI"), (r"^namangan", "UZ-NG"), (r"^navoiy", "UZ-NW"),
    (r"^qashqadaryo", "UZ-QA"), (r"^(qoraqalpog|nukus)", "UZ-QR"), (r"^samarqand", "UZ-SA"), (r"^sirdaryo", "UZ-SI"),
    (r"^surxondaryo", "UZ-SU"), (r"^xorazm", "UZ-XO"),
]
DISTRICT_RX = re.compile(r"([a-z'‘’ʻʼ\-]+)\s+tuman")


def firm_id(key) -> str:
    """main.firm_id bilan bir xil taxallus (tuzli sha256)."""
    return "F-" + hashlib.sha256((SALT + "|firm|" + str(key)).encode("utf-8")).hexdigest()[:8].upper()


def _clean(v):
    if v is None:
        return None
    if isinstance(v, float) and v != v:
        return None
    if isinstance(v, pd.Timestamp):
        return None if pd.isna(v) else v.isoformat()
    if hasattr(v, "item"):
        return _clean(v.item())
    return v


def _addr_region(addr):
    a = (addr or "").strip().lower()
    for rx, code in ADDR_REGION:
        if re.search(rx, a):
            return code
    return None


def _district(addr):
    """Faqat tuman nomi (masalan "Yakkasaroy tumani"); ko'cha, uy, xonadon hech qachon chiqmaydi."""
    m = DISTRICT_RX.search((addr or "").lower())
    if not m:
        return None
    w = m.group(1).replace("‘", "'").replace("’", "'").replace("ʻ", "'").replace("ʼ", "'")
    return w[:1].upper() + w[1:] + " tumani"


def _firm(bids, flag, reg_side=None, names=None):
    """G'olib yoki zahira: firm_id + nom (yuridik shaxs) yoki YTT taxallusi."""
    row = None
    if bids is not None and len(bids):
        hit = bids[bids[flag]]
        if len(hit):
            row = hit.iloc[0]
    name = None
    key = None
    if row is not None:
        key = row["key"]
        name = row["firm_masked"] if is_individual(row["firm"]) else row["firm"]
    if not name and reg_side:
        stir = str(reg_side.get("stir") or "").strip()
        key = key or (("S:" + stir) if stir else None)
        # bayonnomada nom yo'q: shu STIR boshqa lotlardagi takliflarda qanday yozilgan
        name = reg_side.get("name") or ((names or {}).get(key) if key else None)
    individual = bool(name) and is_individual(name)
    if individual:
        name = mask_name(name, key)
    return dict(firm_id=firm_id(key) if key else None, name=(name or "").strip() or None, individual=individual,
                _key=key)


def _lot_base(L, lid):
    r = L.loc[lid]
    return dict(
        lot_id=lid, trade_id=int(r.trade_id), title=str(r.title or "").strip(),
        customer=str(r.customer_name or "").strip(), customer_masked=str(r.customer_masked or "").strip(),
        region=_clean(r.region), region_name=_clean(r.region_name), region_source="lot" if _clean(r.region) else None,
        amount_som=_clean(r.amount_som), protocol_date=_clean(r.protocol_date),
        etender_url=_clean(r.lot_url) or f"https://etender.uzex.uz/lot/{int(r.trade_id)}",
        n_participants=int(r.n_participants), score=int(r.score),
    )


def _finish(item, matched):
    links = [f for f in LINK_FIELDS if f in matched]
    ctx = [f for f in CONTEXT_FIELDS if f in matched]
    item.update(matches=links + ctx, link_matches=links, n_links=len(links), n_matches=len(links) + len(ctx),
                has_link=bool(links),
                fields=[dict(field=f, label=FIELD_LABEL[f], match=f in matched, link=f in LINK_FIELDS)
                        for f in ALL_FIELDS])
    if item.get("region") and not item.get("region_name"):
        item["region_name"] = REGION_NAMES.get(item["region"])
    return item


# ---------------------------------------------------------------- 2-usul: "yangi juftlik" (faqat oldingi ma'lumot)
# Zahira g'olib shu lotgacha bitimlar bazasida (88 945 bitim, 2023-05 dan) HECH yutmagan VA g'olib BIRINCHI marta
# yutmoqda. Ikkalasi yuridik shaxs (STIR) bo'lishi kerak. Tarix lotning bayonnoma sanasida kesiladi.
# research/16-usullar-reestri.md, 20-usul: jurnalist holatlari 23,8% vs nazorat 4,9%.
HIST_MONTHS = 12


class History:
    def __init__(self, L, B, P):
        D = pd.read_parquet(DATA / "deals.parquet", columns=["lot_id", "dt", "w"])
        D = D[D.w.astype(str).str.startswith("S:") & D.dt.notna()]
        self.wins = {k: np.sort(g.dt.values) for k, g in D.groupby("w")}
        self.n_deals = len(D)
        # ishtirok: bizning 1 425 bayonnomadagi takliflar (lot sanasi bilan)
        bd = B.merge(P[["lot_id", "proto_dt"]], on="lot_id", how="inner")
        bd = bd[bd.key.astype(str).str.startswith("S:") & bd.proto_dt.notna()]
        self.bids = {k: np.sort(g.proto_dt.values) for k, g in bd.groupby("key")}

    def prior(self, table, key, dt):
        a = table.get(key)
        return 0 if a is None else int(np.searchsorted(a, np.datetime64(dt)))

    def strip(self, table, key, dt):
        """Bayonnoma sanasidan oldingi 12 oy: har oy nechta (yutuq yoki ishtirok)."""
        a = table.get(key)
        end = pd.Timestamp(dt)
        out = []
        for k in range(HIST_MONTHS, 0, -1):
            lo, hi = end - pd.DateOffset(months=k), end - pd.DateOffset(months=k - 1)
            n = 0 if a is None else int(np.searchsorted(a, np.datetime64(hi)) - np.searchsorted(a, np.datetime64(lo)))
            out.append(n)
        return out

    def evaluate(self, wkey, rkey, dt):
        if not (wkey and rkey and str(wkey).startswith("S:") and str(rkey).startswith("S:")) or dt is None or pd.isna(dt):
            return None, None
        ww, rw = self.prior(self.wins, wkey, dt), self.prior(self.wins, rkey, dt)
        hit = ww == 0 and rw == 0
        info = dict(winner_prior_wins=ww, reserve_prior_wins=rw,
                    winner_prior_bids=self.prior(self.bids, wkey, dt), reserve_prior_bids=self.prior(self.bids, rkey, dt))
        if hit:
            info["history"] = dict(months=HIST_MONTHS,
                                   winner_wins=self.strip(self.wins, wkey, dt), reserve_wins=self.strip(self.wins, rkey, dt),
                                   winner_bids=self.strip(self.bids, wkey, dt), reserve_bids=self.strip(self.bids, rkey, dt))
        return hit, info


def _weekend(dt):
    try:
        return bool(pd.Timestamp(dt).dayofweek >= 5) if dt is not None and not pd.isna(dt) else False
    except Exception:
        return False


def build() -> dict:
    L = pd.read_parquet(DATA / "lots.parquet").set_index("lot_id", drop=False)
    B = pd.read_parquet(DATA / "bids.parquet", columns=["lot_id", "firm", "firm_masked", "key", "is_winner",
                                                       "is_reserve"])
    bids = {k: g for k, g in B.groupby("lot_id")}
    names = B[~B.firm.map(is_individual)].drop_duplicates("key").set_index("key").firm.to_dict()
    # reestr testining bayonnoma parse natijasi: faqat yuridik shaxslar (STIR -> firma nomi)
    pp = ROOT / "research" / "registry_test" / "protocols_parsed.csv"
    if pp.exists():
        P = pd.read_csv(pp, dtype=str)
        for side in ("winner", "reserve"):
            ok = P[(P[f"{side}_le"] == "True") & P[f"{side}_name"].notna() & P[f"{side}_stir"].notna()]
            for stir, nm in zip(ok[f"{side}_stir"], ok[f"{side}_name"]):
                names.setdefault("S:" + stir.strip(), nm.strip())
    out = []

    # 1) bizning reestr testimiz (208 lot)
    reg = pd.read_parquet(DATA / "registry.parquet")
    for x in reg.itertuples():
        if x.lot_id not in L.index:
            continue
        d = json.loads(x.registry)
        w, rs = d.get("winner") or {}, d.get("reserve") or {}
        matched = {m["field"] for m in d.get("matches") or [] if m.get("match")}
        if "same_address_exact" in matched:
            matched.add("same_address_house")
        item = _lot_base(L, x.lot_id)
        if not item["region"]:
            code = _addr_region(w.get("address"))
            if code:
                item.update(region=code, region_source="firm_address")
        same_addr = "same_address_house" in matched
        item.update(
            origin="tekshiruv",
            winner=_firm(bids.get(x.lot_id), "is_winner", w, names),
            reserve=_firm(bids.get(x.lot_id), "is_reserve", rs, names),
            district=_district(w.get("address")) if same_addr else None,
            exact_address=("same_address_exact" in matched) if same_addr else None,
            winner_reg_year=(w.get("reg_date") or "")[:4] or None,
            reserve_reg_year=(rs.get("reg_date") or "")[:4] or None,
            orginfo_as_of=d.get("checked_at"), management_as_of=d.get("management_data_as_of"),
            source_registry="orginfo.uz (ochiq sahifa)", registry_checked=True,
        )
        out.append(_finish(item, matched))

    # 2) NeoTech agenti (faqat reestri to'liq solishtirilgan lotlar)
    seen = {o["lot_id"] for o in out}
    ap = DATA / "agent" / "agent_cases.json"
    agent_total = 0
    if ap.exists():
        cases = json.loads(ap.read_text(encoding="utf-8")).get("cases") or []
        agent_total = len(cases)
        for c in cases:
            lid = str(c.get("lot_id") or "")
            if c.get("registry_status") != "evaluated" or lid in seen or not isinstance(c.get("links"), dict):
                continue
            matched = {f for f in ALL_FIELDS if c["links"].get(f)}
            if lid in L.index:
                item = _lot_base(L, lid)
            else:
                item = dict(lot_id=lid, trade_id=c.get("trade_id"), title=c.get("title") or "",
                            customer=c.get("customer") or "", customer_masked=mask_name(c.get("customer") or ""),
                            region=c.get("region"), region_name=c.get("region_name"),
                            region_source="lot" if c.get("region") else None, amount_som=c.get("amount_som"),
                            protocol_date=c.get("protocol_date"),
                            etender_url=f"https://etender.uzex.uz/lot/{c.get('trade_id')}",
                            n_participants=c.get("n_participants"), score=int(c.get("score") or 0))
            b = bids.get(lid)
            item.update(
                origin="agent",
                winner=_firm(b, "is_winner", {"stir": c.get("winner_stir")}, names),
                reserve=_firm(b, "is_reserve", {"stir": c.get("reserve_stir")}, names),
                district=None, exact_address=None, winner_reg_year=None, reserve_reg_year=None,
                orginfo_as_of=str(c.get("processed_at") or "")[:10] or None, management_as_of=None,
                source_registry="Agent: orginfo.uz (ochiq sahifa)", registry_checked=True,
                _agent_new_pair=bool(c["links"].get("new_pair")) or any(
                    s.get("code") == "new_pair" for s in c.get("signals") or []),
                _agent_weekend=bool(c["links"].get("weekend_protocol")) or any(
                    s.get("code") == "weekend_protocol" for s in c.get("signals") or []),
            )
            out.append(_finish(item, matched))

    # 3) bizning 1 425 bayonnomamiz: reestr tekshirilmagan bo'lsa ham "yangi juftlik" hisoblanadi
    P = pd.read_parquet(DATA / "protocols.parquet", columns=["lot_id", "proto_dt"]).drop_duplicates("lot_id")
    proto_dt = dict(zip(P.lot_id, P.proto_dt))
    B2 = pd.read_parquet(DATA / "bids.parquet", columns=["lot_id", "key"])
    H = History(L, B2, P)
    seen = {o["lot_id"] for o in out}
    for lid in P.lot_id:
        if lid in seen or lid not in L.index:
            continue
        b = bids.get(lid)
        item = _lot_base(L, lid)
        item.update(origin="bayonnoma", winner=_firm(b, "is_winner", None, names), reserve=_firm(b, "is_reserve", None, names),
                    district=None, exact_address=None, winner_reg_year=None, reserve_reg_year=None,
                    orginfo_as_of=None, management_as_of=None, source_registry=None, registry_checked=False)
        out.append(_finish(item, set()))

    for o in out:
        dt = proto_dt.get(o["lot_id"]) or o.get("protocol_date")
        dt = pd.Timestamp(dt) if dt is not None else None
        hit, info = H.evaluate(o["winner"].get("_key"), o["reserve"].get("_key"), dt)
        if o.pop("_agent_new_pair", False):        # NeoTech agenti ham shu usulni hisoblaydi: istalgani yetarli
            hit = True
            info = info or {}
        agent_weekend = o.pop("_agent_weekend", False)
        lot_in_window = bool(L.at[o["lot_id"], "in_window"]) if o["lot_id"] in L.index else False
        o.update(new_pair=hit, new_pair_info=info, weekend=_weekend(dt) or agent_weekend,
                 in_window=lot_in_window,
                 protocol_date=dt.isoformat() if dt is not None and not pd.isna(dt) else o.get("protocol_date"))
        o["methods"] = [m for m, on in (("registry", o["has_link"]), ("new_pair", bool(hit))) if on]
        o["evidence"] = o["n_links"] + (1 if hit else 0)
        for side in ("winner", "reserve"):
            o[side].pop("_key", None)
        if not o["registry_checked"]:
            o["fields"] = None

    reg_lots = [o for o in out if o["registry_checked"]]
    np_eval = [o for o in out if o["new_pair"] is not None]
    by_type = Counter(f for o in reg_lots for f in o["matches"])
    summary = dict(
        lots_checked=len(reg_lots), lots_with_link=sum(o["has_link"] for o in reg_lots),
        by_origin={k: dict(checked=sum(o["origin"] == k for o in reg_lots),
                           with_link=sum(o["origin"] == k and o["has_link"] for o in reg_lots))
                   for k in ("tekshiruv", "agent")},
        new_pair_checked=len(np_eval), new_pair_hits=sum(1 for o in np_eval if o["new_pair"]),
        new_pair_live=sum(1 for o in np_eval if o["new_pair"] and o["in_window"]),
        both=sum(1 for o in out if len(o["methods"]) == 2),
        risk_lots=sum(1 for o in out if o["methods"]),
        weekend_in_risk=sum(1 for o in out if o["methods"] and o["weekend"]),
        deals_history=H.n_deals, protocols=len(P),
        agent_cases_total=agent_total,
        by_type={f: int(by_type.get(f, 0)) for f in ALL_FIELDS},
        no_region=sum(1 for o in out if o["methods"] and not o["region"]),
    )
    return dict(summary=summary, field_labels=FIELD_LABEL, link_fields=LINK_FIELDS, context_fields=CONTEXT_FIELDS,
                lots=out)


def write(path: Path = OUT_FILE) -> dict:
    doc = build()
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return doc


if __name__ == "__main__":
    d = write()
    print(json.dumps(d["summary"], ensure_ascii=False, indent=1))
