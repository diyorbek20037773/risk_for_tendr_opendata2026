"""Server tomonidagi PDF "Ma'lumotnoma" (reportlab, A4 portret).

Ma'lumot API dagi LotDetail (role=inspector, masked=1) dan olinadi, shuning uchun maskalash API bilan bir xil.
Hujjat bitta sahifaga sig'adigan qilib cheklangan (signal izohi 3 qator, juftlik tarixi 7 qator).
"""
from __future__ import annotations

import io
import math
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ASSETS = Path(__file__).resolve().parent / "assets"
F, FB = "DejaVu", "DejaVu-Bold"
if F not in pdfmetrics.getRegisteredFontNames():
    pdfmetrics.registerFont(TTFont(F, str(ASSETS / "DejaVuSans.ttf")))
    pdfmetrics.registerFont(TTFont(FB, str(ASSETS / "DejaVuSans-Bold.ttf")))

NAVY = HexColor("#0F1E3D")
BLUE = HexColor("#1F5AE0")
SOFT = HexColor("#EAF1FD")
BORDER = HexColor("#D6E2F6")
GREY = HexColor("#5B6475")
LIGHT = HexColor("#F5F8FD")
RED_BG, RED_FG = HexColor("#FDE3E3"), HexColor("#B42318")
GRN_BG, GRN_FG = HexColor("#DFF5E6"), HexColor("#1E7B43")
GRY_BG, GRY_FG = HexColor("#ECEFF3"), HexColor("#5B6475")
FAM_COLOR = {"narx": HexColor("#E0A21F"), "ishtirok": BLUE, "vaqt": HexColor("#7C4DDB"), "boglanish": HexColor("#22A35A")}
FAM_NAME = {"narx": "Narx", "ishtirok": "Ishtirok", "vaqt": "Vaqt", "boglanish": "Bog'liqlik"}
DISCLAIMER = ("Mazkur hujjat xavf signali bo'lib, huquqbuzarlikni tasdiqlamaydi. "
              "Yakuniy qarorni vakolatli shaxs qabul qiladi.")
DECISION_UZ = {"investigate": "Tekshiruvga yuborish", "info_request": "Qo'shimcha ma'lumot so'rash", "dismiss": "Yopish"}

W, H = A4
M = 34                      # chekka
CW = W - 2 * M              # kontent kengligi
DEC_H = 100                 # qaror qutisi balandligi
FOOT_TOP = M + 20           # pastki ogohlantirish yuqori cheti


def fmt_money(x):
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return "—"
    return f"{x:,.0f}".replace(",", " ")


def fmt_date(iso):
    if not iso:
        return "—"
    s = str(iso)[:10]
    y, m, d = s.split("-")
    return f"{d}.{m}.{y}"


def fmt_pct(x, nd=2):
    return f"{x:.{nd}f}".replace(".", ",") + "%"


def trunc(s, n):
    s = str(s or "").strip()
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def wrap(text, font, size, width, max_lines=None):
    lines = simpleSplit(str(text or ""), font, size, width)
    if max_lines and len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while pdfmetrics.stringWidth(last + "…", font, size) > width and last:
            last = last[:-1]
        lines[-1] = last.rstrip() + "…"
    return lines


# ---------------------------------------------------------------- chizish yordamchilari
def shield(c, x, y, s, fill=NAVY, check=white):
    """Qalqon: (x, y) chap-past burchak, s = balandlik."""
    p = c.beginPath()
    w = s * 0.82
    p.moveTo(x + w / 2, y)
    p.curveTo(x + w * 0.05, y + s * 0.25, x, y + s * 0.55, x, y + s * 0.82)
    p.lineTo(x + w / 2, y + s)
    p.lineTo(x + w, y + s * 0.82)
    p.curveTo(x + w, y + s * 0.55, x + w * 0.95, y + s * 0.25, x + w / 2, y)
    p.close()
    c.setFillColor(fill)
    c.drawPath(p, stroke=0, fill=1)
    c.setStrokeColor(check)
    c.setLineWidth(s * 0.1)
    c.setLineCap(1)
    c.setLineJoin(1)
    q = c.beginPath()
    q.moveTo(x + w * 0.28, y + s * 0.52)
    q.lineTo(x + w * 0.45, y + s * 0.36)
    q.lineTo(x + w * 0.74, y + s * 0.66)
    c.drawPath(q, stroke=1, fill=0)


