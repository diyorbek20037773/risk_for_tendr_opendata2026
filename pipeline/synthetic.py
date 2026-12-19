"""SINTETIK tekshiruv: sun'iy kartel va raqobatli lotlar yaratib, navbatning precision@k va lift ini o'lchaydi.

Diqqat: bu haqiqiy aniqlik EMAS. Kartel naqshlari (juftlik tarixi, bezak taklif, zahira g'olib, yaqin topshirish)
signallar izlaydigan naqshlardan olingan, shuning uchun natija optimistik. Shovqin uchun: har bir naqsh kartelda
faqat 50% ehtimol bilan bor, tarix uzunligi tasodifiy (1-4), raqobatli lotlarda ham tasodifan o'xshash holatlar
(bir xil firmalar takror uchrashishi, startga yaqin takliflar, yaqin vaqtda topshirish) bo'ladi.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .common import PRECONTRACT

N_CARTEL, N_CONTROL, POOL_FIRMS = 20, 200, 120


def _lot(rows_d, rows_p, rows_b, lot_id, t, firms, ratios, winner_i, reserve_i, sub_times, status, start, cust):
    n = len(firms)
    win = firms[winner_i]
    wr = ratios[winner_i]
    rows_d.append(dict(deal_id=len(rows_d) + 1, trade_id=len(rows_d) + 1, lot_id=lot_id, t=t.value, dt=t,
                       w=win, winner_name=win, c=cust, customer_name=cust, deal_status=status,
                       amount_som=start * wr, n_participants=n, price_drop=max(0.0, 1 - wr),
                       title="SYN lot", sector="SYN", region=None, currency="Сум", start_amount=start))
    rows_p.append(dict(lot_id=lot_id, proto_t=t.value, start=start, group="synthetic", valuation="Eng past narx usuli"))
    for i, f in enumerate(firms):
        tot = start * ratios[i]
        rows_b.append(dict(lot_id=lot_id, firm=f, key=f, novat=tot / 1.12, vat=tot - tot / 1.12, total=tot,
                           eval=tot / 1.12, tech=50.0, final=100.0 - 10 * (i != winner_i) - i,
                           submitted=sub_times[i], is_winner=i == winner_i, is_reserve=i == reserve_i,
                           qualified=True))


def synthetic_check(D, L, P, B, near_x, today, run_scoring, seed=7):
    rng = np.random.default_rng(seed)
    rd, rp, rb = [], [], []
    labels = {}
    pool = [f"SYN-F{i:03d}" for i in range(POOL_FIRMS)]
    now = today - pd.Timedelta(hours=2)

    def times(base, n, close):
        if close:
            gaps = rng.integers(0, near_x + 1, n - 1)
        else:
            gaps = rng.integers(5, 3000, n - 1)
        out = [base]
        for g in gaps:
            out.append(out[-1] + pd.Timedelta(minutes=int(g)))
        return out

    lot_no = 0
    # kartellar
    for i in range(N_CARTEL):
        A, Bf = f"SYN-CA{i:02d}", f"SYN-CB{i:02d}"
        pat = dict(pair=rng.random() < 0.5, cover=rng.random() < 0.5, close=rng.random() < 0.5,
                   runner=rng.random() < 0.5)
        k = int(rng.integers(1, 5))
        for j in range(k):
            lot_no += 1
            t = now - pd.Timedelta(days=int(rng.integers(10, 180)))
            extra = list(rng.choice(pool, 1))
            firms = [A, Bf] + extra if pat["pair"] else [A, extra[0], Bf]
            wr = rng.uniform(0.85, 0.95)
            br = rng.uniform(0.99, 1.0) if pat["cover"] else rng.uniform(wr, 1.0)
            ratios = [wr, br, rng.uniform(wr, 1.0)] if pat["pair"] else [wr, rng.uniform(wr, 1.0), br]
            bi = 1 if pat["pair"] else 2
            _lot(rd, rp, rb, f"SYN{lot_no:05d}", t, firms, ratios, 0, bi if pat["runner"] else (3 - bi),
                 times(t - pd.Timedelta(days=3), 3, False), "Ғолиб томонидан қабул қилинган (Амалга ошган)", 1e8,
                 f"SYN-C{lot_no}")
        lot_no += 1
        lid = f"SYN{lot_no:05d}"
        labels[lid] = (1, pat, k)
        _lot(rd, rp, rb, lid, now, [A, Bf], [rng.uniform(0.9, 1.0), rng.uniform(0.98, 1.0)], 0, 1,
             times(now - pd.Timedelta(days=2), 2, pat["close"]), PRECONTRACT, 1e8, f"SYN-C{lot_no}")
    # raqobatli (nazorat) lotlar: umumiy firma hovuzidan, tarix ham tasodifiy
    for i in range(N_CONTROL):
        for j in range(int(rng.integers(0, 4))):
            lot_no += 1
            t = now - pd.Timedelta(days=int(rng.integers(10, 180)))
            n = int(rng.integers(2, 5))
            firms = list(rng.choice(pool, n, replace=False))
            wr = rng.uniform(0.75, 1.0)
            ratios = [wr] + list(rng.uniform(wr, 1.0, n - 1))
            _lot(rd, rp, rb, f"SYN{lot_no:05d}", t, firms, ratios, 0, 1, times(t - pd.Timedelta(days=3), n, rng.random() < 0.05),
                 "Ғолиб томонидан қабул қилинган (Амалга ошган)", 1e8, f"SYN-C{lot_no}")
        lot_no += 1
        lid = f"SYN{lot_no:05d}"
        labels[lid] = (0, None, 0)
        n = int(rng.integers(2, 5))
        firms = list(rng.choice(pool, n, replace=False))
        wr = rng.uniform(0.75, 1.0)
        _lot(rd, rp, rb, lid, now, firms, [wr] + list(rng.uniform(wr, 1.0, n - 1)), 0, 1,
             times(now - pd.Timedelta(days=2), n, rng.random() < 0.05), PRECONTRACT, 1e8, f"SYN-C{lot_no}")

    Ds = pd.DataFrame(rd).sort_values(["t", "deal_id"]).reset_index(drop=True)
    Ls = Ds.copy()
    Ls["n_deals"] = 1
    Ls["first_dt"] = Ls.dt
    Ps, Bs = pd.DataFrame(rp), pd.DataFrame(rb)
    Ls2, Ss, *_ = run_scoring(Ds, Ls, Ps, Bs, near_x)
    tgt = Ls2[Ls2.lot_id.isin(labels)].copy()
    tgt["y"] = tgt.lot_id.map(lambda x: labels[x][0])
    tgt["tie"] = rng.random(len(tgt))
    tgt = tgt.sort_values(["score_raw", "n_signals", "tie"], ascending=False).reset_index(drop=True)
    base = N_CARTEL / (N_CARTEL + N_CONTROL)
    out = {}
    for k in (10, 20, 40):
        p = float(tgt.head(k).y.mean())
        out[f"precision@{k}"] = round(p, 3)
        out[f"lift@{k}"] = round(p / base, 2)
    out["recall@20"] = round(float(tgt.head(20).y.sum() / N_CARTEL), 3)
    out["cartels_with_any_signal"] = int(((tgt.y == 1) & (tgt.score > 0)).sum())
    out["controls_with_any_signal"] = int(((tgt.y == 0) & (tgt.score > 0)).sum())
    fired = {}
    for code, s in Ss[Ss.lot_id.isin(labels)].groupby("code").lot_id:
        fired[code] = dict(cartel=int(sum(labels[x][0] for x in s)), control=int(sum(1 - labels[x][0] for x in s)))
    return dict(
        label="SINTETIK — signallar izlaydigan naqshlar sun'iy kiritilgan; haqiqiy aniqlik emas",
        setup=dict(cartels=N_CARTEL, controls=N_CONTROL, base_rate=round(base, 4), pattern_prob=0.5,
                   history_len="1-4", near_x_min=near_x, seed=seed),
        summary=out, fired_by_signal=fired)
