"""/api/map/events — bosh sahifa xaritasi uchun haqiqiy hodisalar (faqat o'qish, faqat inspektor).

Har bir vizual ma'lumotga tayanadi:
- regions: viloyat rangi = so'nggi 90 kunda <=2 ishtirokchili lotlar ulushi (lots.parquet, n_participants);
  faol oyna (meta.contract_window_days) bo'yicha lotlar, navbat holatlari va guruhlar soni.
- arcs: arcs.parquet dagi BARCHA yoylar. Yo'nalish vaqt bo'yicha: guruh avval qaysi viloyatda lot yutgan bo'lsa,
  o'sha yerdan keyingisiga (group_lots.parquet, dt). Ikkala viloyatda ham qatnashgan firmalar nomi bilan.
- pulses: bugungi inspektor navbati (/api/queue bilan bir xil merged_queue, agent qatorlari ham), komissiyadan
  kelganlar belgilanadi; viloyati noma'lum agent qatorlari xaritaga chiqmaydi.
- days: faol oynadagi har kun: yangi bayonnomalar va signalli lotlar soni, viloyatlar bo'yicha.
"""
from __future__ import annotations

import json

import pandas as pd
from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/api/map", tags=["map"])

LOW_COMP_MAX = 2      # <=2 ishtirokchi = past raqobat
FILL_DAYS = 90        # rang uchun davr: 16 kunlik oynada ko'p viloyatda 2-20 lot, ulush shovqinli


@router.get("/events")
def map_events(role: str = "inspector", masked: int = 1):
    if role == "commission":
        raise HTTPException(403, "Xarita hodisalari faqat inspektor uchun.")
    from app.api.main import agent_version, cached_json  # kech import: main shu routerni ulaydi
    return cached_json(("map_events", bool(masked), agent_version("inspector")), lambda: _build(bool(masked)))


def _build(m: bool):
    from app.api.main import merged_queue, store, _clean
    from app.pipeline.common import mask_name

    meta = store.meta
    L = store.L
    today = pd.Timestamp(meta["today"])
    W = int(meta.get("contract_window_days") or 16)
    win = L[L.in_window]
    pdate = win.first_protocol_date.fillna(win.protocol_date)
    w_from = pdate.min().normalize() if len(win) else today - pd.Timedelta(days=W)

    # ---------------- navbat (bugungi holatlar)
    q = merged_queue("inspector", masked=int(m))
    pulses = [dict(lot_id=x["lot_id"], region=x["region"], score=x["score"], from_commission=bool(x["from_commission"]),
                   case_size=int(x.get("batch_size") or 1), status=x.get("status"), title=x["title"],
                   source=x.get("source") or "risk", agent=bool(x.get("agent")))
              for x in q if not (x.get("source") == "agent" and not x["region"])]
    qc: dict[str, int] = {}
    for p in pulses:
        if p["region"]:
            qc[p["region"]] = qc.get(p["region"], 0) + 1

    # ---------------- viloyatlar
    recent = L[L.protocol_date >= today - pd.Timedelta(days=FILL_DAYS)]
    GL = store.GL.dropna(subset=["region"])
    rings_by_region = GL.groupby("region").group_id.agg(lambda s: sorted(set(s))).to_dict()
    regions = []
    for r in store.regions.itertuples():
        rc = recent[recent.region == r.code]
        wc = win[win.region == r.code]
        regions.append(dict(
            code=r.code, name=r.name,
            lots_90d=int(len(rc)), low_comp_90d=int((rc.n_participants <= LOW_COMP_MAX).sum()),
            low_comp_share=round(float((rc.n_participants <= LOW_COMP_MAX).mean()), 4) if len(rc) else None,
            window_lots=int(len(wc)), window_low_comp=int((wc.n_participants <= LOW_COMP_MAX).sum()),
            window_signal_lots=int((wc.score > 0).sum()),
            queue_cases=qc.get(r.code, 0),
            rings=len(rings_by_region.get(r.code, [])),
        ))

    # ---------------- yoylar
    names = {}
    for g in store.G.itertuples():
        for k, n in json.loads(g.members):
            names[k] = mask_name(n, k) if m else n
    arcs = []
    for a in store.arcs.to_dict("records"):
        gid, ra, rb = a["group_id"], a["from"], a["to"]
        g = store.G.loc[gid]
        gl = GL[GL.group_id == gid]
        first_a = gl[gl.region == ra].dt.min()
        first_b = gl[gl.region == rb].dt.min()
        src, dst, fa, fb = ra, rb, first_a, first_b
        if pd.notna(first_a) and pd.notna(first_b) and first_b < first_a:
            src, dst, fa, fb = rb, ra, first_b, first_a
        fa_set = set(gl[gl.region == ra].src) | set(gl[gl.region == ra].dst)
        fb_set = set(gl[gl.region == rb].src) | set(gl[gl.region == rb].dst)
        both = fa_set & fb_set
        cnt = pd.concat([gl[gl.region.isin([ra, rb])].src, gl[gl.region.isin([ra, rb])].dst]).value_counts()
        top = [names.get(k, k) for k in cnt.index[:2]]  # shu ikki viloyatdagi eng faol 2 firma
        arcs.append({
            "group_id": gid, "kind": g.kind, "n_firms": int(g.n_firms), "group_lots": int(g.lots),
            "from": src, "to": dst, "lots": int(a["lots"]), "amount_som": float(a["amount_som"]),
            "direction": "time" if pd.notna(fa) and pd.notna(fb) else "none",
            "first_from": _clean(fa), "first_to": _clean(fb),
            "firms_both": len(both), "top_firms": top,
        })

    # ---------------- kunlar (qayta ko'rinish)
    days = []
    d = w_from
    wd = win.assign(_d=pdate.dt.normalize())
    while d <= today:
        x = wd[wd._d == d]
        by = {}
        for code, y in x.dropna(subset=["region"]).groupby("region"):
            by[code] = [int(len(y)), int((y.score > 0).sum())]
        days.append(dict(date=d.date().isoformat(), protocols=int(len(x)), signals=int((x.score > 0).sum()),
                         unknown_region=int(x.region.isna().sum()), regions=by))
        d += pd.Timedelta(days=1)

    return dict(
        data_as_of=meta["data_as_of"], today=meta["today"], window_days=W, window_from=w_from.date().isoformat(),
        window_lots=int(len(win)), fill_days=FILL_DAYS, low_comp_max=LOW_COMP_MAX,
        regions=regions, arcs=arcs, pulses=pulses, queue_total=len(q), days=days,
        sources=dict(regions="lots.parquet (n_participants, protocol_date, in_window, score)",
                     arcs="arcs.parquet + groups.parquet + group_lots.parquet",
                     pulses="/api/queue (inspektor, bugungi navbat; viloyati yo'q agent qatorlari chiqarilgan)",
                     days="lots.parquet: faol oynadagi first_protocol_date"),
    )