def bars_icon(c, x, y, color=BLUE):
    c.setFillColor(color)
    for i, h in enumerate((5, 8, 11)):
        c.roundRect(x + i * 4.2, y, 3, h, 0.8, stroke=0, fill=1)


def section(c, y_top, height, title):
    """Bo'lim qutisi. Qaytaradi: sarlavha ostidagi kontent boshlanadigan y."""
    c.setFillColor(white)
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.8)
    c.roundRect(M, y_top - height, CW, height, 8, stroke=1, fill=1)
    c.setFillColor(SOFT)
    c.roundRect(M, y_top - 24, CW, 24, 8, stroke=0, fill=1)
    c.rect(M, y_top - 24, CW, 10, stroke=0, fill=1)
    bars_icon(c, M + 12, y_top - 17)
    c.setFillColor(NAVY)
    c.setFont(FB, 12)
    c.drawString(M + 32, y_top - 16.5, title)
    return y_top - 24


def pill(c, x, y, text, bg, fg, w=62):
    c.setFillColor(bg)
    c.roundRect(x, y - 4, w, 15, 7.5, stroke=0, fill=1)
    c.setFillColor(fg)
    c.setFont(FB, 7.8)
    c.drawCentredString(x + w / 2, y + 0.6, text)


# ---------------------------------------------------------------- bo'limlar
def header(c, d, data_as_of):
    y = H - M - 26
    shield(c, M, y - 2, 28)
    c.setFillColor(NAVY)
    c.setFont(FB, 24)
    c.drawString(M + 30, y + 2, "Risk")
    c.setStrokeColor(BORDER)
    c.setLineWidth(1)
    c.line(M + 96, y - 2, M + 96, y + 24)
    c.setFillColor(GREY)
    c.setFont(F, 10)
    c.drawString(M + 108, y + 8, "Raqobat qo'mitasi uchun")
    c.setFont(F, 10)
    c.setFillColor(NAVY)
    c.drawRightString(W - M, y + 8, f"Ma'lumot holati: {fmt_date(data_as_of)}")
    c.setFillColor(HexColor("#B42318"))
    c.setFont(FB, 7.6)
    c.drawRightString(W - M, y - 4, "Prototip · xavf signali, ayblov emas")
    y -= 34
    c.setFont(FB, 19)
    c.setFillColor(NAVY)
    c.drawString(M, y, f"Ma'lumotnoma · Lot {d['lot_id']}")
    c.setFillColor(BLUE)
    c.roundRect(M, y - 10, 62, 3, 1.5, stroke=0, fill=1)
    return y - 22


def lot_info(c, d, y):
    h = 80
    top = section(c, y, h, "Lot ma'lumotlari")
    cur = d.get("currency") or "Сум"
    if cur == "Сум":
        summa = f"{fmt_money(d.get('contract_amount'))} so'm"
    else:
        summa = f"{fmt_money(d.get('contract_amount'))} {cur} (~{fmt_money(d.get('amount_som'))} so'm)"
    cols = [("Buyurtmachi", d.get("customer") or "—", 0.36), ("Summa (shartnoma)", summa, 0.24),
            ("Bayonnoma sanasi", fmt_date(d.get("protocol_date")), 0.2),
            ("Ishtirokchilar soni", f"{d.get('n_participants')} ta", 0.2)]
    x = M + 14
    for i, (lab, val, frac) in enumerate(cols):
        cw = (CW - 28) * frac
        c.setFillColor(GREY)
        c.setFont(F, 7.8)
        c.drawString(x, top - 15, lab)
        c.setFillColor(NAVY)
        c.setFont(FB, 9.6)
        for j, ln in enumerate(wrap(val, FB, 9.6, cw - 12, 3)):
            c.drawString(x, top - 28 - j * 11.5, ln)
        if i < len(cols) - 1:
            c.setStrokeColor(BORDER)
            c.line(x + cw - 6, top - 8, x + cw - 6, top - 50)
        x += cw
    return y - h - 8


