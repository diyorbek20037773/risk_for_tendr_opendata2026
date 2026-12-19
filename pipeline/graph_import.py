"""Tarmoq grafini import qilish: NeoTech (Risk) graph_*.parquet -> app/data/graph_*.parquet.

Tarmoq tahlili: NeoTech (Risk). Manba: risk_for_consumer_projection, data/demo (graf `ml.graph_build` bilan qurilgan).

Nima qiladi:
- manbada allaqachon taxallus qilingan yakka tadbirkorlar (YTT-xxxxxx) bizning ko'rinishga keltiriladi (YTT-XXXXXX);
- bizning qoida (pipeline/common.py: is_individual) bo'yicha jismoniy shaxs deb topilgan, lekin manbada ochiq qolgan
  nomlar (masalan "XK ...") pseudonym() bilan yashiriladi: id, nom va STIR o'rniga taxallus. Kalit lots.parquet dagi
  bilan bir xil ("S:<stir>" / "C:<stir>"), shuning uchun taxallus boshqa sahifalardagi bilan mos keladi;
- oxirida tekshiradi: jismoniy shaxs STIRi (4/5/6 bilan boshlanadigan 9 xonali), JShShIR (14 xonali), telefon, email,
  otasining ismi qo'shimchalari yo'q. Biror narsa topilsa yozmaydi va xato bilan chiqadi.

Ishga tushirish (C:\\Hakatonlar\\Tender\\wt yoki C:\\Hakatonlar\\Tender dan):
    python -m app.pipeline.graph_import <manba_papka>
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import pandas as pd

from app.pipeline.common import PREMASKED, is_individual, pseudonym

OUT = Path(__file__).resolve().parents[1] / "data"
FILES = ("graph_nodes", "graph_edges", "graph_clusters", "graph_timeline")
CORE = ("supplier", "customer")

PATRONYMIC = re.compile(r"(?:ovich|evich|ovna|evna|qizi|o['`ʻ’‘]?g['`ʻ’‘]?li|ugli|ogli"
                        r"|ович|евич|овна|евна|қизи|кизи|ўғли|угли|уғли)\b", re.IGNORECASE)
PHONE = re.compile(r"\+?998[\s-]?\(?\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}|\b\d{2}[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}\b")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PINFL = re.compile(r"(?<!\d)\d{14}(?!\d)")
PERSON_STIR = re.compile(r"^[456]\d{8}$")


def _up(s: str) -> str:
    """'s:YTT-d87b36' / 'YTT-d87b36' -> upper-case alias part (bizning konvensiya)."""
    m = re.search(r"YTT-[0-9A-Fa-f]{6}$", s)
    return s[: m.start()] + m.group(0).upper() if m else s


def build(src: Path) -> dict[str, pd.DataFrame]:
    t = {n: pd.read_parquet(src / f"{n}.parquet") for n in FILES}
    nodes = t["graph_nodes"].copy()
    for c in ("name", "stir"):
        nodes[c] = nodes[c].fillna("").astype(str)
    core = nodes["type"].isin(CORE)

    # 1) bizning qoida bo'yicha jismoniy shaxs, lekin manbada ochiq qolganlar
    need = core & ~nodes["is_person"].fillna(False) & nodes["name"].map(is_individual)
    remap: dict[str, str] = {}
    for i in nodes.index[need]:
        typ, stir, name = nodes.at[i, "type"], nodes.at[i, "stir"], nodes.at[i, "name"]
        key = ("S:" if typ == "supplier" else "C:") + stir if stir.isdigit() else "N:" + name
        alias = pseudonym(key)
        new_id = nodes.at[i, "id"][:2] + alias
        remap[nodes.at[i, "id"]] = new_id
        nodes.loc[i, ["id", "name", "stir", "is_person"]] = [new_id, alias, alias, True]

    # 2) taxallus ko'rinishi: YTT-XXXXXX
    def fix(s):
        s = "" if s is None else str(s)
        return _up(remap.get(s, s))

    nodes["id"] = nodes["id"].map(fix)
    pm = nodes["is_person"].fillna(False).astype(bool)
    nodes.loc[pm, "name"] = nodes.loc[pm, "name"].map(_up)
    nodes.loc[pm, "stir"] = nodes.loc[pm, "stir"].map(_up)

    edges = t["graph_edges"].copy()
    edges["source"] = edges["source"].map(fix)
    edges["target"] = edges["target"].map(fix)
    tl = t["graph_timeline"].copy()
    tl["node_id"] = tl["node_id"].map(fix)
    cl = t["graph_clusters"].copy()
    cl["top_members"] = cl["top_members"].map(lambda v: json.dumps([fix(x) for x in json.loads(v or "[]")]))
    if "top_category" in cl:
        cl["top_category"] = cl["top_category"].map(lambda v: fix(v) if isinstance(v, str) else v)
    print(f"bizning qoida bo'yicha qo'shimcha yashirildi: {len(remap)}; jami taxallus: {int(pm.sum())}")
    return {"graph_nodes": nodes, "graph_edges": edges, "graph_clusters": cl, "graph_timeline": tl}


def audit(t: dict[str, pd.DataFrame]) -> list[str]:
    """Shaxsiy ma'lumot qolmaganini tekshiradi. Bo'sh ro'yxat = toza."""
    bad: list[str] = []
    n = t["graph_nodes"]
    core = n["type"].isin(CORE)
    pm = n["is_person"].astype(bool)
    if (pm & ~n["name"].str.match(PREMASKED.pattern)).any():
        bad.append("taxallus qilinmagan jismoniy shaxs nomi")
    if (pm & ~n["stir"].str.match(PREMASKED.pattern)).any():
        bad.append("jismoniy shaxs STIRi ochiq")
    if (core & ~pm & n["name"].map(is_individual)).any():
        bad.append("is_individual qoidasiga tushgan ochiq nom")
    if n.loc[core & ~pm, "stir"].str.match(PERSON_STIR).any():
        bad.append("jismoniy shaxs STIRi (4/5/6...) ochiq")
    texts = pd.concat([n["name"], n["stir"], n["id"], t["graph_edges"]["source"], t["graph_edges"]["target"],
                       t["graph_timeline"]["node_id"], t["graph_clusters"]["top_members"].astype(str)]).astype(str)
    for label, rx in (("JShShIR (14 xona)", PINFL), ("telefon", PHONE), ("email", EMAIL)):
        if texts.str.contains(rx).any():
            bad.append(label)
    if n.loc[core, "name"].str.contains(PATRONYMIC).any():
        bad.append("otasining ismi qo'shimchasi")
    ids = set(n["id"])
    if (set(t["graph_edges"]["source"]) | set(t["graph_edges"]["target"])) - ids:
        bad.append("qirrada noma'lum tugun")
    return bad


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__)
        return 2
    src = Path(argv[0])
    t = build(src)
    bad = audit(t)
    if bad:
        print("TO'XTATILDI, shaxsiy ma'lumot topildi:", "; ".join(bad))
        return 1
    for name, df in t.items():
        df.to_parquet(OUT / f"{name}.parquet", index=False)
    meta = src / "graph_meta.json"
    if meta.exists():
        m = json.loads(meta.read_text(encoding="utf-8"))
        m["source"] = "Tarmoq tahlili: NeoTech (Risk)"
        m["counts"]["person_nodes"] = int(t["graph_nodes"]["is_person"].sum())
        (OUT / "graph_meta.json").write_text(json.dumps(m, ensure_ascii=False, indent=2), encoding="utf-8")
    print("audit: toza. Yozildi:", ", ".join(f"{k}.parquet ({len(v)})" for k, v in t.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
