"""Fuqarolar uchun oddiy tildagi tushuntirishlar: har bir xavfli lot uchun bir marta (offline) yaratiladi.

    python pipeline/explain_gpt.py                       # jonli API dan (standart: demo server)
    python pipeline/explain_gpt.py --src risks.json      # saqlangan /api/risks?masked=1 javobidan
    python pipeline/explain_gpt.py --limit 3 --force     # sinov

Natija: data/explanations.json  {meta, items: {lot_id: {uz: {...}, ru: {...}}}}. Ishga tushirilgan sayt OpenAI'ga
murojaat qilmaydi: fayl tayyor holda yuklanadi, shuning uchun API kaliti serverga kerak emas.

Kalit: muhit o'zgaruvchisi OPENAI_API_KEY yoki loyiha ildizidagi .env (repoga kirmaydi).
Faqat niqoblangan (masked=1) ochiq ma'lumot yuboriladi: firmalar "Firma A / Firma B", shaxs ismlari yo'q.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "explanations.json"
DEFAULT_SRC = "http://46.8.194.107:8090/api/risks?masked=1"
MODEL = os.environ.get("EXPLAIN_MODEL", "gpt-5.5")

LABELS = {
    "same_address_house": "ikkala firmaning yuridik manzili bir xil (bir bino)",
    "same_founder": "ikkala firmaning ta'sischisi bir shaxs",
    "same_director": "ikkala firmaning rahbari bir shaxs",
    "cross_role": "bir firmaning rahbari ikkinchisida ta'sischi (rollar kesishgan)",
    "founder_chain": "ta'sischilar uchinchi firma orqali bog'langan",
    "same_phone": "ikkala firma reestrda bir xil telefon raqamini ko'rsatgan",
    "same_email": "ikkala firma reestrda bir xil email ko'rsatgan",
    "reg_within_30d": "g'olib firma tenderdan 30 kun ichida ro'yxatdan o'tgan",
    "new_winner": "g'olib firma yangi (oldin davlat xaridida yutmagan)",
}

SYSTEM = """Sen ochiq ma'lumotlar bo'yicha jurnalist-tahlilchisan. Vazifang: davlat xaridi lotidagi xavf signallarini
oddiy fuqaro tushunadigan tilda qisqa tushuntirish.
Qat'iy qoidalar:
- Faqat berilgan faktlardan foydalan. Yangi fakt, raqam, ism, sana o'ylab topma.
- Bu ayblov emas, "tekshirishga arziydigan signal". "Korrupsiya qilgan", "kartel", "o'g'irlagan", "til biriktirgan"
  kabi so'zlarni ishlatma. "Signal", "mos kelish", "tekshirib ko'rish mumkin" kabi so'zlar ishlat.
- Firmalarni faqat "Firma A (g'olib)" va "Firma B (ikkinchi o'rin)" deb ata; ru matnda "Фирма A (победитель)" va
  "Фирма B (второе место)".
- Buyurtmachi davlat tashkiloti, uning nomini aytish mumkin.
- Signal nima uchun muhimligini bir jumlada izohla (masalan: raqobatchilar bitta egaga tegishli bo'lsa, raqobat
  haqiqiy bo'lmasligi mumkin; lekin bu tasodif ham bo'lishi mumkin).
- "check" bandida fuqaro yoki jurnalist o'zi qila oladigan qadamlar: etender.uzex.uz dagi lot sahifasi va
  bayonnomani ochish, orginfo.uz / registr.stat.uz da firma kartalarini solishtirish, savolni buyurtmachiga yoki
  Korrupsiyaga qarshi kurashish agentligiga murojaat orqali berish.