def family_rows(d):
    rows = []
    for fam in ("narx", "ishtirok", "vaqt", "boglanish"):
        cards = d["signals"].get(fam, [])
        fired = [s for s in cards if s.get("fired") is True]
        checked = [s for s in cards if s.get("fired") is False]
        if fired:
            text = " ".join(s["explanation"] for s in fired)
            checks = [s.get("check_uz") for s in fired if s.get("check_uz")]
            rows.append((fam, "bor", text, checks[0] if checks else None))
        elif fam == "boglanish":
            done = ", ".join(s["label"].lower() for s in checked)
            text = (f"Tekshirilgan signallar ({done}) bo'yicha belgi yo'q. " if done else "") + \
                "IP va telefon ma'lumotlari ulanmagan."
            rows.append((fam, "yoq" if checked else "na", text, None))
        elif checked:
            rows.append((fam, "yoq", "Tekshirildi: " + ", ".join(s["label"].lower() for s in checked) + " — belgi yo'q.", None))
        else:
            rows.append((fam, "na", "Bayonnoma ma'lumoti yo'q — bu oila signallari hisoblanmadi.", None))
    return rows


def signals_table(c, d, y):
    rows = family_rows(d)
    tx = M + 196
    tw = CW - (tx - M) - 12
    wrapped = []
    for _, _, t, chk in rows:
        ls = [(ln, False) for ln in wrap(t, F, 8.0, tw, 4)]
        if chk:
            ls += [(ln, True) for ln in wrap("→ Tekshirish: " + chk, F, 8.0, tw, 3)]
        wrapped.append(ls)
    row_h = [max(22, 9.8 * len(w) + 8) for w in wrapped]
    h = 24 + 20 + sum(row_h) + 8
    top = section(c, y, h, "Aniqlangan signallar")
    c.setFillColor(LIGHT)
    c.rect(M + 8, top - 18, CW - 16, 16, stroke=0, fill=1)
    c.setFillColor(NAVY)
    c.setFont(FB, 8.6)
    c.drawString(M + 16, top - 13, "Signal oilasi")
    c.drawString(M + 112, top - 13, "Holat")
    c.drawString(tx, top - 13, "Dalil (qisqacha)")
    yy = top - 22
    for (fam, st, _, _c), lines, rh in zip(rows, wrapped, row_h):
        mid = yy - rh / 2
        c.setFillColor(FAM_COLOR[fam])
        c.circle(M + 20, mid + 2, 5, stroke=0, fill=1)
        c.setFillColor(NAVY)
        c.setFont(FB, 9.6)
        c.drawString(M + 32, mid - 1.5, FAM_NAME[fam])
        if st == "bor":
            pill(c, M + 106, mid - 1.5, "Belgi bor", RED_BG, RED_FG)
        elif st == "yoq":
            pill(c, M + 106, mid - 1.5, "Belgi yo'q", GRN_BG, GRN_FG)
        else:
            pill(c, M + 106, mid - 1.5, "Hisoblanmadi", GRY_BG, GRY_FG, w=70)
        c.setStrokeColor(BORDER)
        c.line(tx - 10, yy - 4, tx - 10, yy - rh + 4)
        c.setFillColor(NAVY)
        c.setFont(F, 8.0)
        ly = mid + (len(lines) - 1) * 9.8 / 2 - 2.5
        for ln, is_check in lines:
            c.setFillColor(BLUE if is_check else NAVY)
            c.drawString(tx, ly, ln)
            ly -= 9.8
        yy -= rh
        if fam != "boglanish":
            c.setStrokeColor(HexColor("#EEF2F8"))
            c.line(M + 12, yy, W - M - 12, yy)
    return y - h - 8


