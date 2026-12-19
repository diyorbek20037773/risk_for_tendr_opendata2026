"""Risk pipeline: etender bitimlari + bayonnomalar -> app/data/*.parquet

Ishga tushirish (loyiha ildizidan):
    set PYTHONIOENCODING=utf-8
    python app/pipeline/build.py            # to'liq qurish + 10k lot vaqt o'lchovi + sintetik tekshiruv
    python app/pipeline/build.py --fast     # sintetik tekshiruvsiz

Qoidalar: tarixga tayangan har bir signal faqat lotning protocol_date idan QAT'IY oldingi ma'lumotdan foydalanadi.
Chegaralar (X daqiqa, kuzatuv chegarasi) faqat KALIBRLASH davridan (CALIB_CUTOFF dan oldin) olinadi.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

import networkx as nx
import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app.pipeline.common import (CODE_NAMES, COMMISSION_CODES, EXT_DEMO, FAMILIES, OUT, PRECONTRACT, PROC,  # noqa: E402
                                 RATE, RAW_DEALS, REGION_CODES, SIGNALS, STATUS_UZ, FirmResolver, mask_name, stir_str)
from app.pipeline.signals import calibrate_near_x, compute_signals  # noqa: E402

QUEUE_N = 20
SCORE_SCALE = 20.0              # score = round(100 * (1 - exp(-score_raw / SCORE_SCALE)))
CALIB_CUTOFF = pd.Timestamp("2026-06-01")
WATCH_TOP_SHARE = 0.05          # kuzatuv: kalibrlash davrida eng yuqori ~5% ball
ARCS_MAX, ARCS_MIN = 12, 4


def log(*a):
    print(*a, flush=True)


# ====================================================================== yuklash
EXT_FULL = Path(__file__).resolve().parents[2] / "external" / "risk-data"   # NeoTech (Risk) to'liq maskalangan ma'lumot, MIT
BHM_STEPS = [("2023-01-01", 340_000), ("2024-10-01", 375_000), ("2025-08-01", 412_000), ("2026-09-01", 440_000)]


def _markets_module():
    """analysis/04_markets.py dagi sector_of / region_of / norm ni (faqat o'qib) qayta ishlatish."""
    import importlib.util
    path = Path(__file__).resolve().parents[2] / "analysis" / "04_markets.py"
    spec = importlib.util.spec_from_file_location("markets04", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def load_inputs():
    ext = {}
    if (EXT_FULL / "etender_deals.parquet").exists():
        d = pd.read_parquet(EXT_FULL / "etender_deals.parquet")
        d["deals_source"] = "neotech_full"
        for f in ("protocol_lots", "protocol_bids", "lot_scores", "pu_scores", "protocol_tech_scores", "icppa_lots"):
            if (EXT_FULL / f"{f}.parquet").exists():
                ext[f] = pd.read_parquet(EXT_FULL / f"{f}.parquet")
    else:                                                  # zaxira: o'zimizning 73k bitim
        d = pd.read_csv(RAW_DEALS, encoding="utf-8-sig")
        d["deals_source"] = "own_csv"
    if "lot_url" not in d.columns:
        d["lot_url"] = "https://etender.uzex.uz/lot/" + d.trade_id.astype(str)
    labels = pd.read_csv(PROC / "mkt_deal_labels.csv", encoding="utf-8-sig")
    pb = pd.read_csv(PROC / "prot_bids.csv", encoding="utf-8-sig")
    plots = pd.read_csv(PROC / "prot_lots.csv", encoding="utf-8-sig")
    if (EXT_DEMO / "protocol_bids.parquet").exists():
        ext["demo_bids"] = pd.read_parquet(EXT_DEMO / "protocol_bids.parquet")
        ext["demo_lots"] = pd.read_parquet(EXT_DEMO / "protocol_lots.parquet")
    return d, labels, pb, plots, ext


def full_labels(d, labels):
    """deal_id -> soha, viloyat, BHM. Bor yorliqlar mkt_deal_labels.csv dan, yangi bitimlar 04_markets qoidalari bilan."""
    lab = labels.set_index("deal_id")[["sector", "region"]]
    out = pd.DataFrame(dict(deal_id=d.deal_id.values))
    out["sector"] = out.deal_id.map(lab.sector)
    out["region"] = out.deal_id.map(lab.region)
    miss = out.sector.isna() | out.region.isna()
    if miss.any():
        mk = _markets_module()
        sub = d.loc[miss.values]
        t_norm = sub.title.map(mk.norm)
        c_norm = sub.customer_name.map(mk.norm)
        sec = t_norm.map({t: mk.sector_of(t) for t in t_norm.unique()})
        gen = sec.isin(["umumiy nom (aniqlanmagan)", "boshqa"])
        alt = c_norm[gen].map({c: mk.sector_of(c) for c in c_norm[gen].unique()})
        keep = ~alt.isin(["umumiy nom (aniqlanmagan)", "boshqa", "xizmatlar/konsalting/tadbir", "uskuna/jihozlar",
                          "qurilish/ta'mir/materiallar"])
        sec.loc[alt[keep].index] = alt[keep]
        memo = {}
        reg = [memo.setdefault((c, t), mk.region_of(c, t)) for c, t in zip(c_norm, t_norm)]
        out.loc[miss.values, "sector"] = out.loc[miss.values, "sector"].fillna(pd.Series(sec.values, index=out.index[miss.values]))
        out.loc[miss.values, "region"] = out.loc[miss.values, "region"].fillna(pd.Series(reg, index=out.index[miss.values]))
    dt = pd.to_datetime(d.protocol_date, errors="coerce").values
    bhm = np.full(len(d), np.nan)
    for start, val in BHM_STEPS:
        bhm[dt >= np.datetime64(start)] = val
    out["bhm"] = bhm
    out["labels_source"] = np.where(miss.values, "04_markets_qoidalari", "mkt_deal_labels")
    return out


def prepare(d, labels, pb, plots, ext):
    res = FirmResolver()
    res.learn(d.winner_name, d.winner_stir)
    res.learn(pb.participant_name, pb.participant_stir)
    for key in ("protocol_lots", "demo_lots"):
        if key in ext:
            res.learn(ext[key].winner_name, ext[key].winner_stir)
            res.learn(ext[key].reserve_name, ext[key].reserve_stir)

    D = d.copy()
    D["dt"] = pd.to_datetime(D.protocol_date, errors="coerce")
    D = D.dropna(subset=["dt"])
    D["protocol_date"] = D.dt.dt.strftime("%Y-%m-%d %H:%M:%S")
    D["t"] = D.dt.values.astype("datetime64[ns]").astype("int64")
    D["lot_id"] = D.lot_number.astype(str)
    D["winner_name"] = D.winner_name.astype(str).str.strip()
    D["customer_name"] = D.customer_name.astype(str).str.strip()
    D["winner_stir"] = D.winner_stir.map(stir_str)
    D["customer_stir"] = D.customer_stir.map(lambda x: stir_str(x) or str(x))
    keymap = {k: res.key(k[0], k[1]) for k in set(zip(D.winner_name, D.winner_stir))}
    D["w"] = [keymap[k] for k in zip(D.winner_name, D.winner_stir)]
    D["c"] = D.customer_stir.astype(str)
    D["amount_som"] = D.contract_amount * D.currency.map(RATE).fillna(1.0)
    D["start_som"] = D.start_amount * D.currency.map(RATE).fillna(1.0)
    D.loc[D.price_drop < 0, "price_drop"] = np.nan
    FL = full_labels(D, labels).set_index("deal_id")
    D["sector"] = D.deal_id.map(FL.sector)
    D["region_name"] = D.deal_id.map(FL.region).where(lambda s: s.isin(REGION_CODES.keys()))
    D["region"] = D.region_name.map(REGION_CODES)
    D["bhm"] = D.deal_id.map(FL.bhm)
    D = D.sort_values(["t", "deal_id"]).reset_index(drop=True)

    g = D.groupby("lot_id")
    L = D.drop_duplicates("lot_id", keep="last").copy()
    L["n_deals"] = L.lot_id.map(g.size())
    L["first_dt"] = L.lot_id.map(g.dt.min())
    L = L.reset_index(drop=True)

    # ---- bayonnomalar: NeoTech to'liq (asosiy) -> o'zimizning 402 (yo'q trade_id lar) -> ochiq demo (yo'q bo'lsa)
    t2lot = dict(zip(D.trade_id, D.lot_id))
    first_t = L.set_index("lot_id").first_dt
    Ps, Bs, seen = [], [], set()

    def ext_tables(lots, bids, source, group):
        lots = lots[~lots.trade_id.isin(seen) & lots.trade_id.isin(t2lot.keys())]
        bids = bids[bids.trade_id.isin(lots.trade_id)].copy()
        # g'olib / zahira uchun STIR bayonnoma lotidan
        wst = dict(zip(lots.trade_id, lots.winner_stir))
        rst = dict(zip(lots.trade_id, lots.reserve_stir))
        stir = [wst.get(t) if w else (rst.get(t) if r else None)
                for t, w, r in zip(bids.trade_id, bids.is_winner.fillna(False), bids.is_reserve.fillna(False))]
        P_ = pd.DataFrame(dict(trade_id=lots.trade_id, lot_id=lots.trade_id.map(t2lot),
                               proto_dt=pd.to_datetime(lots.protocol_datetime), start=lots.start_amount,
                               currency=lots.currency, valuation=lots.eval_method, group=group, source=source))
        pref = bids.preference.fillna(0) if "preference" in bids else 0
        B_ = pd.DataFrame(dict(
            trade_id=bids.trade_id, lot_id=bids.trade_id.map(t2lot), firm=bids.bidder_name.astype(str).str.strip(),
            orig_firm=bids.bidder_name.astype(str).str.strip(),
            stir=[stir_str(x) for x in stir], novat=bids.price_no_vat, vat=bids.vat, total=bids.price_total,
            eval=bids.price_no_vat * (1 + pref / 100.0), tech=bids.tech_score, final=bids.final_score,
            submitted=pd.to_datetime(bids.submitted_at, errors="coerce"),
            qualified=bids.qualified.fillna(False).astype(bool), is_winner=bids.is_winner.fillna(False).astype(bool),
            is_reserve=bids.is_reserve.fillna(False).astype(bool),
            disqualify_reason=bids.disqualify_reason if "disqualify_reason" in bids else None, source=source))
        seen.update(lots.trade_id)
        return P_, B_

    if "protocol_lots" in ext:
        P_, B_ = ext_tables(ext["protocol_lots"], ext["protocol_bids"], "neotech_full", "neotech")
        Ps.append(P_); Bs.append(B_)
    pl = plots[~plots.trade_id.isin(seen) & plots.trade_id.isin(t2lot.keys())]
    pbb = pb[pb.trade_id.isin(pl.trade_id)]
    Ps.append(pd.DataFrame(dict(
        trade_id=pl.trade_id, lot_id=pl.trade_id.map(t2lot),
        proto_dt=pd.to_datetime(pl.protocol_dt, format="%d.%m.%Y %H:%M", errors="coerce"),
        start=pl.start_parsed.fillna(pl.start_amount), currency=pl.currency_parsed,
        valuation=pl.valuation, group=pl.group, source="own_402")))
    Bs.append(pd.DataFrame(dict(
        trade_id=pbb.trade_id, lot_id=pbb.trade_id.map(t2lot), firm=pbb.participant_name.astype(str).str.strip(),
        orig_firm=pbb.participant_name.astype(str).str.strip(),
        stir=[stir_str(x) for x in pbb.participant_stir], novat=pbb.bid_novat, vat=pbb.bid_vat, total=pbb.bid_total,
        eval=pbb.bid_eval, tech=pbb.tech_score, final=pbb.final_score,
        submitted=pd.to_datetime(pbb.submit_datetime, format="%d.%m.%Y %H:%M", errors="coerce"),
        qualified=pbb.qualified.eq("yes"), is_winner=pbb.is_winner.astype(bool), is_reserve=pbb.is_reserve.astype(bool),
        disqualify_reason=None, source="own_402")))
    seen.update(pl.trade_id)
    if "demo_lots" in ext:
        P_, B_ = ext_tables(ext["demo_lots"], ext["demo_bids"], "risk_demo_public", "risk_demo")
        Ps.append(P_); Bs.append(B_)
    P = pd.concat([x for x in Ps if len(x)], ignore_index=True).dropna(subset=["lot_id"])
    P = P.drop_duplicates("trade_id", keep="first")
    # Bitimlar NeoTech manbasidan bo'lsa yakka tadbirkorlar u yerda taxallus qilingan; o'zimizning 402 bayonnomadagi
    # haqiqiy YTT g'olib nomini bitimdagi (taxallusli) g'olib bilan almashtiramiz, aks holda ular bog'lanmaydi.
    from app.pipeline.common import PREMASKED, is_individual
    first_deal = D.drop_duplicates("lot_id", keep="first").set_index("lot_id")
    for Bi in Bs:
        if not len(Bi):
            continue
        need = Bi.is_winner & Bi.lot_id.isin(first_deal.index) & (
            Bi.firm.str.match(PREMASKED.pattern) | Bi.firm.map(is_individual))
        need &= Bi.lot_id.map(first_deal.winner_name).map(lambda n: str(n) != "nan")
        if need.any():
            Bi.loc[need, "firm"] = Bi.loc[need, "lot_id"].map(first_deal.winner_name)
            Bi.loc[need, "stir"] = Bi.loc[need, "lot_id"].map(first_deal.winner_stir)
    B = pd.concat([x for x in Bs if len(x)], ignore_index=True).dropna(subset=["lot_id"])
    B = B[B.trade_id.isin(P.trade_id)]
    P["proto_dt"] = P.proto_dt.fillna(P.lot_id.map(first_t))
    P["proto_t"] = P.proto_dt.values.astype("datetime64[ns]").astype("int64")
    P["start"] = P.start.fillna(P.lot_id.map(L.set_index("lot_id").start_amount))
    B["key"] = [res.key(n, s) for n, s in zip(B.firm, B.stir)]
    for c in ["novat", "vat", "total", "eval", "tech", "final"]:
        B[c] = pd.to_numeric(B[c], errors="coerce")
    B["stir"] = B.stir.astype(object)
    # texnik ballar (faqat NeoTech bayonnomalari): (trade_id, asl nom) -> firma kaliti
    TS = None
    if "protocol_tech_scores" in ext:
        ts = ext["protocol_tech_scores"].copy()
        m = B.drop_duplicates(["trade_id", "orig_firm"]).set_index(["trade_id", "orig_firm"])
        idx = list(zip(ts.trade_id, ts.bidder_name.astype(str).str.strip()))
        ts["key"] = m.key.reindex(idx).values
        ts["lot_id"] = ts.trade_id.map(t2lot)
        TS = ts.dropna(subset=["key", "lot_id"])
    return D, L, P, B, FL.reset_index(), TS


def neotech_imports(L, ext):
    """NeoTech v2 (Risk) lot_scores dan qo'shimcha signallar (faqat inspektor) va solishtirish bayroqlari.
    Ular NeoTech tomonida faqat oldingi ma'lumotdan hisoblangan (model v2)."""
    from app.pipeline.signals import RAW, MASK, _row  # noqa: F401
    rows = []
    cross = pd.DataFrame(index=L.lot_id)
    if "lot_scores" not in ext:
        return pd.DataFrame(columns=["lot_id", "code", "expl_raw", "expl_mask", "ev_raw", "ev_mask"]), cross
    ls = ext["lot_scores"].set_index("deal_id")
    sub = ls.reindex(L.deal_id.values)
    sub.index = L.lot_id.values
    for col, key in (("f_cover_pair", "nt_cover_pair"), ("f_decorative_bidder", "nt_decorative_bidder"),
                     ("f_perennial_runner_up", "nt_perennial_runner_up")):
        cross[key] = sub[col].fillna(0).astype(int).values if col in sub else 0
    want = {"new_firm_winner": "nt_new_firm_winner", "commission_concentration": "nt_commission_concentration"}
    for lot, sj in zip(sub.index, sub.signals_json.values):
        if not isinstance(sj, str) or sj in ("", "[]"):
            continue
        for sg in json.loads(sj):
            code = want.get(sg.get("key"))
            if not code:
                continue
            vm = [int(x) for x in __import__("re").findall(r"№\s*(\d+)", sg.get("vm653") or "")]
            ev = dict(source="NeoTech v2 (Risk), MIT", route=sg.get("route"), weight_neotech=sg.get("weight"),
                      check=sg.get("check"), vm653_text=sg.get("vm653"), vm653_no=vm, prior_only=True)
            txt = f"{sg.get('text')} (NeoTech v2)"
            rows.append(dict(lot_id=lot, code=code, expl_raw=txt, expl_mask=txt, ev_raw=ev, ev_mask=ev))
    return pd.DataFrame(rows, columns=["lot_id", "code", "expl_raw", "expl_mask", "ev_raw", "ev_mask"]), cross


REGISTRY_DIR = Path(__file__).resolve().parents[2] / "research" / "registry_test"
REG_MATCH = [("same_founder", "Umumiy ta'sischi"), ("same_director", "Bir rahbar"),
             ("cross_role", "Biri rahbar, boshqasida ta'sischi"), ("founder_chain", "Uchinchi firma orqali zanjir"),
             ("same_address_house", "Bir manzil (uy raqami)"), ("same_address_exact", "Aynan bir manzil"),
             ("same_phone", "Bir telefon raqami"), ("same_email", "Bir email manzili"),
             ("reg_within_30d", "Ikkalasi 30 kun ichida ro'yxatdan o'tgan"),
             ("new_winner", "G'olib tenderdan 180 kundan kam vaqt oldin ochilgan")]
REG_LINK_FIELDS = {"same_founder", "same_director", "cross_role", "founder_chain", "same_address_house",
                   "same_address_exact", "same_phone", "same_email"}


def registry_imports(L, B):
    """research/registry_test (orginfo.uz ochiq sahifalari, 2026-12-02): g'olib <-> zahira g'olib bog'lanishi.
    Faqat ikkala firma tekshirilgan lotlar. Shaxs ismlari yo'q (manbada ham faqat xesh), faqat moslik belgilari."""
    lk_p, fm_p = REGISTRY_DIR / "links.csv", REGISTRY_DIR / "firms.csv"
    empty = pd.DataFrame(columns=["lot_id", "code", "expl_raw", "expl_mask", "ev_raw", "ev_mask", "anchor"])
    if not (lk_p.exists() and fm_p.exists() and (REGISTRY_DIR / "results.md").exists()):
        return empty, pd.DataFrame(columns=["lot_id", "registry"])
    lk = pd.read_csv(lk_p, dtype={"winner_stir": str, "reserve_stir": str})
    lk = lk[lk.status == "evaluated"]
    fm = pd.read_csv(fm_p, dtype={"stir": str}).drop_duplicates("stir").set_index("stir")
    t2lot = dict(zip(L.trade_id, L.lot_id))
    win_name = L.set_index("lot_id").winner_masked
    res_name = B[B.is_reserve].drop_duplicates("lot_id").set_index("lot_id").firm_masked if len(B) else pd.Series(dtype=str)

    def firm(stir, label, name):
        f = fm.loc[stir] if stir in fm.index else None
        g = (lambda c: (None if f is None or pd.isna(f.get(c)) else str(f.get(c))))
        hidden = bool(name) and bool(re.match(r"^YTT-[0-9A-F]{6}$", str(name)))   # taxallusli firma: identifikator yo'q
        return dict(label=label, name=name, stir=None if hidden else stir, reg_date=g("reg_date"), status=g("status"),
                    address=None if hidden else g("address_norm"), oked=None if hidden else g("oked"))

    rows, recs = [], []
    for r in lk.itertuples():
        lot = t2lot.get(r.trade_id)
        if lot is None:
            continue
        matches = []
        for fld, lab in REG_MATCH:
            v = getattr(r, fld, None)
            if pd.isna(v):
                continue
            hit = bool(float(v) >= 1) if str(v) not in ("True", "False") else str(v) == "True"
            matches.append(dict(field=fld, match=hit, detail_uz=lab + (": ha" if hit else ": yo'q"),
                                link=fld in REG_LINK_FIELDS))
        src_date = r.winner_fetch_date if isinstance(r.winner_fetch_date, str) else "2026-12-02"
        mgmt = fm.loc[r.winner_stir].get("mgmt_data_as_of") if r.winner_stir in fm.index else None
        reg = dict(source=f"orginfo.uz (ochiq sahifa), {src_date}", checked_at=src_date,
                   management_data_as_of=None if pd.isna(mgmt) else str(mgmt),
                   note="Reestrning hozirgi holati (rahbar/ta'sischi ~2025 o'rtasi); tarixiy lot uchun qat'iy 'oldingi' "
                        "ma'lumot emas. Shaxs ismlari ko'rsatilmaydi, faqat moslik belgilari.",
                   winner=firm(r.winner_stir, "G'olib", win_name.get(lot)),
                   reserve=firm(r.reserve_stir, "Zahira g'olib", res_name.get(lot) if len(res_name) else None),
                   matches=matches)
        recs.append(dict(lot_id=lot, registry=json.dumps(reg, ensure_ascii=False)))
        links = [m for m in matches if m["match"] and m["link"]]
        if links:
            txt = ("Reestr (" + reg["source"] + "): g'olib va zahira g'olib bog'liq — "
                   + "; ".join(m["detail_uz"].split(":")[0].lower() for m in links)
                   + ". Affillangan firmalarning bitta lotda qatnashishi taqiqlangan; rasmiy so'rov bilan tasdiqlang.")
            ev = dict(source=reg["source"], checked_at=src_date, management_data_as_of=reg["management_data_as_of"],
                      matches=[dict(field=m["field"], detail_uz=m["detail_uz"]) for m in links])
            rows.append(dict(lot_id=lot, code="registry_link", expl_raw=txt, expl_mask=txt, ev_raw=ev, ev_mask=ev,
                             anchor=None))
    return (pd.DataFrame(rows, columns=empty.columns) if rows else empty), pd.DataFrame(recs, columns=["lot_id", "registry"])


def pu_ranks(L, ext):
    """NeoTech PU modeli: faqat tartib (foizlik o'rin). Ballga kirmaydi."""
    if "pu_scores" not in ext:
        return pd.DataFrame(index=L.lot_id, data=dict(pu_score=np.nan, pu_top_pct=np.nan))
    pu = ext["pu_scores"][["trade_id", "pu_score"]].dropna()
    pu = pu.assign(rank=pu.pu_score.rank(ascending=False, method="min"))
    pu["pu_top_pct"] = np.ceil(pu["rank"] / len(pu) * 100).clip(1, 100)
    t = pu.set_index("trade_id")
    return pd.DataFrame(index=L.lot_id.values, data=dict(pu_score=L.trade_id.map(t.pu_score).values,
                                                         pu_top_pct=L.trade_id.map(t.pu_top_pct).values))


# ====================================================================== yordamchi hisoblar
def contract_window_days(D, today):
    """Shartnomadan oldingi faol oyna: kunlik bitimlar ichida 'Bayonnoma shakllantirilgan' ulushi fon darajasiga
    (<=10%, 3 kunlik o'rtacha) tushadigan eng kichik yosh (kun). Undan eski kutayotgan lotlar 'eskirgan' holat."""
    x = D[D.dt >= today - pd.Timedelta(days=90)]
    day = x.dt.dt.normalize()
    s = x.groupby(day).agg(n=("deal_id", "size"), pend=("deal_status", lambda v: (v == PRECONTRACT).mean()))
    s = s[s.n >= 20].sort_index(ascending=False)
    s["age"] = (today.normalize() - s.index).days
    s["roll"] = s.pend.rolling(3, min_periods=1).mean()
    below = s[s.roll <= 0.10]
    return int(below.age.iloc[0]) if len(below) else 14


def score_lots(L, S):
    from app.pipeline.common import (APPRAISAL_RX, CONTEXT_CODES, RECURRING_MAX_SOM, aggregate_raw)
    wmap = {c: s["weight"] for c, s in SIGNALS.items()}
    w = S.code.map(wmap)
    L = L.copy()
    # Guruh bo'yicha jamlash (bir faktni bir necha marta sanamaslik), kontekstsiz xom ball alohida
    L["score_sum"] = L.lot_id.map(w.groupby(S.lot_id).sum()).fillna(0).astype(float)
    L["score_raw"] = L.lot_id.map(aggregate_raw(S, wmap)).fillna(0).round(2)
    L["score_raw_noncontext"] = L.lot_id.map(aggregate_raw(S, wmap, exclude=CONTEXT_CODES)).fillna(0).round(2)
    txt = (L.title.astype(str) + " " + L.sector.fillna("").astype(str)) if "title" in L else pd.Series("", index=L.index)
    L["recurring_low_value"] = txt.str.contains(APPRAISAL_RX, case=False, regex=True) & (L.amount_som.fillna(0) < RECURRING_MAX_SOM)
    L["eligible"] = (L.score_raw_noncontext > 0) & ~L.recurring_low_value
    # Ko'rsatiladigan ball: 100*(1-exp(-S/20)), S = score_raw (har guruhda eng katta og'irlik + qolganlarining 25% i).
    L["score"] = np.round(100 * (1 - np.exp(-L.score_raw / SCORE_SCALE))).astype(int)
    L["n_signals"] = L.lot_id.map(S.groupby("lot_id").size()).fillna(0).astype(int)
    Sw = S.assign(w=w).sort_values(["lot_id", "w"], ascending=[True, False])
    L["codes"] = L.lot_id.map(Sw.groupby("lot_id").code.agg(",".join)).fillna("")
    Sc = Sw[Sw.code.isin(COMMISSION_CODES)]
    L["codes_commission"] = L.lot_id.map(Sc.groupby("lot_id").code.agg(",".join)).fillna("")
    return L


def build_groups(E, L, B):
    """Ta'riflovchi guruhlar (butun davr bo'yicha, ballga ta'sir qilmaydi):
    R: rad etish tarmog'i yadrosi (juftlik >=2 marta / ikki tomonlama / 3-4 halqa);
    P: doim yutqazadigan juftliklar (bayonnomalar)."""
    lot_info = L.set_index("lot_id")
    groups, gedges, glots = [], [], []
    from app.pipeline.signals import ACCEPTED_STATUSES
    if len(E) and "taker_status" in E:
        E = E[E.taker_status.isin(ACCEPTED_STATUSES)]
    if len(E):
        Eg = E.groupby(["ref", "tak"]).agg(lots=("lot_id", list), n=("lot_id", "size"), amount=("amount_som", "sum"),
                                       ref_name=("ref_name", "first"), tak_name=("tak_name", "first")).reset_index()
        G = nx.DiGraph()
        for r in Eg.itertuples():
            G.add_edge(r.ref, r.tak, n=r.n, amount=r.amount, lots=r.lots, R_name=r.ref_name, T_name=r.tak_name)
        cycles = [c for c in nx.simple_cycles(G, length_bound=4) if len(c) >= 3]
        cyc_edges = {(a, b) for c in cycles for a, b in zip(c, c[1:] + c[:1])}
        core = nx.DiGraph()
        core.add_edges_from((a, b) for a, b, x in G.edges(data=True)
                            if x["n"] >= 2 or G.has_edge(b, a) or (a, b) in cyc_edges)
        tmp = []
        for comp in nx.weakly_connected_components(core):
            H = G.subgraph(comp)
            lots = sum(x["n"] for *_, x in H.edges(data=True))
            rep = sum(x["n"] >= 2 for *_, x in H.edges(data=True))
            recip = sum(1 for a, b in H.edges if a < b and H.has_edge(b, a))
            ncyc = sum(1 for c in cycles if c[0] in comp)
            money = sum(x["amount"] for *_, x in H.edges(data=True))
            sc = (lots + 2 * rep + 3 * recip + 3 * ncyc) * np.log10(1 + money / 1e8)
            tmp.append((sc, comp, H, lots, rep, recip, ncyc, money))
        tmp.sort(key=lambda x: -x[0])
        for i, (sc, comp, H, lots, rep, recip, ncyc, money) in enumerate(tmp, 1):
            gid = f"R{i:02d}"
            names = {}
            for a, b, x in H.edges(data=True):
                names[a], names[b] = x["R_name"], x["T_name"]
                gedges.append(dict(group_id=gid, src=a, dst=b, src_name=x["R_name"], dst_name=x["T_name"],
                                   lots=int(x["n"]), amount_som=float(x["amount"]), lot_ids=list(x["lots"]),
                                   reciprocal=H.has_edge(b, a), in_cycle=(a, b) in cyc_edges))
                for lt in x["lots"]:
                    glots.append(dict(group_id=gid, lot_id=lt, src=a, dst=b, role="refusal"))
            groups.append(dict(group_id=gid, kind="refusal", n_firms=len(comp), lots=int(lots), amount_som=float(money),
                               repeated_pairs=int(rep), reciprocal_pairs=int(recip), cycles=int(ncyc), score=float(sc),
                               members=json.dumps([[k, mask_name(names.get(k, k), k)] for k in comp], ensure_ascii=False),
                               cycle_list=json.dumps([c for c in cycles if c[0] in comp][:10], ensure_ascii=False)))
        # Louvain jamoalari (yo'naltirilmagan, og'irlik = lotlar): >=3 firma va >=3 uzatish bo'lsa belgilanadi
        UG = nx.Graph()
        for a, b, x in G.edges(data=True):
            w0 = UG[a][b]["weight"] if UG.has_edge(a, b) else 0
            UG.add_edge(a, b, weight=w0 + x["n"])
        comms = nx.community.louvain_communities(UG, weight="weight", seed=42) if UG.number_of_edges() else []
        tmpc = []
        for comm in comms:
            H = G.subgraph(comm)
            hand = sum(x["n"] for *_, x in H.edges(data=True))
            if len(comm) >= 3 and hand >= 3:
                money = sum(x["amount"] for *_, x in H.edges(data=True))
                tmpc.append((hand, money, comm, H))
        tmpc.sort(key=lambda x: (-x[0], -x[1]))
        for i, (hand, money, comm, H) in enumerate(tmpc, 1):
            gid = f"C{i:02d}"
            names = {}
            for a, b, x in H.edges(data=True):
                names[a], names[b] = x["R_name"], x["T_name"]
                gedges.append(dict(group_id=gid, src=a, dst=b, src_name=x["R_name"], dst_name=x["T_name"],
                                   lots=int(x["n"]), amount_som=float(x["amount"]), lot_ids=list(x["lots"]),
                                   reciprocal=H.has_edge(b, a), in_cycle=(a, b) in cyc_edges))
                for lt in x["lots"]:
                    glots.append(dict(group_id=gid, lot_id=lt, src=a, dst=b, role="refusal"))
            groups.append(dict(group_id=gid, kind="community", n_firms=len(comm), lots=int(hand), amount_som=float(money),
                               repeated_pairs=int(sum(x["n"] >= 2 for *_, x in H.edges(data=True))),
                               reciprocal_pairs=int(sum(1 for a, b in H.edges if a < b and H.has_edge(b, a))),
                               cycles=int(sum(1 for c in cycles if set(c) <= set(comm))), score=float(hand),
                               members=json.dumps([[k, mask_name(names.get(k, k), k)] for k in comm], ensure_ascii=False),
                               cycle_list=json.dumps([c for c in cycles if set(c) <= set(comm)][:10], ensure_ascii=False)))
    # P guruhlar
    if len(B):
        pairs = {}
        for lot, g in B.groupby("lot_id"):
            g = g.sort_values(["is_winner", "final"], ascending=[False, False]).drop_duplicates("key")
            ks = g.key.tolist()
            for i in range(len(ks)):
                for j in range(i + 1, len(ks)):
                    a, b = sorted((ks[i], ks[j]))
                    winner = ks[i]         # yuqori o'rindagi
                    p = pairs.setdefault((a, b), dict(n=0, aw=0, lots=[]))
                    p["n"] += 1
                    p["aw"] += winner == a
                    p["lots"].append(lot)
        names = dict(zip(B.key, B.firm))
        PG = nx.Graph()
        for (a, b), p in pairs.items():
            if p["n"] >= 2 and (p["aw"] in (0, p["n"])):
                PG.add_edge(a, b, **p)
        tmp = []
        for comp in nx.connected_components(PG):
            H = PG.subgraph(comp)
            lots = sorted({lt for *_, x in H.edges(data=True) for lt in x["lots"]})
            money = float(sum(lot_info.amount_som.get(lt, 0) for lt in lots))
            tmp.append((len(lots), money, comp, H, lots))
        tmp.sort(key=lambda x: (-x[0], -x[1]))
        for i, (n, money, comp, H, lots) in enumerate(tmp, 1):
            gid = f"P{i:02d}"
            for a, b, x in H.edges(data=True):
                win, lose = (a, b) if x["aw"] == x["n"] else (b, a)
                gedges.append(dict(group_id=gid, src=win, dst=lose, src_name=mask_name(names[win], win), dst_name=mask_name(names[lose], lose),
                                   lots=int(x["n"]), amount_som=float(sum(lot_info.amount_som.get(l, 0)
                                                                          for l in x["lots"])),
                                   lot_ids=list(x["lots"]), reciprocal=False, in_cycle=False))
                for lt in x["lots"]:
                    glots.append(dict(group_id=gid, lot_id=lt, src=win, dst=lose, role="cobid_loss"))
            groups.append(dict(group_id=gid, kind="always_loser", n_firms=len(comp), lots=n, amount_som=money,
                               repeated_pairs=H.number_of_edges(), reciprocal_pairs=0, cycles=0, score=float(n),
                               members=json.dumps([[k, mask_name(names.get(k, k), k)] for k in comp], ensure_ascii=False),
                               cycle_list="[]"))
    Gdf = pd.DataFrame(groups)
    GE = pd.DataFrame(gedges)
    GL = pd.DataFrame(glots).drop_duplicates(["group_id", "lot_id", "src", "dst"])
    if len(GL):
        GL = GL.merge(lot_info[["region", "region_name", "amount_som", "customer_name", "dt", "title"]],
                      left_on="lot_id", right_index=True, how="left")
    return Gdf, GE, GL


def build_arcs(Gdf, GL):
    arcs = []
    for gid, g in GL.dropna(subset=["region"]).groupby("group_id"):
        g = g.drop_duplicates("lot_id")
        reg = g.groupby("region").agg(lots=("lot_id", "size"), amount=("amount_som", "sum"))
        if len(reg) < 2:
            continue
        home = reg.sort_values(["lots", "amount"], ascending=False).index[0]
        for code, r in reg.drop(home).iterrows():
            arcs.append(dict(group_id=gid, **{"from": home, "to": code}, lots=int(r.lots), amount_som=float(r.amount)))
    A = pd.DataFrame(arcs, columns=["group_id", "from", "to", "lots", "amount_som"])
    A = A.sort_values(["lots", "amount_som"], ascending=False).head(ARCS_MAX).reset_index(drop=True)
    return A


def monthly_trend(L, S, today):
    months = pd.period_range(today.to_period("M") - 11, today.to_period("M"), freq="M")
    fam = S.code.map({c: s["family"] for c, s in SIGNALS.items()})
    lm = L.set_index("lot_id").dt.dt.to_period("M")
    out = []
    for role, codes in (("inspector", set(SIGNALS)), ("commission", COMMISSION_CODES)):
        sub = S[S.code.isin(codes)].assign(f=fam)
        for m in months:
            lots = lm[lm == m].index
            n = len(lots)
            row = dict(role=role, month=str(m), lots=n)
            for f in FAMILIES:
                hit = sub[(sub.f == f) & sub.lot_id.isin(lots)].lot_id.nunique()
                row[f] = round(hit / n, 4) if n else 0.0
            out.append(row)
    return pd.DataFrame(out)


# ====================================================================== asosiy
def run_scoring(D, L, P, B, near_x, extra=None, TS=None, icppa=None):
    S, pairs, E, cycles = compute_signals(D, L, P, B, near_x, TS, icppa)
    if extra is not None and len(extra):
        S = pd.concat([S, extra[extra.lot_id.isin(L.lot_id)]], ignore_index=True)
    S["family"] = S.code.map({c: s["family"] for c, s in SIGNALS.items()})
    S["weight"] = S.code.map({c: s["weight"] for c, s in SIGNALS.items()})
    L2 = score_lots(L, S)
    return L2, S, pairs, E, cycles


def main(fast=False):
    t0 = time.perf_counter()
    OUT.mkdir(parents=True, exist_ok=True)
    d, labels, pb, plots, ext = load_inputs()
    D, L, P, B, FL, TS = prepare(d, labels, pb, plots, ext)
    extra, cross = neotech_imports(L, ext)
    L["winner_masked"] = [mask_name(n, k) for n, k in zip(L.winner_name, L.w)]
    B["firm_masked"] = [mask_name(n, k) for n, k in zip(B.firm, B.key)]
    reg_rows, REG = registry_imports(L, B)
    if len(reg_rows):
        extra = pd.concat([extra, reg_rows], ignore_index=True)
    log(f"reestr: {len(REG)} lot tekshirilgan, registry_link {len(reg_rows)} ta")
    pu = pu_ranks(L, ext)
    log(f"manba: {d.deals_source.iat[0]}; NeoTech importi: {len(extra)} signal qatori; PU: {int(pu.pu_score.notna().sum())} lot")
    today = D.dt.max()
    log(f"bitimlar {len(D)}, lotlar {len(L)}, bayonnomalar {P.lot_id.nunique()} ({P.source.value_counts().to_dict()}),"
        f" takliflar {len(B)}, bugun {today}")
    near_x, n_cal = calibrate_near_x(P, B, CALIB_CUTOFF.value)
    log(f"yaqin topshirish chegarasi X = {near_x} daqiqa (kalibrlash: {n_cal} ta tasodifiy lot, {CALIB_CUTOFF.date()} gacha)")

    ts = time.perf_counter()
    L, S, pairs, E, cycles = run_scoring(D, L, P, B, near_x, extra, TS, ext.get("icppa_lots"))
    L = L.join(cross, on="lot_id").join(pu, on="lot_id")
    t_full = time.perf_counter() - ts
    log(f"to'liq skoring: {len(L)} lot, {t_full:.1f} s, signal qatorlari {len(S)}")

    # ---- holat, oyna, navbat
    W = contract_window_days(D, today)
    L["has_protocol"] = L.lot_id.isin(P.lot_id)
    L["is_precontract"] = L.deal_status.eq(PRECONTRACT)
    L["age_days"] = ((today - L.dt).dt.total_seconds() / 86400).round(2)
    L["in_window"] = L.is_precontract & (L.age_days <= W)
    L["hours_to_contract"] = np.where(L.in_window, np.maximum(0, W * 24 - L.age_days * 24).round(1), np.nan)
    pool = L[L.in_window & L.eligible].sort_values(["score_raw", "n_signals", "amount_som"], ascending=False)
    L["pool_rank"] = L.lot_id.map(pd.Series(np.arange(1, len(pool) + 1), index=pool.lot_id))
    # To'plam (batch): bir buyurtmachi, bir g'olib, bir xil ishtirokchilar to'plami va bir kunda chiqqan lotlar = bitta
    # holat (case). Bayonnoma bo'lmasa ishtirokchilar to'plami noma'lum -> bo'sh deb olinadi.
    bidders = B.groupby("lot_id").key.agg(lambda s: "|".join(sorted(set(s))))
    bkey = (L.c.astype(str) + "#" + L.w.astype(str) + "#" + L.dt.dt.strftime("%Y-%m-%d") + "#"
            + L.lot_id.map(bidders).fillna(""))
    L["batch_id"] = "B" + pd.Series(pd.factorize(bkey)[0], index=L.index).astype(str).str.zfill(6)
    L["batch_size"] = L.batch_id.map(L.batch_id.value_counts()).astype(int)
    # Holat (case): odatda paket (batch). Agar lotning eng og'ir signali firma tarixiga tayansa (rad etish, bezak,
    # doim 2-o'rinda, juftlik), holat = (signal, firma): bitta firma navbatda bir nechta o'rin egallamasin.
    FIRM_CODES = {"refusal_chain", "decorative_bid", "perennial_runner_up", "always_loser_pair",
                  "nt_commission_concentration", "within_package_cover"}
    S.loc[(S.code == "nt_commission_concentration") & S.anchor.isna(), "anchor"] = S.lot_id.map(L.set_index("lot_id").w)
    Sw = S.assign(w=S.code.map({c: v["weight"] for c, v in SIGNALS.items()}).fillna(0))
    topsig = Sw.sort_values(["w", "code"], ascending=[False, True]).drop_duplicates("lot_id").set_index("lot_id")
    an = topsig[topsig.code.isin(FIRM_CODES) & topsig.anchor.notna()]
    L["case_id"] = L.batch_id
    m = L.in_window & L.lot_id.isin(an.index)
    L.loc[m, "case_id"] = "F|" + L.loc[m, "lot_id"].map(an.anchor).astype(str)   # bitta firma = bitta holat
    pool = pool.assign(batch_id=L.loc[pool.index, "batch_id"], case_id=L.loc[pool.index, "case_id"])
    reps = pool.drop_duplicates("case_id")                      # pool tartibida birinchisi = eng yuqori balli
    reps = reps[reps.score > 0]
    L["case_rank"] = L.lot_id.map(pd.Series(np.arange(1, len(reps) + 1), index=reps.lot_id))
    top_cases = set(reps.head(QUEUE_N).case_id)
    L["in_queue"] = L.in_window & L.case_id.isin(top_cases)
    L["case_size"] = L.case_id.map(L[L.in_window].case_id.value_counts()).fillna(1).astype(int)
    L["queue_rep"] = L.case_rank.le(QUEUE_N)
    # kuzatuv: faqat kontekstdan tashqari signali bor va takroriy kichik baholash bo'lmagan lotlar
    elig_score = L.score.where(L.eligible, 0)
    calib = elig_score[L.dt < CALIB_CUTOFF]
    vals = np.sort(calib[calib > 0].unique())
    T = next((int(v) for v in vals if (calib >= v).mean() <= WATCH_TOP_SHARE), int(vals[-1]) if len(vals) else 1)
    L["in_watch"] = (L.score >= T) & L.eligible
    log(f"faol oyna W = {W} kun; pool {len(pool)} lot; navbat {int(L.queue_rep.sum())} holat ({int(L.in_queue.sum())} lot); kuzatuv chegarasi T = {T} "
        f"(kalibrlash davrida ulushi {(calib >= T).mean():.3f}); populyatsiyada {L.in_watch.mean():.3f}")

    # ---- maskalash va chiqish ustunlari
    L["customer_masked"] = [mask_name(n, "C:" + c) for n, c in zip(L.customer_name, L.c)]
    L["winner_masked"] = [mask_name(n, k) for n, k in zip(L.winner_name, L.w)]
    L["status_uz"] = L.deal_status.map(STATUS_UZ).fillna(L.deal_status)
    B["firm_masked"] = [mask_name(n, k) for n, k in zip(B.firm, B.key)]
    # Himoya: "raw" ustunlarda ham yakka tadbirkor ismlari qolmasin (yuridik shaxslar o'zgarmaydi)
    L["customer_name"] = L.customer_masked
    L["winner_name"] = L.winner_masked
    B["firm"] = B.firm_masked

    Gdf, GE, GL = build_groups(E, L, B)
    A = build_arcs(Gdf, GL)
    lot_groups = GL.groupby("lot_id").group_id.agg(lambda s: ",".join(sorted(set(s)))) if len(GL) else pd.Series(dtype=str)
    L["group_ids"] = L.lot_id.map(lot_groups).fillna("")
    trend = monthly_trend(L, S, today)
    from app.pipeline.eda import build_eda
    eda = build_eda(D, L, S, E, cycles, Gdf, P, B, FL, today)
    (OUT / "eda.json").write_text(json.dumps(eda, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    log("eda:", " | ".join(v["takeaway_uz"] for k, v in eda.items() if isinstance(v, dict) and "takeaway_uz" in v)[:400])

    # regions
    reg = []
    for name, code in REGION_CODES.items():
        x = L[L.region == code]
        lowc = S[S.code == "low_comp_no_drop"].lot_id
        reg.append(dict(code=code, name=name, deals=int(len(x)),
                        low_comp_share=round(float(x.lot_id.isin(lowc).mean()) if len(x) else 0.0, 4),
                        queue_count=int(x.queue_rep.sum()), risky_count=int(x.in_watch.sum()),
                        precontract_window=int(x.in_window.sum())))
    R = pd.DataFrame(reg)

    # today KPI
    day_counts = D.groupby(D.dt.dt.normalize()).lot_id.nunique().sort_index()
    today_n = int(day_counts.iloc[-1])
    prev_n = int(day_counts.iloc[-2]) if len(day_counts) > 1 else None

    # ---- yozish
    # Himoya: yakka tadbirkorning haqiqiy ismi firma kalitida ("N:YTT ...") ham qolmasin
    from app.pipeline.common import is_individual, pseudonym

    from app.pipeline.common import PREMASKED
    ind_names = pd.concat([D[["w", "winner_name"]].rename(columns={"w": "k", "winner_name": "n"}),
                           B[["key", "orig_firm", "firm"]].melt(id_vars="key", value_name="n")[["key", "n"]]
                           .rename(columns={"key": "k"})])
    ind_keys = set(ind_names[ind_names.n.astype(str).map(lambda n_: is_individual(n_) or bool(PREMASKED.match(n_)))].k)

    def mk(k):
        k = str(k)
        if k.startswith("P:"):
            return k
        if k in ind_keys or (k.startswith("N:") and is_individual(k[2:])):
            return "P:" + pseudonym(k)                    # yakka tadbirkor: STIR/JShShIR yoki ism kalitda qolmaydi
        return k
    ind_cust = set(L.loc[L.customer_name.astype(str).map(is_individual), "c"]) | set(
        D.loc[D.customer_name.astype(str).map(is_individual), "c"])
    L["c"] = L.c.map(lambda c_: pseudonym("C:" + str(c_)) if c_ in ind_cust else c_)
    L["w"] = L.w.map(mk)
    B["key"] = B.key.map(mk)
    S["anchor"] = S.anchor.map(lambda a: mk(a) if isinstance(a, str) else a)
    if len(pairs):
        pairs["a_key"] = pairs.a_key.map(mk)
        pairs["b_key"] = pairs.b_key.map(mk)
    for col in ("src", "dst"):
        GE[col] = GE[col].map(mk)
        GL[col] = GL[col].map(lambda a: mk(a) if isinstance(a, str) else a)
    Gdf["members"] = Gdf.members.map(lambda j: json.dumps([[mk(k), n] for k, n in json.loads(j)], ensure_ascii=False))
    Gdf["cycle_list"] = Gdf.cycle_list.map(lambda j: json.dumps([[mk(k) for k in c] for c in json.loads(j)], ensure_ascii=False))
    D["w"] = D.w.map(mk)
    lot_cols = ["lot_id", "trade_id", "deal_id", "title", "customer_name", "customer_masked", "c", "winner_name",
                "winner_masked", "w", "region", "region_name", "sector", "start_amount", "contract_amount", "amount_som",
                "currency", "n_participants", "price_drop", "deal_status", "status_uz", "dt", "first_dt", "n_deals",
                "lot_url", "local_producer", "has_protocol", "is_precontract", "in_window", "age_days",
                "hours_to_contract", "score", "score_raw", "score_sum", "score_raw_noncontext", "eligible", "recurring_low_value", "n_signals", "codes", "codes_commission", "pool_rank", "in_queue", "queue_rep", "case_rank", "batch_id", "batch_size", "case_id", "case_size",
                "in_watch", "group_ids", "nt_cover_pair", "nt_decorative_bidder", "nt_perennial_runner_up", "pu_score",
                "pu_top_pct", "deals_source"]
    Lo = L[lot_cols].rename(columns={"c": "customer_stir", "w": "winner_key", "dt": "protocol_date",
                                     "first_dt": "first_protocol_date"})
    Lo.to_parquet(OUT / "lots.parquet", index=False)
    So = S.copy()
    So["ev_raw"] = So.ev_raw.map(lambda x: json.dumps(x, ensure_ascii=False, default=str))
    So["ev_mask"] = So.ev_mask.map(lambda x: json.dumps(x, ensure_ascii=False, default=str))
    So.to_parquet(OUT / "signals.parquet", index=False)
    Do = D[["lot_id", "deal_id", "dt", "deal_status", "winner_name", "w", "contract_amount", "amount_som",
            "currency"]].copy()
    Do["status_uz"] = Do.deal_status.map(STATUS_UZ).fillna(Do.deal_status)
    Do["winner_masked"] = [mask_name(n, k) for n, k in zip(Do.winner_name, Do.w)]
    Do["winner_name"] = Do.winner_masked
    Do[Do.lot_id.isin(L.lot_id)].to_parquet(OUT / "deals.parquet", index=False)
    B.drop(columns=[c_ for c_ in ("stir", "orig_firm") if c_ in B.columns]).assign(
        submitted=B.submitted.astype("datetime64[ns]")).to_parquet(
        OUT / "bids.parquet", index=False)
    P.to_parquet(OUT / "protocols.parquet", index=False)
    if len(pairs):
        pairs = pairs.assign(history=pairs.history.map(lambda x: json.dumps(x, ensure_ascii=False)),
                             a_masked=[mask_name(n, k) for n, k in zip(pairs.a_name, pairs.a_key)],
                             b_masked=[mask_name(n, k) for n, k in zip(pairs.b_name, pairs.b_key)])
        pairs["a_name"], pairs["b_name"] = pairs.a_masked, pairs.b_masked
    pairs.to_parquet(OUT / "pairs.parquet", index=False)
    Gdf.to_parquet(OUT / "groups.parquet", index=False)
    REG.to_parquet(OUT / "registry.parquet", index=False)
    _sm = [mask_name(n, k) for n, k in zip(GE.src_name, GE.src)]
    _dm = [mask_name(n, k) for n, k in zip(GE.dst_name, GE.dst)]
    GE.assign(lot_ids=GE.lot_ids.map(json.dumps), src_masked=_sm, dst_masked=_dm, src_name=_sm, dst_name=_dm).to_parquet(
        OUT / "group_edges.parquet", index=False)
    GL.to_parquet(OUT / "group_lots.parquet", index=False)
    A.to_parquet(OUT / "arcs.parquet", index=False)
    R.to_parquet(OUT / "regions.parquet", index=False)
    trend.to_parquet(OUT / "trend.parquet", index=False)

    # hit rates
    n_lots, n_prot = len(L), int(L.has_protocol.sum())
    hits = {}
    for c, s in SIGNALS.items():
        k = int(S[S.code == c].lot_id.nunique())
        base = n_prot if s["needs"] == "protocol" else (len(REG) if s["needs"] == "registry" else n_lots)
        hits[c] = dict(lots=k, applicable=base, rate=round(k / base, 4) if base else 0.0)
        pool_k = int(S[(S.code == c) & S.lot_id.isin(pool.lot_id)].lot_id.nunique())
        hits[c]["in_window_lots"] = pool_k

    meta = dict(
        data_as_of=today.isoformat(), today=str(today.date()), lots=n_lots, protocols=n_prot, deals=len(D),
        bids=len(B), protocol_sources=P.source.value_counts().to_dict(),
        new_protocols_today=today_n, new_protocols_prev_day=prev_n,
        new_protocols_delta_pct=round((today_n - prev_n) / prev_n * 100, 1) if prev_n else None,
        queue_n=QUEUE_N, queue_cases=int(L.queue_rep.sum()), queue_lots=int(L.in_queue.sum()),
        batches_in_window=int(L[L.in_window].batch_id.nunique()),
        window_rationale=(f"'Bayonnoma shakllantirilgan' holatidagi {int(L.is_precontract.sum())} lotning median yoshi "
                          f"{L[L.is_precontract].age_days.median():.0f} kun, ko'pi eskirgan. Faol oyna W = {W} kun: oxirgi 90 "
                          f"kunda kunlik bitimlar ichida bu holat ulushi fon darajasiga (<=10%, 3 kunlik o'rtacha) tushadigan "
                          f"yosh. Oynada {int(L.in_window.sum())} lot. Shartnomagacha qolgan soat = W*24 - lot yoshi (taxmin)."),
        watch_rationale=(f"Kuzatuv chegarasi T = {T}: kalibrlash davrida ({CALIB_CUTOFF.date()} gacha) eng yuqori balli "
                         f"~{WATCH_TOP_SHARE:.0%} lotni ajratadigan eng kichik ball (o'sha davrda {(calib >= T).mean():.1%}). "
                         f"Butun to'plamda ulushi {L.in_watch.mean():.1%}."),
        contract_window_days=W, precontract_window_lots=int(L.in_window.sum()),
        precontract_total=int(L.is_precontract.sum()), watch_threshold=T, calib_cutoff=str(CALIB_CUTOFF.date()),
        near_simultaneous_min=near_x, near_x_calib_lots=n_cal,
        red_share_population=round(float(L.in_watch.mean()), 4),
        watch_amount_som=float(L[L.in_window & L.in_watch & ~L.in_queue].amount_som.sum()),
        signals={c: {k: v for k, v in s.items()} for c, s in SIGNALS.items()}, hit_rates=hits,
        score_scale=SCORE_SCALE,
        deals_source=str(D.deals_source.iat[0]), deals_date_from=str(D.dt.min().date()),
        labels_source=FL.labels_source.value_counts().to_dict(),
        neotech_imported=extra.code.value_counts().to_dict() if len(extra) else {},
        pu_lots=int(L.pu_score.notna().sum()),
        attribution=("Ma'lumot: etender.uzex.uz, xarid.icppa.uz (manba ko'rsatilishi shart); bayonnomalar va reestr "
                     "signallari: NeoTech jamoasi (Risk), MIT"),
        score_formula="score = round(100 * (1 - e^(-S/20))), S = score_raw: har guruhda eng katta og'irlik + qolganlarining 25% i, guruhlar qo'shiladi",
        groups=dict(refusal=int((Gdf.kind == "refusal").sum()) if len(Gdf) else 0,
                    community=int((Gdf.kind == "community").sum()) if len(Gdf) else 0,
                    always_loser=int((Gdf.kind == "always_loser").sum()) if len(Gdf) else 0),
        arcs=len(A), refusal_events=len(E), refusal_cycles=len(cycles),
    )
    (OUT / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2, default=str), encoding="utf-8")

    # ---- 10k lot vaqt o'lchovi (ToR: 10 000 taklif 5 daqiqada)
    last = L.sort_values("dt").tail(10_000).lot_id
    D10, L10 = D[D.lot_id.isin(last)], L[L.lot_id.isin(last)].copy()
    P10, B10 = P[P.lot_id.isin(last)], B[B.lot_id.isin(last)]
    ts = time.perf_counter()
    TS10 = TS[TS.lot_id.isin(last)] if TS is not None else None
    L10s, S10, *_ = run_scoring(D10, L10, P10, B10, near_x, None, TS10, ext.get("icppa_lots"))
    t10 = time.perf_counter() - ts
    log(f"10 000 lot skoring: {t10:.1f} s (talab: 300 s) -> {'OK' if t10 < 300 else 'SEKIN'}")
    metrics = dict(
        runtime=dict(full_lots=n_lots, full_seconds=round(t_full, 2), lots_10k=int(len(L10)),
                     seconds_10k=round(t10, 2), bids_10k=int(len(B10)) + int(len(D10)),
                     tor_requirement="10 000 taklif <= 300 s", passed=bool(t10 < 300),
                     note="10k = eng oxirgi 10 000 lot; tarix ham shu 10k ichida (mustaqil ishga tushirish)."),
        hit_rates=hits,
    )
    try:
        from app.pipeline.validation import journalist_eval
        from app.pipeline.common import aggregate_raw
        wmap_ = {c: v["weight"] for c, v in SIGNALS.items()}
        L["score_raw_noreg"] = L.lot_id.map(aggregate_raw(S, wmap_, exclude={"registry_link"})).fillna(0)
        metrics["journalist"] = journalist_eval(L, Path(__file__).resolve().parents[2], REGISTRY_DIR)
        log("jurnalist to'plami:", json.dumps({k: metrics["journalist"].get(k) for k in ("score", "baseline_le2_bidders")},
                                               ensure_ascii=False))
    except Exception as e:
        metrics["journalist"] = dict(error=repr(e))
    if fast:                       # tez rejim: oldingi to'liq qurishdagi validatsiyani saqlab qolamiz
        try:
            old = json.loads((OUT / "metrics.json").read_text(encoding="utf-8"))
            for k in ("validation", "synthetic"):
                if k in old:
                    metrics[k] = dict(old[k], note="oldingi to'liq qurishdan (tez rejim)")
        except Exception:
            pass
    if not fast:
        try:
            from app.pipeline import validation as V
            tv = time.perf_counter()
            metrics["validation"] = dict(
                adversarial=V.adversarial(run_scoring, near_x, today),
                placebo=V.placebo(L, P, B, D, near_x),
                weight_sensitivity=V.weight_sensitivity(L, S))
            log(f"validatsiya ({time.perf_counter() - tv:.0f} s):", json.dumps(
                {k: (v.get("overall") or v.get("signals") or {kk: v[kk] for kk in ("jaccard_mean", "jaccard_min")})
                 for k, v in metrics["validation"].items()}, ensure_ascii=False)[:900])
        except Exception as e:
            import traceback
            traceback.print_exc()
            metrics["validation"] = dict(error=repr(e))
        try:
            from app.pipeline.synthetic import synthetic_check
            metrics["synthetic"] = synthetic_check(D, L, P, B, near_x, today, run_scoring)
            log("sintetik:", json.dumps(metrics["synthetic"]["summary"], ensure_ascii=False))
        except Exception as e:  # sintetik tekshiruv asosiy natijani to'xtatmasin
            metrics["synthetic"] = dict(error=repr(e))
            log("sintetik tekshiruv xatosi:", repr(e))
    try:                           # ochiq ball validatsiyasi (pipeline/points_validation.py)
        from app.pipeline.points_validation import run as points_run
        metrics["points_validation"] = points_run()
    except Exception as e:
        metrics["points_validation"] = dict(error=repr(e))
    (OUT / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    log(f"tayyor: {time.perf_counter() - t0:.1f} s -> {OUT}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--fast", action="store_true")
    main(ap.parse_args().fast)
