"""Signallarni hisoblash. Har bir tarixga tayangan signal faqat lotning protocol_date idan QAT'IY oldingi
bitim/bayonnomalardan foydalanadi (look-ahead yo'q).

Kirish:
  D  — bitimlar (har qator bitta deal): lot_id, t (int64 ns), dt, w (g'olib kaliti), winner_name, c (buyurtmachi
       kaliti), customer_name, deal_status, amount_som, n_participants, price_drop
  L  — lotlar (har lot uchun oxirgi deal): yuqoridagi ustunlar + n_deals
  P  — bayonnoma lotlari: lot_id, proto_t (int64 ns), start, group
  B  — bayonnoma takliflari: lot_id, firm, key, novat, vat, total, eval, tech, final, submitted (Timestamp), is_winner,
       is_reserve, qualified
Chiqish: signal qatorlari (DataFrame) va juftlik tarixi (DataFrame).
"""
from __future__ import annotations

import itertools
import re
from collections import Counter, defaultdict

import networkx as nx
import numpy as np
import pandas as pd

from .common import PRECONTRACT, REFUSED_SUPPLIER, mask_name, prior_counts

# Sozlamalar (hammasi qat'iy, kelajak ma'lumotida moslanmagan)
LOWC_MAX_PART = 2
LOWC_MAX_DROP = 0.01
DECOR_BID_RATIO = 0.99
DECOR_WIN_RATIO = 0.95
DECOR_MIN_TIMES = 2
CLUSTER_CV = 0.03
CLUSTER_RD = 1.0
RUNNER_MIN_RESERVE = 3
PAIR_MIN_TOGETHER = 2
VAT_MAX = 0.01
CAPTURED_MIN_PRIOR = 10
CAPTURED_SHARE = 0.5
ROT_MIN_PRIOR = 15
ROT_PERM = 500
NAME_MIN_COMMON = 2

DAY_NS = 86_400_000_000_000
BINOM_ALPHA = 0.05
MIN_EVENT_DAYS = 2
TECH_ADV = 0.30
LEAK_GAP = 0.005
SPLIT_T_BHM = 25_000
SPLIT_BAND = 0.02
SPLIT_DAYS = 30
MARKET_MIN_WINNERS = 3
REGULATED = re.compile(
    r"\bgaz\b|газ\b|газа|газо|tabiiy gaz|elektr energiya|электроэнерг|электр энерг|suv ta.?minot|водоснаб|водопровод|"
    r"ichimlik suv|kanalizats|канализац|issiqlik energiya|issiqlik ta.?minot|теплоснаб|тепловой энерг|"
    r"aloqa xizmat|услуг[аи] связи|телеком|telekom|internet xizmat|интернет|pochta|почтов", re.IGNORECASE)


EVENT_WINDOW_DAYS = 3
BB_RHO = 0.3
HIST_DAYS = 365
DISC_CV_MAX = 0.10
DISC_MIN_MEAN = 0.02
ACCEPTED_STATUSES = {"Ғолиб томонидан қабул қилинган (Амалга ошган)", "Бажарилган", PRECONTRACT}




RECURRING = re.compile(r"laborator|лаборатор|tahlil|анализ|ovqatlan|питани|ovqat|oziq-ovqat|овқат|катеринг|catering|"
                       r"baholash|baxolash|оценк|баҳолаш|бахолаш", re.IGNORECASE)
CAPTURED_MIN_AMOUNT = 50_000_000
VAT_TYPOS = {1.0, 3.0, 12.0, 12000.0}
PKG_MIN_LOTS = 5
ICPPA_REGION = {"Toshkent shahri": "UZ-TK", "Samarqand viloyati": "UZ-SA", "Qoraqalpog'iston Respublikasi": "UZ-QR",
                "Qashqadaryo viloyati": "UZ-QA", "Toshkent viloyati": "UZ-TO", "Farg'ona viloyati": "UZ-FA",
                "Surxondaryo viloyati": "UZ-SU", "Jizzax viloyati": "UZ-JI", "Buxoro viloyati": "UZ-BU",
                "Namangan viloyati": "UZ-NG", "Navoiy viloyati": "UZ-NW", "Andijon viloyati": "UZ-AN",
                "Xorazm viloyati": "UZ-XO", "Sirdaryo viloyati": "UZ-SI"}




def _day(t):
    return np.asarray(t, dtype="int64") // DAY_NS


def _binom_low(w, k, p):
    from scipy.stats import binom
    return float(binom.cdf(w, k, p))


def _pct_uz(x, nd=1):
    return f"{x * 100:.{nd}f}".replace(".", ",") + "%"



STOP = set("""mchj ooo мчж ооо dук дук давлат davlat tuman туман viloyati вилояти
boshqarmasi бошкармаси бошқармаси xizmati хизмати group grup servis сервис service
ytt ytt. ok qk xk хк ук unitar унитар корхонаси korxonasi markazi маркази
respublikasi республикаси uzbekiston ўзбекистон узбекистон o'zbekiston и va mas'uliyati
cheklangan жамияти jamiyati shahar shahri шахар шаҳар hokimligi хокимлиги ҳокимлиги bo'limi булими бўлими
mahalla махалла shifoxonasi шифохонаси maktab мактаб
toshkent тошкент ташкент samarqand самарканд самарқанд buxoro бухоро бухара andijon андижон андижан namangan наманган
farg'ona fargona фарғона фаргона jizzax жиззах джизак navoiy навоий навои qashqadaryo қашқадарё кашкадарья surxondaryo
сурхондарё сурхандарья sirdaryo сирдарё сырдарья xorazm хоразм хорезм qoraqalpog'iston қорақалпоғистон каракалпакстан
nukus нукус termiz термиз qarshi қарши urganch урганч guliston гулистон respublika республика viloyat вилоят
qurilish қурилиш строй stroy build building loyiha лойиҳа лойиха проект baholash баҳолаш бахолаш oценка xizmat
savdo савдо trade trading invest инвест servis service сервис consult consulting konsalting""".split())


def _toks(s):
    s = str(s).lower().replace("`", "'").replace("‘", "'").replace("’", "'")
    return {t for t in re.findall(r"[\w']{4,}", s) if t not in STOP and not t.isdigit()}


def _fmt_pct(x):
    return f"{x * 100:.1f}%"


class Namer:
    """Ism ko'rsatish: raw yoki maskalangan (YTT -> YTT-xxxxxx)."""

    def __init__(self, masked: bool):
        self.masked = masked

    def __call__(self, name, key=None):
        # Himoya: yakka tadbirkorlar har doim taxallus bilan (masked=0 ham haqiqiy ismni ochmaydi);
        # yuridik shaxs nomlari o'zgarmaydi.
        return mask_name(name, key)


RAW, MASK = Namer(False), Namer(True)


def _row(lot_id, code, builder, anchor=None):
    e_raw, ev_raw = builder(RAW)
    e_mask, ev_mask = builder(MASK)
    return dict(lot_id=lot_id, code=code, expl_raw=e_raw, expl_mask=e_mask, ev_raw=ev_raw, ev_mask=ev_mask,
                anchor=anchor)