def bid_axis(c, d, y):
    h = 104
    top = section(c, y, h, "Takliflar boshlang'ich narxga nisbatan")
    pts = []
    for b in d.get("bids", []):
        if b.get("pct_of_start") is None:
            continue
        role = "g'olib" if b["is_winner"] else ("zahira" if b["is_reserve"] else "")
        pts.append((float(b["pct_of_start"]), b["name"], role, b["is_winner"], b["is_reserve"]))
    note = None
    if not pts:
        pd_ = d.get("price_drop")
        if pd_ is not None:
            pts.append(((1 - pd_) * 100, d.get("winner") or "G'olib", "g'olib (bitim)", True, False))
        note = "Bayonnoma yo'q: faqat g'olibning shartnoma narxi ma'lum, boshqa takliflar noma'lum."
    lo = 90.0
    if pts and min(p[0] for p in pts) < 90:
        lo = max(0.0, math.floor(min(p[0] for p in pts) / 5) * 5)
    hi = 100.0
    x0, x1 = M + 26, W - M - 40
    ay = top - 58

    def X(v):
        return x0 + (min(max(v, lo), hi + 0.6) - lo) / (hi - lo) * (x1 - x0)

    c.setStrokeColor(HexColor("#9DB3D9"))
    c.setLineWidth(1)
    c.line(x0, ay, x1, ay)
    step = 1 if hi - lo <= 10 else (5 if hi - lo <= 50 else 10)
    c.setFont(F, 7.6)
    c.setFillColor(GREY)
    v = lo
    while v <= hi + 1e-9:
        c.line(X(v), ay - 3, X(v), ay + 3)
        c.drawCentredString(X(v), ay - 13, f"{v:.0f}%")
        v += step
    # boshlang'ich narx chizig'i
    c.setStrokeColor(BLUE)
    c.setDash(2, 2)
    c.line(X(100), ay, X(100), top - 14)
    c.setDash()
    c.setFillColor(BLUE)
    c.setFont(FB, 7.4)
    c.drawRightString(X(100) - 4, top - 14, "Boshlang'ich narx (100%)")
    # nuqtalar va yorliqlar (to'qnashmasligi uchun pog'onali)
    pts.sort(key=lambda p: p[0])
    levels = []
    for i, (v, name, role, win, res) in enumerate(pts):
        x = X(v)
        col = BLUE if win else (NAVY if res else HexColor("#8A94A6"))
        c.setFillColor(col)
        c.circle(x, ay, 4.2, stroke=0, fill=1)
        label = f"{trunc(name, 24)}{' · ' + role if role else ''} · {fmt_pct(v)}"
        lw = pdfmetrics.stringWidth(label, FB, 7.2) + 10
        lx = min(max(x - lw / 2, M + 6), W - M - 6 - lw)
        lvl = 0
        while any(l == lvl and not (lx + lw < a or lx > b_) for a, b_, l in levels):
            lvl += 1
        levels.append((lx, lx + lw, lvl))
        ly = ay + 12 + lvl * 15
        c.setStrokeColor(col)
        c.setLineWidth(0.6)
        c.line(x, ay + 4, x, ly)
        c.setFillColor(SOFT)
        c.roundRect(lx, ly, lw, 12, 4, stroke=0, fill=1)
        c.setFillColor(NAVY)
        c.setFont(FB, 7.2)
        c.drawString(lx + 5, ly + 3.4, label)
    if note:
        c.setFillColor(GREY)
        c.setFont(F, 7.8)
        c.drawString(x0, top - 14, note)
    elif lo < 90:
        c.setFillColor(GREY)
        c.setFont(F, 7.4)
        c.drawString(x0, top - 14, f"O'q {lo:.0f}% dan boshlanadi: ayrim takliflar 90% dan past.")
    return y - h - 8


