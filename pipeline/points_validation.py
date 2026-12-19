"""Ochiq ball tizimining (api/points.py) validatsiyasi: jurnalist holatlari vs moslangan nazorat.

To'plam: research/registry_test/sample.csv + links.csv, status == "evaluated" (holat 112, nazorat 96):
g'olib va 2-o'rindagi firma ikkalasi yuridik shaxs, orginfo.uz reestri ikkalasi uchun olingan.
- A-C guruhlari va "30 kun ichida": links.csv dagi moslik ustunlari (xeshlangan reestr solishtiruvi);
- "yangi juftlik": pipeline/risk_cases.History (88 945 bitim, faqat bayonnoma sanasigacha bo'lgan yutuqlar);
- "dam olish kuni": sample.csv dagi bayonnoma sanasi.
Ball: api/points.score_fields (ilovadagi bilan bir xil funksiya). Ishonch oralig'i: Wilson 95%.
Natija: data/metrics.json -> "points_validation". Shaxs ma'lumoti yo'q (faqat ulushlar).

Ishga tushirish (loyiha ildizidan):  python -m app.pipeline.points_validation
"""
from __future__ import annotations

import json
import math
from datetime import datetime

import pandas as pd

from app.api.points import GROUPS, score_fields
from app.pipeline.common import ROOT
from app.pipeline.risk_cases import DATA, History

REG = ROOT / "research" / "registry_test"
REG_COLS = ["same_founder", "same_director", "cross_role", "same_phone", "same_email", "same_address_house",
            "reg_within_30d"]


def wilson(k: int, n: int, z: float = 1.959964):
    if n == 0:
        return None, None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return round(max(0.0, c - h), 4), round(min(1.0, c + h), 4)


def _truthy(v) -> bool:
    return str(v).strip().lower() in ("true", "1", "1.0")


def _share(k, n):
    lo, hi = wilson(k, n)
    return dict(k=int(k), n=int(n), share=round(k / n, 4) if n else None, ci95=[lo, hi])


def run() -> dict:
    links = pd.read_csv(REG / "links.csv", dtype=str)
    sample = pd.read_csv(REG / "sample.csv", dtype=str)[["trade_id", "protocol_date"]]
    ev = links[links.status == "evaluated"].merge(sample, on="trade_id", how="left")
    L = pd.read_parquet(DATA / "lots.parquet")
    B = pd.read_parquet(DATA / "bids.parquet", columns=["lot_id", "key"])
    P = pd.read_parquet(DATA / "protocols.parquet", columns=["lot_id", "proto_dt"]).drop_duplicates("lot_id")
    H = History(L, B, P)

    rows = []
    for x in ev.itertuples():
        dt = pd.Timestamp(x.protocol_date) if isinstance(x.protocol_date, str) and x.protocol_date else None
        state = {c: _truthy(getattr(x, c)) for c in REG_COLS}
        if _truthy(x.same_address_exact):
            state["same_address_house"] = True
        hit, _ = H.evaluate("S:" + str(x.winner_stir).strip(), "S:" + str(x.reserve_stir).strip(), dt)
        state["new_pair"] = bool(hit) if hit is not None else None
        state["weekend"] = bool(dt is not None and dt.dayofweek >= 5)
        p = score_fields(state)
        rows.append(dict(group=x.group, total=p["total"], np_unknown=hit is None,
                         **{g["key"]: g["points"] > 0 for g in p["groups"]}))
    R = pd.DataFrame(rows)

    out = {}
    for grp, name in (("case", "cases"), ("control", "controls")):
        g = R[R.group == grp]
        n = len(g)
        out[name] = dict(
            n=n,
            ge40=_share(int((g.total >= 40).sum()), n),
            ge20=_share(int((g.total >= 20).sum()), n),
            mean_points=round(float(g.total.mean()), 2) if n else None,
            by_group={k: _share(int(g[k].sum()), n) for k in ("A", "B", "C", "D")},
            new_pair_not_computable=int(g.np_unknown.sum()),
        )
    c, k = out["cases"], out["controls"]
    lift = (lambda a, b: round(a / b, 1) if b else None)
    return dict(
        computed_at=datetime.now().isoformat(timespec="seconds"),
        population="research/registry_test: jurnalist holatlari (@revizor_uzb) vs moslangan nazorat, "
                   "g'olib va 2-o'rindagi firma reestri ikkalasi uchun olingan lotlar (status=evaluated)",
        scheme={g["key"]: dict(label=g["label"], fields={f: p for f, _, p in g["fields"]}) for g in GROUPS},
        rule="har guruhda eng katta ball, guruhlar yig'indisi (max 100); >=40 Ko'rish kerak, 20-39 Kuzatuv",
        cases=c, controls=k,
        lift=dict(ge40=lift(c["ge40"]["share"], k["ge40"]["share"]), ge20=lift(c["ge20"]["share"], k["ge20"]["share"])),
        ci="Wilson 95%",
        sources=["research/registry_test/sample.csv", "research/registry_test/links.csv",
                 "app/data/deals.parquet (yangi juftlik, faqat oldingi yutuqlar)"],
        privacy="faqat ulushlar; shaxs ismlari, manzil, telefon, email yo'q",
    )


def write() -> dict:
    res = run()
    mp = DATA / "metrics.json"
    m = json.loads(mp.read_text(encoding="utf-8")) if mp.exists() else {}
    m["points_validation"] = res
    mp.write_text(json.dumps(m, ensure_ascii=False, indent=2), encoding="utf-8")
    return res


if __name__ == "__main__":
    r = write()
    for g in ("cases", "controls"):
        x = r[g]
        print(g, x["n"], "ge40", x["ge40"], "ge20", x["ge20"], "by_group", {k: v["k"] for k, v in x["by_group"].items()})
    print("lift", r["lift"])