# ====================================================================== bitim darajasidagi signallar
def sig_low_comp(L):
    rows = []
    # Taqqoslash: oldingi 12 oyda 4+ ishtirokchili lotlarning median pasayishi (faqat oldingi oylar).
    m = L.dt.dt.to_period("M")
    comp = L[(L.n_participants >= 4) & (L.price_drop >= 0)]
    by_m = comp.groupby(comp.dt.dt.to_period("M")).price_drop.apply(list)
    months = sorted(set(m.unique()) | set(by_m.index))
    bench = {}
    for mm in months:
        vals = [v for k in range(1, 13) for v in by_m.get(mm - k, [])]
        bench[mm] = float(np.median(vals)) if len(vals) >= 30 else None
    f = L[(L.n_participants <= LOWC_MAX_PART) & (L.price_drop >= 0) & (L.price_drop < LOWC_MAX_DROP)]
    for r, mm in zip(f.itertuples(), m[f.index]):
        b = bench.get(mm)

        def build(N, r=r, b=b):
            txt = (f"Faqat {r.n_participants} ishtirokchi, narx {_fmt_pct(r.price_drop)} ga tushgan"
                   + (f" (oldingi 12 oyda raqobatli lotlarda median {_fmt_pct(b)})." if b is not None else "."))
            return txt, dict(n_participants=int(r.n_participants), price_drop=float(r.price_drop),
                             benchmark_drop_4plus=b)
        rows.append(_row(r.lot_id, "low_comp_no_drop", build))
    return rows


def sig_name_similarity(L):
    rows = []
    cache = {}
    for r in L.itertuples():
        k = (r.customer_name, r.winner_name)
        if k not in cache:
            cache[k] = sorted(_toks(r.customer_name) & _toks(r.winner_name))
        common = cache[k]
        if len(common) >= NAME_MIN_COMMON:
            def build(N, r=r, common=common):
                return (f"Buyurtmachi va g'olib nomida bir xil noyob so'zlar bor: {', '.join(common)}.",
                        dict(customer=N(r.customer_name), winner=N(r.winner_name, r.w), common_words=common))
            rows.append(_row(r.lot_id, "name_similarity", build))
    return rows


def _icppa_market(icppa):
    """icppa (xarid.icppa.uz / xarid.uzex.uz) dan: g'olib (vendorInn) -> asosiy ENKT sinfi; (ENKT sinfi, viloyat) ->
    sotuvchilar va sanalar."""
    if icppa is None or not len(icppa):
        return None
    x = icppa[icppa.vendorInn.astype(str).str.match(r"^\d{9}$")].copy()
    x["cls"] = x.enktCodes.astype(str).str.split("\n").str[0].str[:5]
    x = x[x.cls.str.match(r"^\d\d\.\d\d$")]
    x["reg"] = x.regionName.map(ICPPA_REGION)
    x["t"] = x.date.values.astype("datetime64[ns]").astype("int64")
    by_vendor = x.groupby("vendorInn").cls.agg(lambda s: s.value_counts().index[0]).to_dict()
    mk = {}
    for (cls, reg), g in x.dropna(subset=["reg"]).groupby(["cls", "reg"]):
        mk[(cls, reg)] = (g.t.values, g.vendorInn.values)
    return by_vendor, mk


def sig_captured(D, L, icppa=None):
    """Egallangan buyurtmachi (KONTEKST): buyurtmachining oldingi >= 10 alohida xarid kunining >= 50% ida shu g'olib
    yutgan. Bozor nazorati icppa'dan: g'olibning asosiy ENKT sinfi x lot viloyati bozorida oldingi 12 oyda >= 3 xil
    sotuvchi bo'lsa. Viloyat noma'lum yoki icppa'da ma'lumot yo'q bo'lsa — tekshirib bo'lmaydi, yonmaydi.
    Tartibga solinadigan va takroriy xizmatlar (laboratoriya, ovqatlanish) chiqariladi."""
    ev = D[D.deal_status != REFUSED_SUPPLIER]
    day = _day(ev.t.values)
    e_c = pd.DataFrame(dict(k=ev.c.values, d=day)).drop_duplicates()
    e_cw = pd.DataFrame(dict(k=(ev.c + "|" + ev.w).values, d=day)).drop_duplicates()
    qd = _day(L.t.values)
    n_c = prior_counts(e_c.k.values, e_c.d.values, L.c.values, qd)
    n_cw = prior_counts(e_cw.k.values, e_cw.d.values, (L.c + "|" + L.w).values, qd)
    share = np.where(n_c > 0, n_cw / np.maximum(n_c, 1), 0.0)
    cand = (n_c >= CAPTURED_MIN_PRIOR) & (share >= CAPTURED_SHARE)
    market = _icppa_market(icppa)
    if market is None:
        return []
    by_vendor, mk = market
    rows = []
    year = 365 * DAY_NS
    for idx in np.flatnonzero(cand):
        r = L.iloc[idx]
        txt = f"{r.title} {r.customer_name} {r.sector if isinstance(r.sector, str) else ''}"
        if REGULATED.search(txt) or RECURRING.search(txt):
            continue
        if not (r.amount_som >= CAPTURED_MIN_AMOUNT):
            continue
        if not isinstance(r.region, str):
            continue
        stir = str(r.w)[2:] if str(r.w).startswith("S:") else None
        cls = by_vendor.get(stir)
        if not cls or (cls, r.region) not in mk:
            continue
        ts, vs = mk[(cls, r.region)]
        m = (ts < r.t) & (ts >= r.t - year)
        n_win = len(set(vs[m]))
        if n_win < MARKET_MIN_WINNERS:
            continue
        nc, ncw, sh = int(n_c[idx]), int(n_cw[idx]), float(share[idx])

        def build(N, r=r, nc=nc, ncw=ncw, sh=sh, n_win=n_win, cls=cls):
            return (f"Buyurtmachining oldingi {nc} ta alohida xarid kunidan {ncw} tasida ({_pct_uz(sh, 0)}) shu g'olib "
                    f"yutgan; uning bozorida (ENKT {cls} x viloyat, icppa, 12 oy) {n_win} ta xil sotuvchi bor.",
                    dict(prior_customer_events=nc, winner_prior_events=ncw, share=sh, market_winners_12m=n_win,
                         market=dict(enkt_class=cls, region=r.region, source="xarid.icppa.uz"),
                         winner=N(r.winner_name, r.w)))
        rows.append(_row(r.lot_id, "captured_customer", build))
    return rows


def refusal_events(D):
    """A rad etdi -> B oldi. Vaqt = RAD ETILGAN bitim vaqti (a.t). Olgan firmaning holati ham saqlanadi."""
    m = D[D.lot_id.duplicated(keep=False)].sort_values(["lot_id", "t", "deal_id"])
    ev = []
    for lot, g in m.groupby("lot_id", sort=False):
        rows = g.to_dict("records")
        for a, b in zip(rows, rows[1:]):
            if a["deal_status"] == REFUSED_SUPPLIER and a["w"] != b["w"]:
                ev.append((a["w"], a["winner_name"], b["w"], b["winner_name"], lot, a["t"], b["amount_som"], b["c"],
                           a["amount_som"], b["deal_status"], b["t"]))
    return pd.DataFrame(ev, columns=["ref", "ref_name", "tak", "tak_name", "lot_id", "t", "amount_som", "c",
                                     "refused_amount", "taker_status", "t_taken"])