def pair_table(c, history, legend, y, bottom):
    rh = 14
    fixed = 24 + 18 + (16 if legend else 0) + 12
    fit = max(1, int((y - bottom - fixed) // rh))
    rows = history[-fit:] if len(history) > fit else history
    h = 24 + 18 + (16 if legend else 0) + max(1, len(rows)) * rh + 12
    top = section(c, y, h, "Juftlik tarixi (faqat oldingi bayonnomalar)")
    yy = top - 4
    if legend:
        c.setFillColor(GREY)
        c.setFont(F, 7.8)
        txt = "   ".join(f"{k} — {trunc(v, 40)}" for k, v in legend.items())
        c.drawString(M + 14, yy - 10, trunc(txt, 150))
        yy -= 16
    cols = [("№", M + 16), ("Sana", M + 40), ("Lot nomi", M + 100), ("Natija", M + 300)]
    c.setFillColor(LIGHT)
    c.rect(M + 8, yy - 16, CW - 16, 15, stroke=0, fill=1)
    c.setFillColor(NAVY)
    c.setFont(FB, 8.4)
    for t, x in cols:
        c.drawString(x, yy - 11.5, t)
    yy -= 16
    if not rows:
        c.setFillColor(GREY)
        c.setFont(F, 8.4)
        c.drawString(M + 16, yy - 11, "Oldingi bayonnomalarda bu lotdagi firmalar birga qatnashmagan yoki bayonnoma yo'q.")
        return y - h - 8
    for i, r in enumerate(rows, 1):
        c.setFont(F, 8.2)
        c.setFillColor(NAVY)
        c.drawString(M + 16, yy - 11, str(i))
        c.drawString(M + 40, yy - 11, fmt_date(r["date"]))
        c.drawString(M + 100, yy - 11, trunc(r["title"], 36))
        c.setFont(FB, 8.0)
        c.drawString(M + 300, yy - 11, trunc(r["result"], 52))
        yy -= rh
        c.setStrokeColor(HexColor("#EEF2F8"))
        c.line(M + 12, yy, W - M - 12, yy)
    return y - h - 8


def decision_box(c, decision, y):
    h = DEC_H
    top = section(c, y, h, "Inspektor qarori")
    dec = DECISION_UZ.get((decision or {}).get("decision") or (decision or {}).get("action"))
    reason = (decision or {}).get("reason")
    c.setFillColor(SOFT)
    c.roundRect(M + 14, top - 50, 160, 40, 6, stroke=0, fill=1)
    c.setFillColor(GREY)
    c.setFont(F, 8.4)
    c.drawString(M + 22, top - 22, "Qaror:")
    c.setFillColor(NAVY)
    if dec:
        c.setFont(FB, 11)
        c.drawString(M + 22, top - 39, dec)
    else:
        c.setStrokeColor(GREY)
        c.setLineWidth(0.6)
        c.line(M + 22, top - 40, M + 164, top - 40)
    c.setStrokeColor(BORDER)
    c.line(M + 186, top - 10, M + 186, top - 52)
    c.setFillColor(NAVY)
    c.setFont(FB, 9)
    c.drawString(M + 198, top - 20, "Qaror sababi:")
    c.setFont(F, 8.4)
    if reason:
        for j, ln in enumerate(wrap(reason, F, 8.4, CW - 214, 3)):
            c.drawString(M + 198, top - 33 - j * 10.5, ln)
    else:
        c.setStrokeColor(GREY)
        c.setLineWidth(0.6)
        for j in range(2):
            c.line(M + 198, top - 36 - j * 13, W - M - 14, top - 36 - j * 13)
    c.setStrokeColor(NAVY)
    c.setLineWidth(0.7)
    c.setFillColor(NAVY)
    c.setFont(FB, 9)
    ly = top - 70
    c.drawString(M + 14, ly, "Inspektor:")
    c.line(M + 70, ly - 2, M + 250, ly - 2)
    c.drawString(M + 290, ly, "Imzo:")
    c.line(M + 322, ly - 2, W - M - 14, ly - 2)
    if decision and decision.get("at"):
        c.setFillColor(GREY)
        c.setFont(F, 7.4)
        c.drawString(M + 14, ly - 12, f"Qaror vaqti (jurnal): {str(decision['at']).replace('T', ' ')[:16]}")
    return y - h - 8


def footer(c, data_as_of):
    c.setFillColor(SOFT)
    c.roundRect(M, M - 6, CW, 26, 8, stroke=0, fill=1)
    shield(c, M + 12, M - 0.5, 14, fill=BLUE)
    c.setFillColor(NAVY)
    c.setFont(FB, 7.9)
    c.drawString(M + 32, M + 4, DISCLAIMER)
    c.setFillColor(GREY)
    c.setFont(F, 6.6)
    c.drawCentredString(W / 2, M - 16, f"Manba: etender bitimlari va ochiq bayonnomalar · holat {str(data_as_of)[:16].replace('T', ' ')}"
                                       " · signallar faqat oldingi ma'lumotdan · yakka tadbirkor nomlari yashirilgan")


def build_pdf(detail: dict, decision: dict | None, history: list[dict], legend: dict, data_as_of: str) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"Ma'lumotnoma — Lot {detail['lot_id']}")
    c.setAuthor("Risk (AI-10)")
    c.setSubject("Til biriktirish xavfi signali — ayblov emas")
    y = header(c, detail, data_as_of)
    y = lot_info(c, detail, y)
    y = signals_table(c, detail, y)
    y = bid_axis(c, detail, y)
    dec_min = FOOT_TOP + 8 + DEC_H
    y = pair_table(c, history, legend, y, dec_min + 8)
    decision_box(c, decision, max(dec_min, y))
    footer(c, data_as_of)
    c.showPage()
    c.save()
    return buf.getvalue()
