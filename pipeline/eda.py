"""EDA bloklari (/api/eda): faqat o'zimizning ma'lumotdan hisoblanadi, har blokda o'zbekcha xulosa (o'nlik vergul)."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .common import PROC, REGION_CODES, mask_name

BUNCH_T = 25_000
BUNCH_LO, BUNCH_HI, BUNCH_W = 23_000, 27_000, 250


def pct(x, nd=1):
    return f"{x * 100:.{nd}f}".replace(".", ",") + "%"


def num(x, nd=2):
    return f"{x:.{nd}f}".replace(".", ",")


def build_eda(D, L, S, E, cycles, Gdf, P, B, labels, today):
    lowc = set(S[S.code == "low_comp_no_drop"].lot_id)
    L = L.copy()
    L["lowc"] = L.lot_id.isin(lowc)
    out = dict(data_as_of=today.isoformat())

    # a. raqobat egri chizig'i
    x = L[L.price_drop >= 0].copy()
    x["n"] = x.n_participants.clip(upper=8).map(lambda v: "8+" if v >= 8 else str(int(v)))
    rows = []
    for n in [str(i) for i in range(1, 8)] + ["8+"]:
        g = x[x.n == n]
        rows.append(dict(n=n, lots=int(len(g)), median_drop=round(float(g.price_drop.median()), 4) if len(g) else 0.0))
    m12 = float(x[x.n_participants <= 2].price_drop.median())
    m4 = float(x[x.n_participants >= 4].price_drop.median())
    out["competition_curve"] = dict(rows=rows, takeaway_uz=(
        f"1–2 ishtirokchili lotlarda median narx pasayishi {pct(m12)}, 4 va undan ko'p ishtirokchida {pct(m4)}: "
        f"raqobat qancha ko'p bo'lsa, narx shuncha tushadi."))

    # b. kam raqobat: viloyat va soha
    by_region = []
    for name, code in REGION_CODES.items():
        g = L[L.region == code]
        by_region.append(dict(code=code, name=name, lots=int(len(g)), share=round(float(g.lowc.mean()), 4) if len(g) else 0.0))
    by_region.sort(key=lambda r: -r["share"])
    sec = L.dropna(subset=["sector"]).groupby("sector").agg(lots=("lot_id", "size"), share=("lowc", "mean")).reset_index()
    sec = sec[sec.lots >= 200].sort_values("share", ascending=False).head(10)
    by_sector = [dict(sector=r.sector, lots=int(r.lots), share=round(float(r.share), 4)) for r in sec.itertuples()]
    out["low_competition"] = dict(
        definition="<=2 ishtirokchi va narx pasayishi <1% bo'lgan lotlar ulushi.",
        by_region=by_region, by_sector=by_sector, takeaway_uz=(
            f"Kam raqobat eng ko'p {by_region[0]['name']} ({pct(by_region[0]['share'])}) va eng kam "
            f"{by_region[-1]['name']} ({pct(by_region[-1]['share'])}) viloyatida; sohalar ichida "
            f"{by_sector[0]['sector']} ({pct(by_sector[0]['share'])}) birinchi."))

    # c. 25 000 BHM chegarasi atrofida to'planish
    lab = labels.set_index("deal_id")
    u = D[D.currency == "Сум"].copy()
    u["bhm"] = u.deal_id.map(lab.bhm)
    u = u.dropna(subset=["bhm"])
    u["r"] = u.start_amount / u.bhm
    edges = np.arange(BUNCH_LO, BUNCH_HI + BUNCH_W, BUNCH_W)
    cnt, _ = np.histogram(u.r, bins=edges)
    below = int(((u.r >= BUNCH_T * 0.98) & (u.r < BUNCH_T)).sum())
    above = int(((u.r >= BUNCH_T) & (u.r < BUNCH_T * 1.02)).sum())
    bhm_rows = [dict(bhm_som=float(b), from_=str(g.dt.min().date()), to=str(g.dt.max().date()), deals=int(len(g)))
                for b, g in u.groupby("bhm")]
    for r in bhm_rows:
        r["from"] = r.pop("from_")
    ratio = below / above if above else float("inf")
    out["bunching"] = dict(
        threshold_bhm=BUNCH_T, bin_width_bhm=BUNCH_W,
        bins=[dict(**{"from": int(a), "to": int(b)}, count=int(c)) for a, b, c in zip(edges[:-1], edges[1:], cnt)],
        below_2pct=below, above_2pct=above, bhm_assumptions=bhm_rows,
        note=("Faqat so'mdagi bitimlar. BHM (bazaviy hisoblash miqdori) bayonnoma sanasidagi qiymat; qiymatlar jadvali "
              "FARAZ (rasmiy manba bilan tekshirilmagan, analysis/04_markets.py). Nisbat = boshlang'ich narx / BHM."),
        takeaway_uz=(f"25 000 BHM chegarasidan 2% pastda {below} ta, 2% yuqorida {above} ta lot "
                     f"({num(ratio, 1)} barobar farq): xaridni chegaradan pastga tushirish uchun bo'lishga shubha "
                     f"bor, tekshirish kerak."))

    # d. dekabr effekti
    mon = L.groupby(L.dt.dt.month).agg(lots=("lot_id", "size"), share=("lowc", "mean"))
    dec = float(L[L.dt.dt.month == 12].lowc.mean())
    rest = float(L[L.dt.dt.month != 12].lowc.mean())
    out["december"] = dict(
        rows=[dict(month=int(mn), lots=int(r.lots), low_comp_share=round(float(r.share), 4)) for mn, r in mon.iterrows()],
        december_share=round(dec, 4), rest_share=round(rest, 4), delta_pp=round((dec - rest) * 100, 2),
        takeaway_uz=(f"Dekabrda kam raqobatli lotlar ulushi {pct(dec)}, qolgan oylarda {pct(rest)} "
                     f"({num((dec - rest) * 100, 1)} foiz punkt farq): yil oxirida shoshilinch xarid."))

    # e. rotatsiya (net_rotation.csv, butun davr bo'yicha ta'riflovchi)
    rot = pd.read_csv(PROC / "net_rotation.csv", encoding="utf-8-sig")
    sig = rot[rot.flag.astype(bool) & (rot.p_value <= 0.1)].sort_values("score", ascending=False)
    ex = []
    for r in sig.head(3).itertuples():
        ex.append(dict(customer=mask_name(r.customer), deals=int(r.deals), k=int(r.k), p_value=round(float(r.p_value), 3),
                       pattern=str(r.pattern)[:24], firms=[mask_name(f.strip()) for f in str(r.firms).split(";")]))
    out["rotation"] = dict(
        customers_tested=int(len(rot)), significant=int(len(sig)), p_threshold=0.1, examples=ex,
        takeaway_uz=(f"15+ lotli {len(rot)} ta buyurtmachidan {len(sig)} tasida 2–4 firma navbatma-navbat yutgan "
                     f"(p <= 0,1); bu butun davr bo'yicha ta'riflovchi natija, lot balli esa faqat oldingi "
                     f"ma'lumotdan hisoblanadi."))

    # f. rad etish zanjirlari
    pairs = E.groupby(["ref", "tak"]).size()
    pset = set(pairs.index)
    recip = sum(1 for a, b in pset if a < b and (b, a) in pset)
    out["refusal_chains"] = dict(
        lots=int(E.lot_id.nunique()), pairs=int(len(pairs)), repeated_pairs=int((pairs >= 2).sum()),
        reciprocal_pairs=int(recip), cycles=int(len(cycles)),
        groups=int((Gdf.kind == "refusal").sum()) if len(Gdf) else 0,
        takeaway_uz=(f"{E.lot_id.nunique()} ta lotda g'olib rad etib, lot boshqa firmaga o'tgan; "
                     f"{int((pairs >= 2).sum())} ta juftlik takrorlangan, {recip} tasi ikki tomonlama, "
                     f"{len(cycles)} ta yopiq halqa bor."))

    # g. bayonnoma skrini (aylana bo'lmagan shakl), birlashgan bayonnoma bazasidan
    bb = B.merge(P[["lot_id", "start", "group"]], on="lot_id")
    bb["tot"] = bb.total.where(bb.total > 0, bb.novat.fillna(0) + bb.vat.fillna(0))
    bb["ratio"] = bb.tot / bb.start
    bb = bb[bb.ratio > 0]
    rows = []
    for lot, g in bb.groupby("lot_id"):
        w = g[g.is_winner]
        lo = g[~g.is_winner]
        if len(g) < 2 or not len(w) or not len(lo):
            continue
        rows.append(dict(group=g.group.iat[0], wr=float(w.ratio.iat[0]), lmax=float(lo.ratio.max())))
    pr = pd.DataFrame(rows)
    pr = pr[pr.wr <= 0.95]
    pr["cover"] = pr.lmax >= 0.99
    names = {"neotech": "NeoTech to'liq namuna", "random": "tasodifiy (o'zimiz)", "refusal": "rad etish (o'zimiz)",
             "sleepy": "narx tushmagan (o'zimiz)", "risk_demo": "Risk demo"}
    by_group = [dict(group=g, group_name=names.get(g, g), lots=int(len(x)), share=round(float(x.cover.mean()), 4))
                for g, x in pr.groupby("group")]
    allsh = float(pr.cover.mean()) if len(pr) else 0.0
    sh = {r["group"]: r["share"] for r in by_group}
    out["protocol_screens"] = dict(
        definition=("G'olib narxni >=5% tushirgan (g'olib/start <= 0,95) va >=2 taklifli lotlarda yutqazgan "
                    "ishtirokchi boshlang'ich narxning >=99% ida taklif bergan lotlar ulushi. 'sleepy' guruhi "
                    "ta'rifiga ko'ra (g'olib narxni <1% tushirgan) bu shartga kirmaydi."),
        by_group=by_group, overall_share=round(allsh, 4), lots=int(len(pr)),
        takeaway_uz=(f"G'olib narxni >=5% tushirgan {len(pr)} ta bayonnomali lotda 'bezak' taklif ulushi {pct(allsh)} "
                     f"(NeoTech namunasida {pct(sh.get('neotech', 0))}, o'zimizning tasodifiy namunada "
                     f"{pct(sh.get('random', 0))}). Bu belgi lot emas, firma darajasida (takrorlansa) ishlatiladi."))
    return out