def cycle_edge_times(E):
    """Har bir qirra uchun: u ichida bo'lgan 3-4 halqali sikl qachon to'liq hosil bo'lgani (eng erta)."""
    first = E.groupby(["ref", "tak"]).t.min().to_dict()
    G = nx.DiGraph()
    G.add_edges_from(first.keys())
    out = {}
    cycles = []
    for c in nx.simple_cycles(G, length_bound=4):
        if len(c) < 3:
            continue
        edges = list(zip(c, c[1:] + c[:1]))
        done = max(first[e] for e in edges)
        cycles.append((c, done))
        for e in edges:
            out[e] = min(out.get(e, np.iinfo(np.int64).max), done)
    return out, cycles


def sig_refusal(D, L, E, cyc_t, P_reserve):
    """Rad etish zanjiri. Faqat olgan firma shartnomani QABUL QILGAN (yoki kutilayotgan) uzatishlar. Tarix: alohida
    xaridlar, qat'iy oldingi kunlar, oxirgi 12 oy. 'Strategik' tegi: rad etgan firma shu hafta boshqa lotni yutgan."""
    rows = []
    if not len(E):
        return rows
    E = E[E.taker_status.isin(ACCEPTED_STATUSES)]
    if not len(E):
        return rows
    by_pair = defaultdict(list)
    for r in E.itertuples():
        by_pair[(r.ref, r.tak)].append((r.t, r.lot_id, r.c))
    out_edges = defaultdict(list)
    for r in E.itertuples():
        out_edges[r.ref].append((r.t, r.tak, r.lot_id, r.tak_name, r.c))
    names = dict(zip(E.ref, E.ref_name)) | dict(zip(E.tak, E.tak_name))
    hist_names = D.groupby("w").winner_name.agg(lambda s: list(dict.fromkeys(s))).to_dict()
    INF = np.iinfo(np.int64).max
    hist_ns = HIST_DAYS * DAY_NS
    wins = defaultdict(lambda: ([], []))
    for w_, t_, l_ in zip(D.w.values, D.t.values, D.lot_id.values):
        wins[w_][0].append(t_)
        wins[w_][1].append(l_)
    wins = {k: (np.array(a, dtype="int64"), np.array(b, dtype=object)) for k, (a, b) in wins.items()}

    def nm(N, name, key):
        cur = N(name, key)
        old = [N(x, key) for x in hist_names.get(key, []) if N(x, key) != cur]
        return cur + (f" (oldingi nomi: {', '.join(old[:2])})" if old else "")

    def prior_events(pair, t, own):
        d0 = t // DAY_NS
        return {(x[2], x[0] // DAY_NS) for x in by_pair.get(pair, [])
                if x[0] // DAY_NS < d0 and x[0] >= t - hist_ns and x[1] != own}

    def strategic(firm, t, own):
        ts, ls = wins.get(firm, (np.array([], dtype="int64"), np.array([], dtype=object)))
        m = (ts <= t) & (ts >= t - 7 * DAY_NS) & (ls != own)
        return int(len(set(ls[m])))

    Lidx = L.set_index("lot_id")
    done = set()
    for lot, g in E.groupby("lot_id"):
        if lot not in Lidx.index:
            continue
        t = Lidx.at[lot, "t"]
        hits = []
        for r in g.itertuples():
            same = prior_events((r.ref, r.tak), r.t, lot)
            rev = prior_events((r.tak, r.ref), r.t, lot)
            incyc = cyc_t.get((r.ref, r.tak), INF) // DAY_NS < r.t // DAY_NS
            if same or rev or incyc:
                hits.append((r, len(same), len(rev), incyc, len({c for c, _ in same | rev}), strategic(r.ref, r.t, lot)))
        if hits:
            def build(N, hits=hits):
                parts, evs = [], []
                for r, ns, nr, ic, ncust, strat in hits:
                    why = []
                    if ns:
                        why.append(f"bu juftlik oxirgi 12 oyda {ns} ta alohida xaridda takrorlangan")
                    if nr:
                        why.append(f"teskari yo'nalishda {nr} ta xaridda")
                    if ic:
                        why.append("firmalar rad etish halqasida")
                    if strat:
                        why.append(f"strategik: rad etgan firma shu hafta {strat} ta boshqa lotni yutgan")
                    parts.append(f"{nm(N, r.ref_name, r.ref)} rad etdi, lot {nm(N, r.tak_name, r.tak)} ga o'tdi va u shartnomani "
                                 f"qabul qilgan ({'; '.join(why)})")
                    evs.append(dict(refuser=N(r.ref_name, r.ref), taker=N(r.tak_name, r.tak), prior_events=ns,
                                    prior_reverse_events=nr, prior_customers=ncust, strong=ncust >= 2,
                                    in_cycle=bool(ic), strategic_refusal=bool(strat), refuser_wins_same_week=strat,
                                    taker_status=r.taker_status, refused_at=str(pd.Timestamp(r.t)),
                                    price_uplift=(float(r.amount_som / r.refused_amount - 1) if r.refused_amount else None)))
                return "; ".join(parts) + ".", dict(kind="own_refusal", chains=evs)
            rows.append(_row(lot, "refusal_chain", build, anchor=hits[0][0].ref))
            done.add(lot)
    pend = L[(L.deal_status == PRECONTRACT) & ~L.lot_id.isin(done) & L.w.isin(out_edges.keys())]
    for r in pend.itertuples():
        d0 = r.t // DAY_NS
        evs = [x for x in out_edges[r.w] if x[0] // DAY_NS < d0 and x[0] >= r.t - hist_ns and x[2] != r.lot_id]
        if not evs:
            continue
        per = defaultdict(set)
        for x in evs:
            per[x[1]].add((x[4], x[0] // DAY_NS))
        partners = []
        for T, es in sorted(per.items(), key=lambda kv: -len(kv[1])):
            rev = len(prior_events((T, r.w), r.t, r.lot_id))
            incyc = cyc_t.get((r.w, T), INF) // DAY_NS < d0
            if len(es) >= 2 or rev or incyc:
                partners.append((T, len(es), rev, incyc, len({c for c, _ in es})))
        if not partners:
            continue
        reserve = P_reserve.get(r.lot_id)
        res_partner = next((p for p in partners if p[0] == reserve), None) if reserve else None

        def build(N, r=r, partners=partners, res_partner=res_partner):
            T, n, rev, ic, nc = res_partner or partners[0]
            txt = (f"Shartnomadan oldingi bosqich: g'olib {nm(N, r.winner_name, r.w)} oxirgi 12 oyda {n} ta alohida xaridda "
                   f"({nc} ta buyurtmachi) lotni rad etib {nm(N, names.get(T, T), T)} ga o'tkazgan"
                   + (f", teskari yo'nalishda {rev} ta xaridda" if rev else "") + (", halqada" if ic else "") + ".")
            if res_partner:
                txt += " Shu lotda zahira g'olib aynan o'sha firma."
            return txt, dict(kind="winner_history", winner=N(r.winner_name, r.w), partners=[
                dict(taker=N(names.get(T, T), T), prior_events=int(n), prior_customers=int(c_), strong=c_ >= 2,
                     prior_reverse_events=int(rv), in_cycle=bool(ci)) for T, n, rv, ci, c_ in partners[:5]],
                reserve_is_partner=bool(res_partner))
        rows.append(_row(r.lot_id, "refusal_chain", build, anchor=r.w))
    return rows


def _rotation_eval(seq_codes, rng):
    vals, cnts = np.unique(seq_codes, return_counts=True)
    order = np.argsort(-cnts, kind="stable")
    vals, cnts = vals[order], cnts[order]
    best = None
    for k in (2, 3, 4):
        if len(vals) < k:
            break
        core = vals[:k]
        coverage = cnts[:k].sum() / len(seq_codes)
        p = cnts[:k] / cnts[:k].sum()
        evenness = float(-(p * np.log(p)).sum() / np.log(k))
        cs = seq_codes[np.isin(seq_codes, core)]
        sw = (cs[1:] != cs[:-1]).mean()
        exp_sw = 1 - (p ** 2).sum()
        ratio = sw / exp_sw if exp_sw > 0 else 0
        score = coverage * evenness * min(ratio, 1.5)
        if best is None or score > best["score"]:
            best = dict(k=k, coverage=coverage, evenness=evenness, ratio=ratio, score=score, cs=cs, core=core)
    if best is None or not (best["coverage"] >= 0.6 and best["evenness"] >= 0.85 and best["ratio"] >= 1.0):
        return None
    cs = best["cs"]
    obs = (cs[1:] != cs[:-1]).sum()
    perm = rng.permuted(np.tile(cs, (ROT_PERM, 1)), axis=1)
    sw = (perm[:, 1:] != perm[:, :-1]).sum(1)
    best["p"] = float((1 + (sw >= obs).sum()) / (ROT_PERM + 1))
    return best if best["p"] <= 0.1 else None


def protocol_cobids(L, B):
    """Bayonnomalarda birga qatnashgan firma juftliklari -> eng erta sana (ns)."""
    t0 = L.set_index("lot_id").first_dt
    out = {}
    for lot, g in B.groupby("lot_id"):
        if lot not in t0.index:
            continue
        t = int(pd.Timestamp(t0[lot]).value)
        ks = sorted(set(g.key))
        for a, b in itertools.combinations(ks, 2):
            if out.get((a, b), np.iinfo(np.int64).max) > t:
                out[(a, b)] = t
    return out


def sig_rotation(L, cobid=None):
    """Oy boshidagi holat: buyurtmachining shu oy boshigacha bo'lgan lotlari (oxirgi g'olib) ketma-ketligi."""
    rows = []
    rng = np.random.default_rng(42)
    Ls = L.sort_values(["t", "lot_id"]).copy()
    Ls["c"] = Ls.c.astype(str) + "|" + Ls.sector.fillna("?").astype(str)      # buyurtmachi x soha
    cobid = cobid or {}
    tot = Ls.c.value_counts()
    cands = tot[tot >= ROT_MIN_PRIOR + 1].index
    sub = Ls[Ls.c.isin(cands)]
    wcodes = pd.Index(sub.w.unique())
    names = dict(zip(sub.w, sub.winner_name))
    for c, g in sub.groupby("c", sort=False):
        # ketma-ketlik alohida xarid kunlari bo'yicha: bir kunlik seriya bitta hodisa (oxirgi g'olib)
        gs = g.assign(_d=g.t.values // DAY_NS).drop_duplicates("_d", keep="last")
        t = gs.t.values
        wcs = wcodes.get_indexer(gs.w.values)
        wc = wcodes.get_indexer(g.w.values)
        mstart = g.dt.dt.to_period("M").dt.start_time.values.astype("int64")
        for ms in np.unique(mstart):
            n_prior = np.searchsorted(t, ms, "left")
            if n_prior < ROT_MIN_PRIOR:
                continue
            res = _rotation_eval(wcs[:n_prior], rng)
            if res is None:
                continue
            core = set(res["core"].tolist())
            ck = sorted(wcodes[i] for i in res["core"])
            if not any(cobid.get((a_, b_), np.iinfo(np.int64).max) < ms for a_, b_ in itertools.combinations(ck, 2)):
                continue                       # navbatlashgan firmalar bir-biriga qarshi taklif bermagan bo'lsa — yo'q
            idx = np.flatnonzero((mstart == ms) & np.isin(wc, list(core)))
            if not len(idx):
                continue
            core_keys = [wcodes[i] for i in res["core"]]
            first = list(dict.fromkeys(res["cs"].tolist()))
            pattern = "".join("ABCD"[first.index(x)] for x in res["cs"][-24:])
            for i in idx:
                r = g.iloc[i]

                def build(N, r=r, res=res, core_keys=core_keys, pattern=pattern, n_prior=n_prior):
                    return (f"Buyurtmachining oldingi {n_prior} ta alohida xarid kunida {res['k']} ta firma navbatma-navbat yutgan "
                            f"({pattern[-12:]}), tasodif ehtimoli p={res['p']:.3f}; shu lot g'olibi ulardan biri.",
                            dict(prior_lots=int(n_prior), k=int(res["k"]), coverage=float(res["coverage"]),
                                 evenness=float(res["evenness"]), switch_ratio=float(res["ratio"]),
                                 p_value=float(res["p"]), pattern=pattern,
                                 firms=[N(names.get(k), k) for k in core_keys],
                                 snapshot=str(pd.Timestamp(ms).date())))
                rows.append(_row(r.lot_id, "rotation", build))
    return rows


# ====================================================================== bayonnoma signallari
def _bb_low(w, ms, p0, rho=BB_RHO):
    """P(W <= w), W = sum_e W_e, W_e ~ BetaBinomial(m_e, a, b): bitta xarid ichidagi lotlar o'zaro bog'liq."""
    from scipy.stats import betabinom
    p0 = min(max(p0, 1e-3), 0.999)
    a = p0 * (1 - rho) / rho
    b = (1 - p0) * (1 - rho) / rho
    pmf = np.array([1.0])
    for m in ms:
        pm = betabinom.pmf(np.arange(m + 1), m, a, b)
        pmf = np.convolve(pmf, pm)[: w + 1]
    return float(pmf[: w + 1].sum())


def _p_text(pv):
    """p ni faqat ma'noli bo'lganda ko'rsatish; aks holda oddiy so'z bilan."""
    if pv is None or pv >= 0.05:
        return "statistik test kuchsiz, aniq qoida bajarilgan"
    return "p≈" + (f"{pv:.3f}" if pv >= 0.001 else "<0.001")


def _holm(pvals):
    """Holm tuzatishi: bir lotdagi bir nechta firma tekshirilganda."""
    m = len(pvals)
    order = sorted(range(m), key=lambda i: pvals[i])
    adj, run = [1.0] * m, 0.0
    for rank, i in enumerate(order):
        run = max(run, min(1.0, pvals[i] * (m - rank)))
        adj[i] = run
    return adj


def _assign_events(recs):
    """Xarid hodisasi = (buyurtmachi, takliflar topshirilgan oyna +-3 kun). Bir kecha topshirilgan paket, bayonnomalari
    3–5 kun ichida chiqsa ham, bitta hodisa bo'ladi."""
    by_c = defaultdict(list)
    for r in recs.values():
        by_c[r["cust"]].append(r)
    win = EVENT_WINDOW_DAYS * DAY_NS
    for c, rs in by_c.items():
        rs.sort(key=lambda r: r["sub_t"])
        k, start = -1, None
        for r in rs:
            if start is None or r["sub_t"] - start > win:
                k += 1
                start = r["sub_t"]
            r["event"] = (c, k)


def _lot_records(L, P, B, TS):
    Li = L.set_index("lot_id")
    P = P[P.lot_id.isin(Li.index)].drop_duplicates("lot_id").set_index("lot_id")
    tech = {}
    if TS is not None and len(TS):
        t = TS[TS.eval_type.astype(str).str.startswith("Эксперт") & (TS.max_score > 0)]
        agg = t.groupby(["lot_id", "key"]).agg(s=("score", "sum"), m=("max_score", "sum"))
        for (lot, key), r in agg.iterrows():
            tech.setdefault(lot, {})[key] = float(r.s / r.m) if r.m else None
    recs = {}
    for lot, g in B.groupby("lot_id"):
        if lot not in P.index:
            continue
        p = P.loc[lot]
        start = p["start"] if pd.notna(p["start"]) and p["start"] > 0 else None
        g = g.drop_duplicates("key").copy()
        g["tot"] = g.total.where(g.total > 0, g.novat.fillna(0) + g.vat.fillna(0))
        g["ratio"] = g.tot / start if start else np.nan
        g["price"] = g["eval"].where(g["eval"] > 0, g.novat)
        g = g.sort_values(["is_winner", "final", "price"], ascending=[False, False, True]).reset_index(drop=True)
        g["rank"] = np.arange(len(g))
        priced = g[(g.price > 0) & g.qualified.fillna(True).astype(bool)]
        win = g[g.is_winner]
        wkey = win.key.iat[0] if len(win) else None
        wprice = float(win.price.iat[0]) if len(win) and pd.notna(win.price.iat[0]) and win.price.iat[0] > 0 else None
        minp = float(priced.price.min()) if len(priced) else None
        cheapest = priced.sort_values("price").key.iat[0] if len(priced) else None
        w_cheapest = wprice is not None and minp is not None and wprice <= minp * (1 + 1e-9)
        ball = "ball" in str(p.get("valuation", "") or "").lower()
        wr = win.ratio.iat[0] if len(win) and pd.notna(win.ratio.iat[0]) else None
        first = Li.at[lot, "first_dt"]
        t0 = int(pd.Timestamp(first).value)
        sub = g.submitted.dropna()
        sub_t = int(sub.min().value) if len(sub) else t0
        rec = dict(lot=lot, t=t0, day=t0 // DAY_NS, sub_t=sub_t, cust=str(Li.at[lot, "c"]), g=g, n=len(g), wkey=wkey,
                   winner_ratio=float(wr) if wr is not None else None, w_cheapest=w_cheapest, ball=ball,
                   price_ok=not (ball and not w_cheapest), date=str(pd.Timestamp(first).date()), start=start)
        rec["tech"] = None
        tl = tech.get(lot, {})
        if ball and not w_cheapest and wkey in tl and cheapest in tl and tl[wkey] is not None and tl[cheapest] is not None:
            adv = tl[wkey] - tl[cheapest]
            wt = float(win.tot.iat[0]) if len(win) and pd.notna(win.tot.iat[0]) else None
            ct = float(priced.loc[priced.key == cheapest, "tot"].iat[0]) if cheapest in set(priced.key) else None
            rec["tech"] = dict(adv=adv, w_share=tl[wkey], c_share=tl[cheapest], cheapest=cheapest,
                               more_expensive=(wt / ct - 1) if wt and ct else None)   # QQS bilan, takliflar jadvali kabi
        rec["tech_pattern"] = rec["tech"] is not None and rec["tech"]["adv"] >= TECH_ADV
        rec["leak"] = None
        s = g[g.price > 0].dropna(subset=["submitted"])
        if w_cheapest and len(priced) >= 2 and wkey in set(s.key):
            p2 = float(priced.sort_values("price").price.iat[1])
            gap = (p2 - wprice) / p2 if p2 else None
            wt_ = s.loc[s.key == wkey, "submitted"].iat[0]
            others = s.loc[s.key != wkey, "submitted"]
            below_ceiling = bool((priced.ratio < 0.99).any())          # narx shipi artefaktini chiqarish
            if gap is not None and 0 < gap < LEAK_GAP and len(others) and wt_ > others.max() and below_ceiling:
                rec["leak"] = dict(gap=gap, winner_at=str(wt_), prev_last_at=str(others.max()),
                                   minutes_after=float((wt_ - others.max()).total_seconds() / 60))
        rec["leak_pattern"] = rec["leak"] is not None
        recs[lot] = rec
    _assign_events(recs)
    return recs


def protocol_signals(L, P, B, D, near_x, TS=None):
    """Bayonnoma signallari. Tarix = oldingi alohida XARIDLAR (buyurtmachi x topshirish oynasi +-3 kun), bayonnomasi
    qat'iy oldingi kunda chiqqan va joriy xariddan boshqa xariddagi lotlar."""
    rows, pair_rows = [], []
    if not len(P):
        return rows, pair_rows
    recs = _lot_records(L, P, B, TS)
    order = sorted(recs.values(), key=lambda r: r["t"])
    firm_idx = defaultdict(list)
    for r in order:
        for k in r["g"].key:
            firm_idx[k].append(r)
    names = dict(zip(B.key, B.firm))
    wins_days = defaultdict(list)
    for w_, t_ in zip(D.w.values, D.t.values):
        wins_days[w_].append(t_ // DAY_NS)
    wins_days = {k: np.sort(np.array(v, dtype="int64")) for k, v in wins_days.items()}
    recs_by_event = defaultdict(list)
    for r in order:
        recs_by_event[r["event"]].append(r)
    pat = {"tech": defaultdict(list), "leak": defaultdict(list)}
    for r in order:
        if r["tech_pattern"]:
            pat["tech"][r["cust"]].append((r["day"], r["event"]))
        if r["leak_pattern"]:
            pat["leak"][r["cust"]].append((r["day"], r["event"]))
    hist_ns = HIST_DAYS * DAY_NS

    for cur in order:
        lot, g, d0, ev0 = cur["lot"], cur["g"], cur["day"], cur["event"]
        keys = list(dict.fromkeys(g.key.tolist()))
        kset = set(keys)
        prior = {}
        for k in keys:
            for r in firm_idx[k]:
                if r["day"] < d0 and r["event"] != ev0:
                    prior[r["lot"]] = r
        prior = sorted(prior.values(), key=lambda r: r["t"])
        fl = defaultdict(list)          # firm -> [(event, won, res, n)]
        decor = defaultdict(dict)       # firm -> event -> info (<= 12 oy)
        pl = defaultdict(list)          # (a,b) -> [(event, wa, wb, n)]
        plots = defaultdict(list)
        for r in prior:
            gg = r["g"]
            pres = gg[gg.key.isin(kset)]
            for x in pres.itertuples():
                fl[x.key].append((r["event"], bool(x.is_winner), bool(x.is_reserve), r["n"]))
                if (r["t"] >= cur["t"] - hist_ns and r["price_ok"] and not x.is_winner and pd.notna(x.ratio)
                        and x.ratio >= DECOR_BID_RATIO and r["winner_ratio"] is not None
                        and r["winner_ratio"] <= DECOR_WIN_RATIO):
                    decor[x.key].setdefault(r["event"], dict(lot_id=r["lot"], date=r["date"],
                                                             bid_ratio=round(float(x.ratio), 4),
                                                             winner_ratio=round(r["winner_ratio"], 4)))
            pk = sorted(pres.key.unique())
            if len(pk) >= 2:
                byk = {x.key: x for x in pres.itertuples()}
                for a, b in itertools.combinations(pk, 2):
                    ra, rb = byk[a], byk[b]
                    pl[(a, b)].append((r["event"], bool(ra.is_winner), bool(rb.is_winner), r["n"]))
                    plots[(a, b)].append(dict(lot_id=r["lot"], date=r["date"],
                                              a_ratio=None if pd.isna(ra.ratio) else round(float(ra.ratio), 4),
                                              b_ratio=None if pd.isna(rb.ratio) else round(float(rb.ratio), 4),
                                              winner="a" if ra.rank < rb.rank else "b",
                                              a_won_lot=bool(ra.is_winner), b_won_lot=bool(rb.is_winner)))

        def per_event(items):
            cnt = Counter(e for e, *_ in items)
            return list(cnt.values()), len(cnt), len({e[0] for e in cnt})

        # --- doim 2-o'rinda: lot darajasida beta-binomial (xarid ichidagi bog'liqlik) yoki aniq qoida (>= 2 xarid)
        cand = []
        for k in keys:
            it = fl.get(k, [])
            if not it:
                continue
            n = len(it)
            w = sum(x[1] for x in it)
            res = sum(x[2] for x in it)
            ms, n_ev, n_c = per_event(it)
            p0 = float(np.mean([1.0 / max(2, x[3]) for x in it]))
            pv = _bb_low(w, ms, p0) if n_ev >= 2 else 1.0
            cand.append(dict(k=k, n=n, w=w, res=res, p0=p0, pv=pv, ev=n_ev, c=n_c))
        adj = _holm([c_["pv"] for c_ in cand]) if cand else []
        hits = []
        for c_, pa in zip(cand, adj):
            c_["pa"] = pa
            c_["rule"] = c_["n"] >= 10 and c_["w"] == 0 and c_["res"] / c_["n"] >= 0.8 and c_["ev"] >= 2
            if c_["rule"] or (c_["ev"] >= 2 and c_["res"] >= 2 and pa < BINOM_ALPHA):
                dw = wins_days.get(c_["k"])
                c_["deal_wins"] = int(np.searchsorted(dw, d0, "left")) if dw is not None else 0
                hits.append(c_)
        if hits:
            def build(N, hits=hits):
                s_ = "; ".join(f"{N(names[h['k']], h['k'])} oldingi {h['ev']} ta alohida xariddagi {h['n']} ta lotda "
                               f"({h['c']} ta buyurtmachi) {h['w']} marta yutgan (kutilgan ≈ {h['n'] * h['p0']:.1f}; "
                               f"{_p_text(h['pa'])}), {h['res']} marta zahira g'olib bo'lgan" for h in hits)
                return s_ + ".", dict(firms=[dict(firm=N(names[h['k']], h['k']), lots=h["n"], events=h["ev"], wins=h["w"],
                                                  expected_wins=round(h["n"] * h["p0"], 2),
                                                  p_value=round(h["pa"], 5) if h["pa"] < 0.05 else None,
                                                  reserve_lots=h["res"], reserve_share=round(h["res"] / h["n"], 3),
                                                  explicit_rule=h["rule"], customers=h["c"], strong=h["c"] >= 2,
                                                  deal_wins_prior=h["deal_wins"], prior_reserve=h["res"],
                                                  test="beta-binomial (rho=0.3), Holm") for h in hits])
            rows.append(_row(lot, "perennial_runner_up", build, anchor=hits[0]["k"]))

        # --- bitta xarid ichidagi qopqoq: shu xaridda (oldingi vaqtdagi lotlar + joriy) >= 5 lotda zahira bir firma, >= 99%
        res_cur = g[g.is_reserve]
        if len(res_cur) and pd.notna(res_cur.ratio.iat[0]) and res_cur.ratio.iat[0] >= DECOR_BID_RATIO:
            R = res_cur.key.iat[0]
            same_ev = [r for r in recs_by_event.get(ev0, []) if r["t"] <= cur["t"]]
            cnt = 0
            for r in same_ev:
                rr = r["g"][r["g"].is_reserve]
                if len(rr) and rr.key.iat[0] == R and pd.notna(rr.ratio.iat[0]) and rr.ratio.iat[0] >= DECOR_BID_RATIO:
                    cnt += 1
            if cnt >= PKG_MIN_LOTS:
                def build(N, R=R, cnt=cnt, n_ev=len(same_ev)):
                    return (f"Shu xaridning {cnt} ta lotida (shu paygacha chiqqan {n_ev} tadan) zahira g'olib hamisha "
                            f"{N(names[R], R)} bo'lgan va boshlang'ich narxning >=99% ini taklif qilgan.",
                            dict(firm=N(names[R], R), lots_same_reserve=cnt, lots_in_package_so_far=n_ev,
                                 threshold_lots=PKG_MIN_LOTS))
                rows.append(_row(lot, "within_package_cover", build, anchor=cur["wkey"] or R))

        # --- bezak taklif: firma SHU lotda >=99% bilan qatnashgan, g'olib emas, oldingi 12 oyda >=2 xaridda shunday
        cur_bid = {x.key: x for x in g.itertuples()}
        hits = []
        for k in keys:
            x = cur_bid[k]
            if x.is_winner or pd.isna(x.ratio) or x.ratio < DECOR_BID_RATIO or not cur["price_ok"]:
                continue
            evs = decor.get(k, {})
            if len(evs) >= 2:
                hits.append((k, evs, float(x.ratio)))
        if hits:
            def build(N, hits=hits):
                s = "; ".join(f"{N(names[k], k)} shu lotda boshlang'ich narxning {_pct_uz(r, 1)} ini taklif qilgan va oldingi "
                              f"12 oyda {len(v)} ta alohida xaridda ({len({e[0] for e in v})} ta buyurtmachi) ham g'olib "
                              f"narxni >=5% tushirganda >=99% bilan qatnashgan" for k, v, r in hits)
                return s + ".", dict(firms=[dict(firm=N(names[k], k), times=len(v), events=len(v),
                                                 customers=len({e[0] for e in v}), strong=len({e[0] for e in v}) >= 2,
                                                 history=list(v.values())[-6:], current_ratio=round(r, 4))
                                            for k, v, r in hits])
            rows.append(_row(lot, "decorative_bid", build, anchor=hits[0][0]))

        # --- doim yutqazadigan juftlik: lot darajasida beta-binomial yoki aniq qoida
        hits = []
        for (a, b), it in pl.items():
            n = len(it)
            wa = sum(x[1] for x in it)
            wb = sum(x[2] for x in it)
            ms, n_ev, n_c = per_event(it)
            hist = plots[(a, b)]
            pair_rows.append(dict(lot_id=lot, a_key=a, b_key=b, a_name=names[a], b_name=names[b], together=n_ev,
                                  lots=n, customers=n_c, a_beats_b=sum(h["winner"] == "a" for h in hist),
                                  b_beats_a=sum(h["winner"] == "b" for h in hist), history=hist[-10:]))
            loser, winner, wl, ww = (a, b, wa, wb) if wa <= wb else (b, a, wb, wa)
            if ww < int(np.ceil(n / 2)):
                continue
            p0 = float(np.mean([1.0 / max(2, x[3]) for x in it]))
            rule = n >= 10 and wl == 0 and n_ev >= 2
            pv = min(1.0, 2 * _bb_low(wl, ms, p0)) if n_ev >= 2 else 1.0     # yutqazuvchi tanlangan: x2
            if rule or (n_ev >= 2 and pv < BINOM_ALPHA):
                hits.append(dict(w=winner, l=loser, n=n, ev=n_ev, wl=wl, ww=ww, p0=p0, pv=pv, c=n_c, rule=rule,
                                 lots=[h["lot_id"] for h in hist][-6:]))
        if hits:
            hits.sort(key=lambda h: h["pv"])

            def build(N, hits=hits):
                s = "; ".join(f"{N(names[h['w']], h['w'])} va {N(names[h['l']], h['l'])} oldingi {h['ev']} ta alohida xariddagi "
                              f"{h['n']} ta lotda ({h['c']} ta buyurtmachi) birga qatnashgan: {N(names[h['l']], h['l'])} "
                              f"{h['wl']} marta yutgan (kutilgan ≈ {h['n'] * h['p0']:.1f}; {_p_text(h['pv'])}), sherigi "
                              f"{h['ww']} marta" for h in hits[:3])
                return s + ".", dict(pairs=[dict(winner=N(names[h['w']], h['w']), loser=N(names[h['l']], h['l']),
                                                 together=h["ev"], events=h["ev"], lots_together=h["n"],
                                                 loser_wins=h["wl"], partner_wins=h["ww"],
                                                 expected_wins=round(h["n"] * h["p0"], 2),
                                                 p_value=round(h["pv"], 5) if h["pv"] < 0.05 else None,
                                                 explicit_rule=h["rule"], customers=h["c"], strong=h["c"] >= 2,
                                                 lots=h["lots"], test="beta-binomial (rho=0.3), x2 (yutqazuvchi tanlangan)")
                                            for h in hits[:5]])
            rows.append(_row(lot, "always_loser_pair", build, anchor=hits[0]["l"]))

        # --- narxlar to'planishi: chegirma (1 - taklif/start) bo'yicha CV; hammasi teng yoki o'rtacha chegirma <2% bo'lsa yo'q
        pr = g[(g.price > 0) & g.qualified.fillna(True).astype(bool)]
        if len(pr) >= 3 and cur["price_ok"] and cur["start"]:
            disc = np.sort((1 - pr.ratio.dropna().values.astype(float)))[::-1]
            prices = np.sort(pr.tot.values.astype(float))                 # CV va RD bir xil asosda (QQS bilan)
            if len(disc) >= 3 and np.ptp(prices) > 0 and disc.mean() >= DISC_MIN_MEAN:
                cvd = float(np.std(disc) / np.mean(disc))
                sd = np.std(prices[1:], ddof=1)
                rd = float((prices[1] - prices[0]) / sd) if sd > 0 else float("inf")
                if cvd <= DISC_CV_MAX and rd >= CLUSTER_RD:
                    def build(N, cvd=cvd, rd=rd, n=len(disc), md=float(disc.mean())):
                        return (f"{n} ta taklifning chegirmalari bir-biriga juda yaqin: o'rtacha chegirma {_pct_uz(md)}, "
                                f"chegirmalar o'zgaruvchanligi (CV) {_pct_uz(cvd)}; eng arzon taklif ajralib turadi (RD {rd:.2f}).",
                                dict(n_bids=n, cv_discount=cvd, mean_discount=md, rd=None if np.isinf(rd) else rd,
                                     cv_threshold=DISC_CV_MAX, rd_threshold=CLUSTER_RD, min_mean_discount=DISC_MIN_MEAN))
                    rows.append(_row(lot, "price_clustering", build))
        # --- QQS anomaliyasi (+ juftlik: ikki taklifda bir xil g'ayrioddiy QQS)
        vr = g.vat / g.novat
        typo = g.vat.round(2).isin(VAT_TYPOS)                       # stavka summa maydoniga yozilgan (12, 12000 ...)
        odd = g[(vr > 0) & ~typo & ((vr < VAT_MAX) | ((vr > 0.02) & ((vr - 0.12).abs() > 0.005)))]
        vh = g[(vr > 0) & (vr < VAT_MAX) & ~typo]
        vc = odd.vat.round(2).value_counts()
        pair_odd = bool(len(vc) and vc.iloc[0] >= 2)                # aynan bir xil QQS summasi >= 2 taklifda
        if len(vh):
            def build(N, vh=vh, vr=vr, pair_odd=pair_odd, odd=odd):
                s = "; ".join(f"{N(x['firm'], x.key)} taklifida QQS sof narxning {vr[i] * 100:.2f}% i" for i, x in vh.iterrows())
                if pair_odd:
                    s += f". {int(odd.vat.round(2).value_counts().iloc[0])} ta taklifda aynan bir xil g'ayrioddiy QQS summasi — bir qo'l bilan tayyorlangan bo'lishi mumkin"
                return s + " (odatda 12%).", dict(bids=[dict(firm=N(x['firm'], x.key), vat=float(x.vat), net=float(x.novat),
                                                            ratio=float(vr[i])) for i, x in vh.iterrows()],
                                                  pair_same_odd_vat=bool(pair_odd))
            rows.append(_row(lot, "vat_anomaly", build))
        # --- yaqin topshirish: faqat malakadan o'tgan va narxi bor takliflar
        s = g[(g.price > 0) & g.qualified.fillna(True).astype(bool)].dropna(subset=["submitted"]).sort_values("submitted")
        if len(s) >= 2 and near_x is not None:
            tt = s.submitted.values.astype("datetime64[m]").astype("int64")
            gaps = np.diff(tt)
            i = int(np.argmin(gaps))
            if gaps[i] <= near_x:
                a, b = s.iloc[i], s.iloc[i + 1]
                n_close = int((gaps <= near_x).sum())

                def build(N, a=a, b=b, gap=int(gaps[i]), n_close=n_close):
                    return (f"{N(a['firm'], a.key)} va {N(b['firm'], b.key)} takliflari {gap} daqiqa farq bilan "
                            f"topshirilgan (chegara {near_x} daqiqa).",
                            dict(first=N(a["firm"], a.key), second=N(b["firm"], b.key),
                                 first_at=str(a.submitted), second_at=str(b.submitted), gap_min=gap,
                                 threshold_min=int(near_x), close_pairs=n_close))
                rows.append(_row(lot, "near_simultaneous", build))
        # --- texnik ball hal qildi
        if cur["tech_pattern"]:
            pe = {e for d, e in pat["tech"][cur["cust"]] if d < d0 and e != ev0}
            if len(pe) >= 1:
                tch = cur["tech"]

                def build(N, tch=tch, n=len(pe)):
                    me = tch["more_expensive"]
                    return (f"G'olib eng arzon taklifdan {_pct_uz(me) if me is not None else '?'} qimmat (QQS bilan) bo'lsa ham, "
                            f"ekspert (sub'ektiv) mezonlarda ball ulushi {_pct_uz(tch['adv'], 0)} yuqori bo'lgani uchun yutgan; "
                            f"shu buyurtmachida bu holat oldingi {n} ta alohida xaridda ham bo'lgan.",
                            dict(winner_more_expensive=me, price_basis="QQS bilan", tech_advantage=round(tch["adv"], 4),
                                 winner_expert_share=round(tch["w_share"], 4), cheapest_expert_share=round(tch["c_share"], 4),
                                 cheapest=N(names.get(tch["cheapest"], tch["cheapest"]), tch["cheapest"]),
                                 prior_events_same_customer=n, threshold=TECH_ADV))
                rows.append(_row(lot, "tech_decided", build))
        # --- ma'lumot sizishi belgisi
        if cur["leak_pattern"]:
            pe = {e for d, e in pat["leak"][cur["cust"]] if d < d0 and e != ev0}
            if len(pe) >= 1:
                lk = cur["leak"]

                def build(N, lk=lk, n=len(pe)):
                    return (f"G'olib oxirgi bo'lib ({lk['minutes_after']:.0f} daqiqa keyin) topshirgan va 2-taklifdan atigi "
                            f"{_pct_uz(lk['gap'], 2)} arzon; shu buyurtmachida bu holat oldingi {n} ta alohida xaridda ham bo'lgan.",
                            dict(gap_to_second=round(lk["gap"], 5), winner_submitted_at=lk["winner_at"],
                                 previous_last_at=lk["prev_last_at"], minutes_after=round(lk["minutes_after"], 1),
                                 prior_events_same_customer=n, threshold=LEAK_GAP))
                rows.append(_row(lot, "info_leak", build))
    return rows, pair_rows


def sig_lot_splitting(L):
    """Xaridni bo'lish: bir buyurtmachi + bir g'olib + bir soha (ENKT o'rniga soha yorlig'i), 30 kun ichida (joriy lot
    va undan oldingilar), har bir lot 25 000 BHM chegarasidan 2% gacha pastda, yig'indisi esa chegaradan yuqori."""
    rows = []
    x = L[(L.currency == "Сум") & L.bhm.notna() & (L.start_amount > 0)].copy()
    x["r"] = x.start_amount / x.bhm
    band = x[(x.r >= SPLIT_T_BHM * (1 - SPLIT_BAND)) & (x.r < SPLIT_T_BHM)]
    for (c, w, s), g in band.groupby(["c", "w", band.sector.fillna("?")]):
        if len(g) < 2:
            continue
        g = g.sort_values("t")
        ts = g.t.values
        for i in range(len(g)):
            m = (ts <= ts[i]) & (ts >= ts[i] - SPLIT_DAYS * DAY_NS)
            sub = g[m]
            if len(sub) >= 2 and sub.r.sum() > SPLIT_T_BHM:
                r = g.iloc[i]

                def build(N, r=r, sub=sub):
                    return (f"Bir buyurtmachi shu g'olib bilan 30 kun ichida {len(sub)} ta lot tuzgan; har biri 25 000 BHM "
                            f"chegarasidan 2% gacha past, jami {sub.r.sum():,.0f} BHM — chegaradan yuqori.".replace(",", " "),
                            dict(lots=sub.lot_id.tolist(), n=int(len(sub)), sum_bhm=float(sub.r.sum()),
                                 threshold_bhm=SPLIT_T_BHM, sector=s if s != "?" else None,
                                 note="ENKT kodi etender bitimlarida yo'q; soha yorlig'i ENKT o'rnida ishlatilgan."))
                rows.append(_row(r.lot_id, "lot_splitting", build))
    return rows


def calibrate_near_x(P, B, cutoff_ns):
    """X = kalibrlash davridagi (cutoff dan oldin) TASODIFIY guruh lotlarida takliflar orasidagi eng kichik farqning
    5-persentili (daqiqa), [1, 10] oralig'ida."""
    lots = P[(P.group == "random") & (P.proto_t < cutoff_ns)].lot_id
    gaps = []
    for lot, g in B[B.lot_id.isin(lots)].groupby("lot_id"):
        s = g.submitted.dropna().sort_values()
        if len(s) >= 2:
            gaps.append(np.diff(s.values.astype("datetime64[m]").astype("int64")).min())
    if not gaps:
        return 3, 0
    x = int(np.clip(np.floor(np.percentile(gaps, 5)), 1, 10))
    return x, len(gaps)


def compute_signals(D, L, P, B, near_x, TS=None, icppa=None):
    """Hammasini hisoblaydi. Qaytaradi: signals DataFrame, pairs DataFrame, refusal events, cycles."""
    E = refusal_events(D)
    cyc_t, cycles = cycle_edge_times(E) if len(E) else ({}, [])
    reserve_key = {}
    if len(B):
        r = B[B.is_reserve].drop_duplicates("lot_id")
        reserve_key = dict(zip(r.lot_id, r.key))
    rows = []
    rows += sig_low_comp(L)
    rows += sig_name_similarity(L)
    rows += sig_captured(D, L, icppa)
    rows += sig_refusal(D, L, E, cyc_t, reserve_key)
    rows += sig_rotation(L, protocol_cobids(L, B) if len(B) else {})
    if "bhm" in L.columns:
        rows += sig_lot_splitting(L)
    prow, pairs = protocol_signals(L, P, B, D, near_x, TS)
    rows += prow
    S = pd.DataFrame(rows, columns=["lot_id", "code", "expl_raw", "expl_mask", "ev_raw", "ev_mask", "anchor"])
    return S, pd.DataFrame(pairs), E, cycles