- uz: o'zbek tili, lotin yozuvi. ru: rus tili. Ikkalasi bir xil mazmunda.
- Qisqa: summary 2 jumla, why 2–4 band, check 2–3 band, har bir band bitta jumla."""

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["uz", "ru"],
    "properties": {
        lang: {
            "type": "object",
            "additionalProperties": False,
            "required": ["title", "summary", "why", "check"],
            "properties": {
                "title": {"type": "string", "description": "lot nomi shu tilda, qisqa (<= 80 belgi)"},
                "summary": {"type": "string"},
                "why": {"type": "array", "items": {"type": "string"}},
                "check": {"type": "array", "items": {"type": "string"}},
            },
        }
        for lang in ("uz", "ru")
    },
}


def api_key() -> str:
    k = os.environ.get("OPENAI_API_KEY")
    env = ROOT / ".env"
    if not k and env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            name, _, val = line.partition("=")
            if name.strip() in ("OPENAI_API_KEY", "CHATGPT_API_KEY") and val.strip():
                k = val.strip().strip('"').strip("'")
    if not k:
        sys.exit("OPENAI_API_KEY topilmadi (.env yoki muhit o'zgaruvchisi).")
    return k


def load_src(src: str) -> list[dict]:
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=60) as r:
            doc = json.load(r)
    else:
        doc = json.loads(Path(src).read_text(encoding="utf-8"))
    return doc["lots"]


def facts(l: dict) -> dict:
    npi = l.get("new_pair_info") or {}
    return {
        "lot_id": l["lot_id"],
        "lot_nomi": l.get("title"),
        "buyurtmachi": l.get("customer"),
        "viloyat": l.get("region_name"),
        "summa_som": l.get("amount_som"),
        "bayonnoma_sanasi": (l.get("protocol_date") or "")[:10] or None,
        "ishtirokchilar_soni": l.get("n_participants"),
        "firma_A_royxatdan_otgan_yil": l.get("winner_reg_year"),
        "firma_B_royxatdan_otgan_yil": l.get("reserve_reg_year"),
        "reestr_mosliklari": [LABELS.get(m, m) for m in (l.get("matches") or [])],
        "yangi_juftlik": bool(l.get("new_pair")),
        "yangi_juftlik_tafsiloti": (
            f"Firma A oldin {npi.get('winner_prior_wins', 0)} marta, Firma B oldin {npi.get('reserve_prior_wins', 0)} marta yutgan"
            if l.get("new_pair") else None),
        "dam_olish_kunidagi_bayonnoma": bool(l.get("weekend")),
        "ochiq_ball_100dan": l.get("points_total"),
        "ball_darajasi": l.get("points_band"),
        "etender_havola": l.get("etender_url"),
        "manba": "etender.uzex.uz bayonnomasi + orginfo.uz ochiq reestri",
        "reestr_holati_sanasi": l.get("orginfo_as_of"),
    }


def ask(key: str, f: dict, retries: int = 4) -> dict:
    body = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": "Lot faktlari (JSON):\n" + json.dumps(f, ensure_ascii=False)},
        ],
        "response_format": {"type": "json_schema", "json_schema": {"name": "explanation", "strict": True, "schema": SCHEMA}},
        "reasoning_effort": "low",
        "max_completion_tokens": 4000,
    }
    for i in range(retries):
        req = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=json.dumps(body).encode("utf-8"),
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                resp = json.load(r)
            return json.loads(resp["choices"][0]["message"]["content"])
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:300]
            if e.code in (429, 500, 502, 503, 504) and i < retries - 1:
                time.sleep(5 * (i + 1))
                continue
            raise RuntimeError(f"HTTP {e.code}: {msg}") from None
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            if i < retries - 1:
                time.sleep(5 * (i + 1))
                continue
            raise
    raise RuntimeError("unreachable")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=DEFAULT_SRC)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true", help="mavjud tushuntirishlarni ham qayta yaratish")
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()

    key = api_key()
    lots = load_src(a.src)
    doc = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"items": {}}
    items = doc.get("items", {})
    todo = [l for l in lots if a.force or l["lot_id"] not in items]
    if a.limit:
        todo = todo[: a.limit]
    print(f"lotlar: {len(lots)}, yaratiladi: {len(todo)}, model: {MODEL}", flush=True)

    def save():
        OUT.write_text(json.dumps({
            "meta": {
                "model": MODEL,
                "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "input": "niqoblangan ochiq faktlar (/api/risks?masked=1)",
                "note": "AI yordamida yozilgan tushuntirish. Faqat lot faktlariga asoslangan; ayblov emas, tekshirishga arziydigan signal.",
            },
            "items": items,
        }, ensure_ascii=False, indent=1), encoding="utf-8")

    done = 0
    with ThreadPoolExecutor(max_workers=a.workers) as ex:
        futs = {ex.submit(ask, key, facts(l)): l["lot_id"] for l in todo}
        for fu in as_completed(futs):
            lid = futs[fu]
            try:
                items[lid] = fu.result()
                done += 1
            except Exception as e:  # bitta lot xatosi butun jarayonni to'xtatmaydi
                print(f"  {lid}: XATO {e}", flush=True)
            if done % 10 == 0:
                save()
                print(f"  {done}/{len(todo)}", flush=True)
    save()
    print(f"tayyor: {done}/{len(todo)} -> {OUT}", flush=True)


if __name__ == "__main__":
    main()
