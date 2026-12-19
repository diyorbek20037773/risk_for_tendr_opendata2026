"""Halol tekshiruv (metrics.json -> "validation"). Hammasi SINTETIK yoki PLACEBO, haqiqiy aniqlik emas.

(a) Raqib sintetik test. Kartellar "yashirinadi": 3-ishtirokchi halol ko'rinadi, kartel takliflari orasida 3–7% farq
    bor, soxta ishtirokchi 6 xariddan 1 tasini yutadi, takliflar orasida 5–15 daqiqa bo'ladi. Har bir signal bo'yicha
    va umumiy recall o'lchanadi.
(b) Placebo. Bayonnoma takliflarida firmalar lotlar orasida tasodifiy almashtiriladi va juftlik/firma signallarining
    empirik yolg'on ijobiy ulushi hisoblanadi.
(c) Og'irlik sezgirligi. Og'irliklar +-50% tasodifiy o'zgartiriladi va top-20 holatning asosiy top-20 bilan Jaccard
    ustma-ustligi o'lchanadi.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from .common import PRECONTRACT, SIGNALS
from .signals import protocol_signals

ACCEPTED = "Ғолиб томонидан қабул қилинган (Амалга ошган)"


def _gen(rng, today, n_cartel=20, n_control=300, pool_n=150, n_cust=40):
    rd, rp, rb, labels = [], [], [], {}
    pool = [f"SYN-F{i:03d}" for i in range(pool_n)]
    custs = [f"SYN-C{i:02d}" for i in range(n_cust)]
    now = today - pd.Timedelta(hours=2)
    lot_no = [0]

    def lot(firms, ratios, wi, t, status, cust, gaps):
        lot_no[0] += 1
        lid = f"SYN{lot_no[0]:06d}"
        start = 1e8
        order = np.argsort(ratios)
        res_i = int(order[1]) if order[0] == wi else int(order[0])
        rd.append(dict(deal_id=lot_no[0], trade_id=lot_no[0], lot_id=lid, t=t.value, dt=t, w=firms[wi],
                       winner_name=firms[wi], c=cust, customer_name=cust, deal_status=status,
                       amount_som=start * ratios[wi], n_participants=len(firms), price_drop=max(0.0, 1 - ratios[wi]),
                       title="SYN lot", sector="SYN", region=None, currency="Сум", start_amount=start))
        rp.append(dict(lot_id=lid, proto_t=t.value, start=start, group="synthetic", valuation="Eng past narx usuli"))
        sub = t - pd.Timedelta(days=2)
        for i, f in enumerate(firms):
            tot = start * ratios[i]
            rb.append(dict(lot_id=lid, firm=f, key=f, novat=tot / 1.12, vat=tot - tot / 1.12, total=tot, eval=tot / 1.12,
                           tech=None, final=100.0 - 10 * (i != wi), submitted=sub + pd.Timedelta(minutes=float(gaps[i])),
                           is_winner=i == wi, is_reserve=i == res_i, qualified=True))
        return lid

    for i in range(n_cartel):
        A, Bf = f"SYN-CA{i:02d}", f"SYN-CB{i:02d}"
        cc = list(rng.choice(custs, 2, replace=False))
        k = int(rng.integers(6, 13))
        days = sorted(rng.choice(np.arange(10, 400), k, replace=False))
        for d in days:
            C = str(rng.choice(pool))
            wr = rng.uniform(0.85, 0.95)
            phantom_wins = rng.random() < 1 / 6
            r_win, r_ph = wr, min(1.0, wr * (1 + rng.uniform(0.03, 0.07)))
            r_c = min(1.0, wr * (1 + rng.uniform(0.01, 0.12)))
            firms = [A, Bf, C]
            ratios = [r_ph, r_win, r_c] if phantom_wins else [r_win, r_ph, r_c]
            wi = 1 if phantom_wins else 0
            gaps = np.cumsum([0] + list(rng.uniform(5, 15, 2)))
            lot(firms, ratios, wi, now - pd.Timedelta(days=int(d)), ACCEPTED, str(rng.choice(cc)), gaps)
        wr = rng.uniform(0.85, 0.95)
        lid = lot([A, Bf, str(rng.choice(pool))], [wr, min(1.0, wr * (1 + rng.uniform(0.03, 0.07))),
                                                   min(1.0, wr * (1 + rng.uniform(0.01, 0.12)))], 0, now, PRECONTRACT,
                  str(rng.choice(cc)), np.cumsum([0] + list(rng.uniform(5, 15, 2))))
        labels[lid] = 1
    for i in range(n_control):
        for _ in range(int(rng.integers(0, 7))):
            n = int(rng.integers(2, 5))
            firms = list(rng.choice(pool, n, replace=False))
            ratios = list(rng.uniform(0.80, 1.0, n))
            wi = int(np.argmin(ratios))
            lot(firms, ratios, wi, now - pd.Timedelta(days=int(rng.integers(10, 400))), ACCEPTED, str(rng.choice(custs)),
                np.cumsum([0] + list(rng.uniform(1, 600, n - 1))))
        n = int(rng.integers(2, 5))
        firms = list(rng.choice(pool, n, replace=False))
        ratios = list(rng.uniform(0.80, 1.0, n))
        lid = lot(firms, ratios, int(np.argmin(ratios)), now, PRECONTRACT, str(rng.choice(custs)),
                  np.cumsum([0] + list(rng.uniform(1, 600, n - 1))))
        labels[lid] = 0
    D = pd.DataFrame(rd).sort_values(["t", "deal_id"]).reset_index(drop=True)
    L = D.copy()
    L["n_deals"] = 1
    L["first_dt"] = L.dt
    return D, L, pd.DataFrame(rp), pd.DataFrame(rb), labels


def adversarial(run_scoring, near_x, today, seed=11):
    rng = np.random.default_rng(seed)
    D, L, P, B, labels = _gen(rng, today)
    L2, S, *_ = run_scoring(D, L, P, B, near_x)
    tgt = L2[L2.lot_id.isin(labels)].copy()
    tgt["y"] = tgt.lot_id.map(labels)
    tgt["tie"] = rng.random(len(tgt))
    tgt = tgt.sort_values(["score_raw", "n_signals", "tie"], ascending=False).reset_index(drop=True)
    n_c = int(tgt.y.sum())
    base = n_c / len(tgt)
    Sy = S[S.lot_id.isin(labels)]
    per = {}
    for code in SIGNALS:
        lots = set(Sy[Sy.code == code].lot_id)
        per[code] = dict(recall=round(sum(labels[x] for x in lots) / n_c, 3),
                         false_positive_rate=round(sum(1 - labels[x] for x in lots) / (len(tgt) - n_c), 4))
    p20 = float(tgt.head(20).y.mean())
    return dict(
        label="SINTETIK (raqib) — kartellar yashirinadi; haqiqiy aniqlik emas",
        setup=dict(cartels=n_c, controls=len(tgt) - n_c, history_events="6–12 alohida kun, 2 buyurtmachi",
                   honest_third_bidder=True, cartel_bid_gap="3–7%", phantom_wins="1/6", submit_gap_min="5–15",
                   seed=seed),
        overall=dict(precision_at_20=round(p20, 3), recall_at_20=round(float(tgt.head(20).y.sum()) / n_c, 3),
                     lift_at_20=round(p20 / base, 2), any_signal_recall=round(float(((tgt.y == 1) & (tgt.score > 0)).sum()) / n_c, 3),
                     controls_with_any_signal=int(((tgt.y == 0) & (tgt.score > 0)).sum())),
        per_signal={k: v for k, v in per.items() if v["recall"] > 0 or v["false_positive_rate"] > 0},
    )


def placebo(L, P, B, D, near_x, seeds=(1, 2)):
    codes = ("always_loser_pair", "perennial_runner_up", "decorative_bid")
    n_lots = int(P.lot_id.nunique())
    real_rows, _ = protocol_signals(L, P, B, D, near_x, None)
    real = {c: len({r["lot_id"] for r in real_rows if r["code"] == c}) for c in codes}
    runs = []
    for sd in seeds:
        rng = np.random.default_rng(sd)
        Bs = B.copy()
        Bs["key"] = rng.permutation(Bs.key.values)
        Bs["firm"] = Bs.key
        rows, _ = protocol_signals(L, P, Bs, D, near_x, None)
        runs.append({c: len({r["lot_id"] for r in rows if r["code"] == c}) for c in codes})
    out = {}
    for c in codes:
        fp = float(np.mean([r[c] for r in runs]))
        out[c] = dict(real_lots=real[c], placebo_lots_mean=round(fp, 1), placebo_rate=round(fp / n_lots, 4),
                      real_rate=round(real[c] / n_lots, 4))
    return dict(label="PLACEBO — firmalar lotlar orasida tasodifiy almashtirilgan; bu signallarning yolg'on ijobiy darajasi",
                protocol_lots=n_lots, seeds=list(seeds), signals=out)


def weight_sensitivity(L, S, n_top=20, trials=50, seed=5):
    rng = np.random.default_rng(seed)
    from .common import aggregate_raw
    pool = L[L.in_window & L.eligible][["lot_id", "case_id", "n_signals", "amount_som"]].rename(columns={"case_id": "batch_id"})
    s = S[S.lot_id.isin(pool.lot_id)][["lot_id", "code"]]
    base_w = {c: v["weight"] for c, v in SIGNALS.items()}

    def top(wmap):
        raw = aggregate_raw(s, wmap)
        x = pool.assign(raw=pool.lot_id.map(raw).fillna(0))
        x = x[x.raw > 0].sort_values(["raw", "n_signals", "amount_som"], ascending=False)
        return list(dict.fromkeys(x.batch_id))[:n_top]

    b = set(top(base_w))
    jac, stay = [], {k: 0 for k in b}
    for _ in range(trials):
        wm = {c: w * rng.uniform(0.5, 1.5) for c, w in base_w.items()}
        t = set(top(wm))
        jac.append(len(b & t) / len(b | t) if b | t else 1.0)
        for k in b & t:
            stay[k] += 1
    j = np.array(jac)
    return dict(label="Og'irlik sezgirligi: har bir og'irlik +-50% tasodifiy o'zgartirilgan (sintetik bezovtalash)",
                trials=trials, jaccard_mean=round(float(j.mean()), 3), jaccard_min=round(float(j.min()), 3),
                jaccard_p10=round(float(np.percentile(j, 10)), 3),
                stable_cases_80pct=int(sum(v >= 0.8 * trials for v in stay.values())), top_n=n_top)


JOURNALIST_CSV = "research/telegram/revizor_cases_share_min.csv"


def _auc(score, y):
    """Mann–Whitney AUC, teng ballar uchun o'rtacha rang."""
    s = pd.Series(score).astype(float)
    r = s.rank(method="average")
    y = np.asarray(y).astype(bool)
    n1, n0 = y.sum(), (~y).sum()
    if n1 == 0 or n0 == 0:
        return None
    return float((r[y].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def _recall_at(score, y, frac):
    """Eng yuqori frac ulushdagi lotlar orasida ijobiylar ulushi (teng ballar chegarada proporsional)."""
    s = pd.Series(score).astype(float).values
    y = np.asarray(y).astype(bool)
    k = frac * len(s)
    out, taken = 0.0, 0.0
    for v in np.sort(np.unique(s))[::-1]:
        m = s == v
        n = m.sum()
        if taken + n <= k:
            out += y[m].sum()
            taken += n
        else:
            out += y[m].sum() * (k - taken) / n
            break
    return float(out / y.sum()) if y.sum() else None


def journalist_eval(L, root, registry_dir=None):
    """Jurnalist (@revizor_uzb) tekshirgan lotlar — ZAIF YORLIQ. Ijobiy = shu lotlar, qolgan barcha lotlar = salbiy."""
    import io
    p = Path(root) / JOURNALIST_CSV
    if not p.exists():
        return dict(error="fayl yo'q")
    txt = p.read_text(encoding="utf-8-sig")
    x = pd.read_csv(io.StringIO(txt), engine="python", on_bad_lines="skip", dtype=str)
    x = x[x.trade_id.str.fullmatch(r"\d+", na=False)]
    tids = set(x.trade_id.astype(int))
    y = L.trade_id.isin(tids).values
    base = (L.n_participants <= 2).astype(int).values
    out = dict(label="jurnalist tekshirgan lotlar (zaif yorliq): ijobiy = @revizor_uzb lotlari, salbiy = qolgan barcha lotlar",
               positives=int(y.sum()), lots=int(len(L)))
    for name, sc in (("score", L.score_raw.values), ("baseline_le2_bidders", base)):
        out[name] = dict(auc=round(_auc(sc, y), 3), recall_at_5pct=round(_recall_at(sc, y, 0.05), 3),
                         recall_at_25pct=round(_recall_at(sc, y, 0.25), 3))
    out["score"]["positives_in_watch"] = int((y & L.in_watch.values).sum())
    out["score"]["positives_in_queue"] = int((y & L.in_queue.values).sum())
    if "score_raw_noreg" in L:
        out["score_without_registry"] = dict(auc=round(_auc(L.score_raw_noreg.values, y), 3),
                                             recall_at_5pct=round(_recall_at(L.score_raw_noreg.values, y, 0.05), 3))
        out["population_note"] = ("Reestr faqat namunadagi ~208 lotda tekshirilgan (asosan jurnalist holatlari va moslangan "
                                  "nazorat), shuning uchun reestr bilan populyatsiya AUC i optimistik (bir tomonlama).")
    # moslangan holat-nazorat namunasi (reestr tekshirilgan lotlar)
    if registry_dir is not None:
        lk_p = Path(registry_dir) / "links.csv"
        if lk_p.exists():
            lk = pd.read_csv(lk_p)
            lk = lk[lk.status == "evaluated"]
            m = L[["trade_id", "score_raw", "n_participants"] + (["score_raw_noreg"] if "score_raw_noreg" in L else [])]
            cc = lk.merge(m, on="trade_id", how="inner")
            yc = (cc.group == "case").values
            cc["any_link"] = pd.to_numeric(cc.any_link.map(lambda v: 1.0 if str(v) in ("True", "1", "1.0") else 0.0))
            blk = dict(label="Moslangan holat-nazorat (reestr tekshirilgan lotlar): holat = jurnalist loti, nazorat = oy, "
                             "ishtirokchilar, buyurtmachi turi va narx pasayishi bo'yicha moslangan oddiy lot",
                       cases=int(yc.sum()), controls=int((~yc).sum()))
            blk["registry_any_link"] = dict(auc=round(_auc(cc.any_link.values, yc), 3),
                                            sensitivity=round(float(cc[yc].any_link.mean()), 3),
                                            false_positive_rate=round(float(cc[~yc].any_link.mean()), 3))
            if "score_raw_noreg" in cc:
                blk["score_without_registry"] = dict(auc=round(_auc(cc.score_raw_noreg.values, yc), 3))
            blk["score_with_registry"] = dict(auc=round(_auc(cc.score_raw.values, yc), 3))
            blk["baseline_le2_bidders"] = dict(auc=round(_auc((cc.n_participants <= 2).astype(int).values, yc), 3),
                                               note="nazorat ishtirokchilar soni bo'yicha moslangan, shuning uchun bu belgi bu yerda ajrata olmaydi")
            out["case_control_registry"] = blk
    return out
