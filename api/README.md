# Risk — backend (pipeline + API)

AI-10: tenderlarda til biriktirish xavfini skrining qilish. **Signal, ayblov emas.** Yakuniy qarorni inson qabul qiladi.

## Ishga tushirish (Windows, loyiha ildizi `C:\Hakatonlar\Tender`)

```bash
python -m venv .venv
.venv\Scripts\activate                     # Git Bash: source .venv/Scripts/activate
pip install -r app/api/requirements.txt
set PYTHONIOENCODING=utf-8                 # Git Bash: export PYTHONIOENCODING=utf-8
python app/pipeline/build.py               # ~3 daqiqa: app/data/*.parquet, meta.json, metrics.json
                                           # (--fast: sintetik tekshiruvsiz)
uvicorn app.api.main:app --host 127.0.0.1 --port 8020
```

Tarmoqqa hech qanday so'rov yuborilmaydi. Hamma narsa `external/risk-data`, `data/raw`, `data/processed` va
`external/risk/data/demo` dagi oflayn fayllardan olinadi. `POST /api/admin/reload` qayta qurilgan parquet fayllarni
server to'xtamasdan yuklaydi. Demo holatini tozalash uchun `app/data/state.json` faylini o'chiring.

**Ma'lumot: etender.uzex.uz, xarid.icppa.uz (manba ko'rsatilishi shart); bayonnomalar va reestr signallari:
NeoTech jamoasi (Risk), MIT.**

## Kirish ma'lumotlari

| Manba | Hajm | Nima uchun |
|---|---|---|
| `external/risk-data/etender_deals.parquet` (NeoTech, maskalangan) | 88 945 bitim, 86 851 lot, 2023-05 … 2026-12 | **asosiy** bitimlar manbai: lot, g'olib, buyurtmachi, holat, rad etish zanjirlari |
| `data/raw/etender_deals.csv` | 73 494 bitim | zaxira manba: NeoTech fayli bo'lmasa ishlatiladi |
| `external/risk-data/protocol_lots/bids.parquet` | 1 041 bayonnoma, 2 701 taklif | **asosiy** bayonnoma manbai |
| `data/processed/prot_bids.csv`, `prot_lots.csv` | 402 bayonnoma (384 tasi NeoTech'da yo'q) | NeoTech'da bo'lmagan `trade_id` lar uchun qo'shiladi |
| `external/risk/data/demo/protocol_*.parquet` | 30 bayonnoma | ochiq demo; faqat yuqoridagilarda bo'lmasa olinadi (hozir hammasi bor) |
| `external/risk-data/lot_scores.parquet` | 88 945 | NeoTech v2 signallari: `commission_concentration` va `new_firm_winner` import qilinadi; `cover_pair`, `decorative_bidder`, `perennial_runner_up` solishtirish uchun |
| `external/risk-data/pu_scores.parquet` | 1 041 | PU tartibi, faqat "AI: birinchi tekshirish" belgisi uchun |
| `data/processed/mkt_deal_labels.csv` | 71 298 deal | soha va viloyat. Yangi 17 647 bitim uchun `analysis/04_markets.py` qoidalari (sector_of, region_of) qo'llanadi |

Bayonnomalar `trade_id` bo'yicha takrorlanmaydi. Ustuvorlik tartibi: NeoTech → o'zimiz → demo. Hozirgi jami:
1 425 bayonnomali lot.

### Ustunlar mosligi (NeoTech → bizning `bids` / `protocols`)

| NeoTech | Biz | Izoh |
|---|---|---|
| `bidder_name` | `firm` | YTT allaqachon `YTT-xxxxxx`; biz ham himoya uchun yana maskalaymiz |
| `price_no_vat` | `novat` | QQSsiz narx |
| `vat` | `vat` | |
| `price_total` | `total` | QQS bilan; `pct_of_start` = total / start |
| `price_no_vat · (1 + preference/100)` | `eval` | baholanayotgan narx (CV/RD uchun) |
| `tech_score`, `final_score` | `tech`, `final` | |
| `submitted_at` | `submitted` | daqiqagacha |
| `is_winner`, `is_reserve`, `qualified` | shu nomlar | |
| `disqualify_reason` | `disqualify_reason` | |
| `protocol_lots.winner_stir / reserve_stir` | g'olib/zahira taklifining `stir` i | firma kaliti uchun |
| `protocol_lots.protocol_datetime`, `start_amount`, `eval_method` | `proto_dt`, `start`, `valuation` | |
| `etender_deals.*` | bitimlar jadvali (o'zgarishsiz) | `lot_url` = `https://etender.uzex.uz/lot/{trade_id}` |

Bizning 402 bayonnomamizda YTT g'olibning haqiqiy ismi bor edi. Uni bitimdagi (NeoTech taxallusli) g'olib nomi bilan
almashtiramiz, aks holda firma tarixi bog'lanmaydi. Zahira YTT esa bizning `YTT-xxxxxx` taxallusimizni oladi.

## Vaqt qoidasi (look-ahead yo'q)

- Tarixga tayanadigan har bir signal faqat lotning `protocol_date` idan **qat'iy oldingi** bitim va bayonnomalardan
  foydalanadi. Bayonnoma signallari uchun ikkala tomonda ham bitimlar jadvalidagi birinchi `protocol_date`
  (soniyagacha aniq) olinadi. Sabab: PDF vaqti faqat daqiqagacha, shuning uchun bir daqiqada chiqqan lotlar bir-birini
  "oldingi" deb sanab yuborardi.
- Rotatsiya oy boshidagi holat bo'yicha hisoblanadi: buyurtmachining shu oy boshigacha bo'lgan lotlari olinadi.
- Chegaralar faqat **kalibrlash davridan** olinadi (`2026-06-01` gacha): yaqin topshirish X va kuzatuv chegarasi T.
- "Bugun" = ma'lumotdagi eng oxirgi `protocol_date` (`2026-12-02 11:22:25`).
- Tekshiruv: bajarilgan signallarning dalilida keltirilgan 526 ta oldingi lot havolasi tekshirildi, ulardan 0 tasi
  joriy lotdan keyin yoki shu lotning o'zi chiqdi.

## Signallar va og'irliklar

Xom ball `score_raw` = S: signallar kuchli bog'liq guruhlarga bo'linadi (soxta raqib, bir qo'l, uzatish, navbat,
bo'lish, reestr, kontekst); har guruhda eng katta og'irlik + qolganlarining 25% i olinadi va guruhlar qo'shiladi
(`app/pipeline/common.py`, `SIGNAL_GROUPS`). Ekranda ko'rsatiladigan ball: `score = round(100 · (1 − e^(−S/20)))`. Navbat `score_raw` bo'yicha tartiblanadi. Ball faqat tartiblash uchun
ishlatiladi, komissiyaga hech qanday ball ko'rsatilmaydi. Har bir signal VM 653-son qaror (01.12.2026), 2-nizom
ilovasidagi indikator(lar)ga bog'langan (`app/pipeline/vm653.py`). Qamrov 25 indikator bo'yicha: 2 tasi to'liq,
9 tasi qisman, 6 tasi integratsiya talab qiladi, 8 tasi qamrab olinmagan.
Og'irliklar ekspert tomonidan qo'yilgan va ochiq. Model o'qitilmagan, IsolationForest ishlatilmaydi.

| Kod | Oila | Og'irlik | Kim ko'radi | Ta'rif | Qamrov | Yongan lotlar |
|---|---|---|---|---|---|---|
| `registry_link` | boglanish | 30 | inspektor | G'olib va zahira g'olib reestrda bog'liq: umumiy ta'sischi, bir rahbar, biri rahbar boshqasida ta'sischi, uchinchi firma orqali zanjir, bir manzil, telefon yoki email (orginfo.uz ochiq sahifalari). Affillangan firmalarning bitta lotda qatnashishi qonun bilan taqiqlangan. Hozircha faqat tekshirilgan namunadagi lotlarda. | reestr (namuna) | 25 / 208 (12,0%) |
| `perennial_runner_up` | ishtirok | 25 | ikkalasi | Firma kamida 2 ta oldingi alohida xaridda (buyurtmachi x topshirish oynasi +-3 kun) qatnashib, lot darajasida kutilganidan ancha kam yutgan: beta-binomial test (xarid ichidagi bog'liqlik rho=0,3, p = 1/ishtirokchilar), lotdagi firmalar soni bo'yicha Holm tuzatishi bilan < 0,05, kamida 2 zahira; yoki aniq qoida: >= 10 oldingi lot, 0 g'alaba, >= 80% zahira va >= 2 alohida xarid. | bayonnoma | 2 / 1 425 (0,1%) |
| `always_loser_pair` | ishtirok | 20 | ikkalasi | Ikki firma kamida 2 ta oldingi alohida xaridda birga qatnashgan; biri lot darajasida kutilganidan ancha kam yutgan (beta-binomial, yutqazuvchi tanlangani uchun p x 2, < 0,05), sherigi lotlarning kamida yarmini yutgan; yoki >= 10 birga lot, 0 g'alaba va >= 2 xarid. | bayonnoma | 0 / 1 425 (0,0%) |
| `rotation` | ishtirok | 12 | inspektor | Buyurtmachi x soha bo'yicha oldingi alohida xarid kunlarida 2-4 firma navbatma-navbat yutgan (qamrov >=60%, tekislik >=0,85, permutatsiya p<=0,1), ular bayonnomada bir-biriga qarshi taklif bergan va shu lot g'olibi ular orasida. | barcha | 3 / 86 851 (0,0%) |
| `refusal_chain` | ishtirok | 10 | inspektor | G'olib rad etib, lot boshqa firmaga o'tgan va u shartnomani QABUL QILGAN (yoki kutilmoqda); juftlik oxirgi 12 oyda alohida xaridlarda takrorlangan / ikki tomonlama / halqada. Vaqt = rad etilgan bitim vaqti. Firmaning oldingi nomlari ko'rsatiladi. | barcha | 24 / 86 851 (0,0%) |
| `price_clustering` | narx | 10 | ikkalasi | >= 3 malakali taklifda chegirmalar (1 - taklif/start, QQS bilan) bir-biriga juda yaqin (CV <= 0,10) va eng arzon ajralib turadi (RD >= 1,0; CV va RD bir xil asosda — QQS bilan). Hamma takliflar teng yoki o'rtacha chegirma < 2% bo'lsa ishlatilmaydi; ball usulida g'olib eng arzon bo'lmasa ham ishlatilmaydi. | bayonnoma | 2 / 1 425 (0,1%) |
| `within_package_cover` | ishtirok | 10 | ikkalasi | Bitta xarid (topshirish oynasi +-3 kun) ichida shu paytgacha chiqqan >= 5 lotda zahira g'olib hamisha bir firma va u boshlang'ich narxning >= 99% ini taklif qilgan. Tarixsiz, faqat shu xarid ichidagi naqsh. | bayonnoma | 83 / 1 425 (5,8%) |
| `lot_splitting` | narx | 10 | inspektor | Bir buyurtmachi + bir g'olib + bir soha (ENKT o'rniga) 30 kun ichida >=2 lot; har biri 25 000 BHM chegarasidan 2% gacha past, yig'indisi chegaradan yuqori. | barcha | 19 / 86 851 (0,0%) |
| `nt_commission_concentration` | boglanish | 10 | inspektor | Shu tarkibdagi komissiyaning oldingi savdolarining yarmidan ko'pini o'sha firma yutgan (NeoTech v2, faqat oldingi ma'lumot; komissiya a'zolari ismlari ishlatilmaydi). | bayonnoma | 93 / 1 425 (6,5%) |
| `vat_anomaly` | narx | 8 | ikkalasi | Taklifda QQS / sof narx nisbati 0 dan katta va 0,01 dan kichik. Kiritish xatolari (QQS = 1, 3, 12, 12000) chiqariladi. Bir lotda >= 2 taklifda AYNAN bir xil g'ayrioddiy QQS summasi bo'lsa alohida aytiladi. | bayonnoma | 21 / 1 425 (1,5%) |
| `info_leak` | vaqt | 5 | inspektor | G'olib eng arzon, oxirgi bo'lib topshirgan va 2-taklifdan 0 dan katta, lekin < 0,5% past; kamida bitta taklif boshlang'ich narxning 99% idan past (narx shipi artefakti chiqariladi); shu buyurtmachida >= 2 alohida xaridda takrorlangan. Zaif belgi. | bayonnoma | 0 / 1 425 (0,0%) |
| `near_simultaneous` | vaqt | 4 | ikkalasi | Ikki malakali, narxi bor taklif <= X daqiqa farq bilan topshirilgan (X kalibrlash davridagi tasodifiy lotlarning 5-persentili). Zaif belgi. | bayonnoma | 38 / 1 425 (2,7%) |
| `captured_customer` | boglanish | 3 | inspektor | KONTEKST: buyurtmachining oldingi >= 10 alohida xarid kunining >= 50% ida shu g'olib yutgan; lot summasi >= 50 mln so'm; icppa bo'yicha g'olibning ENKT sinfi x viloyat bozorida oldingi 12 oyda >= 3 xil sotuvchi. Viloyat noma'lum, tartibga solinadigan yoki takroriy xizmat (laboratoriya, ovqatlanish, baholash) bo'lsa yonmaydi. | barcha | 35 / 86 851 (0,0%) |
| `tech_decided` | ishtirok | 3 | inspektor | KONTEKST: ball usulidagi lotda g'olib eng arzon emas (QQS bilan taqqoslanadi) va ekspert mezonlardagi ball ulushi >=0,30 yuqori; shu buyurtmachida >=2 alohida xaridda takrorlangan. | bayonnoma | 2 / 1 425 (0,1%) |
| `nt_new_firm_winner` | boglanish | 3 | inspektor | G'olib firma tenderdan 6 oydan kam vaqt oldin ro'yxatdan o'tgan (NeoTech v2, orginfo.uz reyestri). | barcha | 39 / 86 851 (0,0%) |
| `low_comp_no_drop` | narx | 2 | inspektor | KONTEKST: <=2 ishtirokchi va narx pasayishi <1%. | barcha | 19 531 / 86 851 (22,5%) |
| `decorative_bid` | narx | 0 | ikkalasi | KONTEKST: firma SHU lotda boshlang'ich narxning >=99% ini taklif qilgan, g'olib emas, va oxirgi 12 oyda >=2 alohida xaridda ham g'olib >=5% tushirganda >=99% bilan qatnashgan. Placeboda shovqindan ajralmagani uchun ballga kirmaydi (og'irlik 0). | bayonnoma | 3 / 1 425 (0,2%) |
| `name_similarity` | boglanish | 0 | inspektor | KONTEKST (ballga kirmaydi): buyurtmachi va g'olib nomida >=2 ta bir xil noyob so'z (viloyat va soha so'zlari hisobga olinmaydi). | barcha | 4 / 86 851 (0,0%) |
| IP, telefon, ta'sischi | boglanish | — | inspektor | Konnektor. Ma'lumot yopiq, "Ulanish kerak" kartasi ko'rsatiladi (VM-653 №21–23) | — | — |

Og'irliklar **ekspert tomonidan** qo'yilgan va hech qanday ma'lumotda moslanmagan: na o'qitish, na lift bo'yicha
kalibrlash qilingan. Eng yuqori og'irlikni soxta taklif naqshlari oladi: "Doim 2-o'rinda", doim yutqazadigan juftlik
va rad etish zanjiri. Keng tarqalgan yoki kuchsiz signallarning og'irligi past: narx tushmagan savdo (22,5% lotda
yonadi) va vaqt signali (06-tadqiqot oxiridagi tuzatishga qarang).

## Tarix va testlar (red-team va qo'lda audit tuzatishlari)

- **Xarid hodisasi** = (buyurtmachi, takliflar topshirilgan oyna +-3 kun). Bir kecha topshirilgan paketning
  bayonnomalari 3–5 kun ichida chiqsa ham, u bitta xarid hisoblanadi. Tarixga faqat boshqa xaridlarning bayonnomasi
  qat'iy oldingi kunda chiqqan lotlari kiradi.
- **Doim 2-o'rinda / doim yutqazadigan juftlik.** Test lot darajasida, beta-binomial bilan qilinadi: bir xarid
  ichidagi lotlar o'zaro bog'liq deb olinadi (rho = 0,3), p = 1/ishtirokchilar soni, chegara 0,05. Bundan tashqari
  aniq qoida bor: kamida 10 oldingi lot, 0 g'alaba, kamida 80% zahira g'olib.
  - Qo'lda auditdagi eng aniq holat — DOLINA VOSTOKA (104 lot, 0 g'alaba, 91 marta zahira) — endi ikkala signalda
    ham yonadi.
- **Firma tarixi** (bezak taklif, rad etish) faqat oxirgi 12 oy bo'yicha olinadi. "Bezak" firma SHU lotda
  boshlang'ich narxning kamida 99% ini taklif qilgan va g'olib bo'lmagan bo'lishi shart. Navbatda bitta
  (signal, firma) juftligi bitta o'rin egallaydi (`case_id`).
- **Rad etish.**
  - Vaqt sifatida rad etilgan bitim vaqti olinadi.
  - Lotni olgan firma shartnomani qabul qilgan (yoki kutilayotgan) bo'lishi shart: u ham rad etgan bo'lsa, bu
    uzatish hisoblanmaydi.
  - Zahira g'olib barcha sheriklar bilan solishtiriladi.
  - Firmaning oldingi nomlari ko'rsatiladi.
- **Narx skrinlari.** Narx shifti bor: median taklif boshlang'ich narxning 99% iga teng. Shuning uchun CV chegirma
  (1 - taklif/start) bo'yicha hisoblanadi. Skrin quyidagi lotlarda ishlatilmaydi: hamma takliflar teng; o'rtacha
  chegirma 2% dan kam; ball usulida g'olib eng arzon emas.
- **Egallangan buyurtmachi** (kontekst). Bozor icppa ma'lumotidan aniqlanadi: g'olibning asosiy ENKT sinfi x lot
  viloyati, oldingi 12 oyda kamida 3 xil sotuvchi bo'lishi kerak. Viloyat noma'lum yoki icppa'da ma'lumot yo'q bo'lsa,
  signal yonmaydi (icppa 2025-11 dan boshlanadi). Tartibga solinadigan va takroriy xizmatlar (laboratoriya,
  ovqatlanish) chiqariladi.
- **Rotatsiya** buyurtmachi x soha bo'yicha hisoblanadi. Navbatlashgan firmalar bayonnomada bir-biriga qarshi taklif
  bergan bo'lishi shart.
- **Kontekst signallari** (ballga deyarli kirmaydi): bezak taklif (0, placeboda shovqin), nom o'xshashligi (0),
  egallangan buyurtmachi (3), texnik ball hal qildi (3), yangi firma g'olib (3), narx tushmagan savdo (2).
- **Louvain jamoalari** (kamida 3 firma va 3 uzatish, `C..` guruhlar) ta'riflovchi guruh sifatida ko'rsatiladi.

## Navbat, kuzatuv, oyna

- **Faol oyna W = 16 kun.** "Bayonnoma shakllantirilgan" holatidagi 1 705 lotning median yoshi ~300 kun, ya'ni
  ularning ko'pi eskirgan holat. Shuning uchun W ma'lumotdan aniqlanadi: oxirgi 90 kunda kunlik bitimlar ichida bu
  holatning ulushi fon darajasiga (<=10%, 3 kunlik o'rtacha) tushadigan yosh olinadi. Oynadagi lotlar: **437 ta**.
  `hours_to_contract` = W·24 − lot yoshi, soat bilan (bu taxmin).
- **Navbat:** oynadagi lotlar ball, signallar soni va summa bo'yicha tartiblanadi. Bir buyurtmachi, bir g'olib, bir
  xil ishtirokchilar to'plami va bir kunda chiqqan lotlar bitta **holat** (batch) bo'ladi. Holat balli = to'plamdagi
  eng yuqori ball, summasi = to'plam yig'indisi. Navbatda top-N **holat** turadi (N = 20, `?limit=` bilan
  o'zgartiriladi), ball > 0 bo'lishi shart. Hozir 10 holat 140 lotni qamraydi. Komissiya xabar bergan lotlar `from_commission=true`
  belgisi bilan ro'yxat boshiga qo'shiladi.
- **Kuzatuv:** ball >= T. **T = 18** (0–100 shkalada, `meta.watch_threshold`): bu kalibrlash davrida (2026-06-01
  gacha) eng yuqori balli ~5% lotni ajratadigan eng kichik ball (o'sha davrda 0,1%). Butun to'plamda ulushi 0,3% (`red_share_population`).
  Amalda bu degani: faqat "narx tushmagan savdo" signali yongan lot kuzatuvga tushmaydi.
- `watch_amount_som` = faol oynadagi ball >= T bo'lgan barcha lotlar summasi (navbatdagilar ham kiradi).
- `RegionStat.risky_count` = shu viloyatdagi kuzatuvdagi lotlar soni, butun davr bo'yicha.

## Yoylar va guruhlar

Guruhlar butun davr bo'yicha tuziladi. Ular faqat ta'riflash uchun, lot balliga ta'sir qilmaydi.

- `R..`: rad etish tarmog'ining yadrosi (46 guruh); `C..`: Louvain jamoalari (51 ta). Yadroga kiradigan juftliklar: >=2 marta takrorlangan, ikki
  tomonlama yoki 3–4 halqa ichida.
- `P..`: bayonnomalardagi doim yutqazadigan juftliklar (96 guruh).
- **Yoy:** guruh lotlarining buyurtmachilari >=2 viloyatda bo'lsa, eng ko'p lotli viloyatdan qolganlariga yoy
  chiziladi. Lotlar soni va summa bo'yicha eng kuchli 4–12 tasi qoladi (hozir 12 ta).

## Maxfiylik

- Yakka tadbirkor nomlari (`YTT`, `ЯТТ`, `YATT`, `ИП …` bilan boshlanadi, lekin `ИП ООО` emas; `XK …` bilan
  boshlanadi) `YTT-xxxxxx` taxallusiga almashtiriladi. Taxallus tuzli SHA-256 dan olinadi, tuz `RISK_MASK_SALT` dan
  o'qiladi. Bir firma har doim bir xil taxallus oladi.
- Standart holat `masked=1`. `masked=0` faqat inspektor uchun ishlaydi, komissiya uchun har doim maskalanadi.
- Firma identifikatori (`F-xxxxxxxx`) xeshdan olinadi, STIR va ism API orqali kalit sifatida chiqmaydi.
- Komissiya a'zolarining ismlari o'qilmaydi va hech qayerga yozilmaydi.
- `role=commission` bo'lganda quyidagilar qaytarilmaydi: `score`, `weight`, `boglanish` signallari (jumladan
  `registry_link` faktlari va `registry` bloki — reestr solishtiruvi faqat inspektorga), faqat inspektor
  ko'radigan signallar (rad etish zanjiri, rotatsiya, narx tushmagan savdo), guruhlar (403), inspektor qarorlari va
  "qo'mita tekshirmoqda" degan matn. Tekshirildi: komissiyaning 36 ta javobida 0 ta buzilish.

## Endpointlar

| Metod | Yo'l | Izoh |
|---|---|---|
| GET | `/api/health` | `{status, data_as_of, lots, protocols}` |
| GET | `/api/overview?role=` | `Overview`. Komissiya uchun `regions` va `arcs` bo'sh, `red_share_population` = 0, `watch_amount_som` = 0 |
| GET | `/api/queue?role=&region=&sector=&family=&from_commission=&limit=&customer=` | inspektor: top-N + komissiyadan kelganlar; komissiya: oynadagi bayonnomali lotlar (437 ta), ball yo'q |
| GET | `/api/lots/{lot_id}?role=&masked=` | LotDetail (v2 loyiha): takliflar, vaqt chizig'i, juftlik tarixi, oilalar bo'yicha signal kartalari, jurnal |
| GET | `/api/groups` va `/api/groups/{group_id}` | GroupDetail (v2 loyiha), faqat inspektor uchun |
| POST | `/api/lots/{lot_id}/decision` | `{decision, reason}`: sabab kamida 10 belgi bo'lmasa 422, komissiya yuborsa 403 |
| POST | `/api/lots/{lot_id}/commission-report` | `{action, comment?}`: `report` tanlangan lot inspektor navbatiga tushadi |
| GET | `/api/methodology?role=` | "Qanday hisoblanadi?" oynasi uchun: signallar, chegaralar, metrikalar, cheklovlar, `vm653.coverage` (25 indikator), `score_bands` (inspektor) |
| POST | `/api/admin/reload` | parquet fayllarni qayta yuklaydi |
| GET | `/api/search?q=` | lot, firma, buyurtmachi va STIR bo'yicha qidiruv (kirill va lotin yozuvi farqsiz) |
| GET | `/api/eda` | EDA bloklari (`app/data/eda.json`), faqat inspektor uchun |
| GET | `/api/lots/{lot_id}/report.pdf?decision=&reason=` | PDF ma'lumotnoma (reportlab, DejaVuSans `app/api/assets` ichida). Faqat inspektor uchun |

## Metrikalar (`app/data/metrics.json`) — hammasi SINTETIK yoki PLACEBO

- **Tezlik:** 10 000 lot 89,0 soniyada skoring qilinadi (ToR talabi: 300 soniya). To'liq
  86 851 lot 179,7 soniyada. O'lchov yuklangan mashinada qilingan.
- **(a) Raqib sintetik test.** Kartellar yashiringan: 3-ishtirokchi halol ko'rinadi, kartel takliflari orasida 3–7%
  farq bor, soxta ishtirokchi 6 xariddan 1 tasini yutadi, takliflar orasida 5–15 daqiqa, tarix 6–12 alohida kun.
  - Umumiy natija: precision@20 = 0,05, lift@20 = 0,80.
    Kartellarning 0% ida kamida bitta signal yongan.
  - Signallar bo'yicha recall: `decorative_bid` 0,00 (nazoratda FP 0,03); `price_clustering` 0,00 (nazoratda FP 0,01); `near_simultaneous` 0,00 (nazoratda FP 0,01); `info_leak` 0,00 (nazoratda FP 0,01).
  - Xulosa: soxta ishtirokchi 6 xariddan 1 tasini yutsa va ishtirokchilar 3 ta bo'lsa (tasodifiy kutilma 1/3),
    6–12 xariddan iborat qisqa tarixda uni statistik ajratib bo'lmaydi. Bu usulning halol chegarasi: bunday
    kartellar uchun IP, ERI va ta'sischi ma'lumotlari kerak.
- **(b) Placebo** (firmalar lotlar orasida tasodifiy almashtirilgan):

  | Signal | Haqiqiy ma'lumotda | Placeboda |
  |---|---|---|
  | `decorative_bid` | 3 lot | 11,5 lot (ulush 0,8%) |
  | `perennial_runner_up` | 2 lot | 1,5 lot |
  | `always_loser_pair` | 0 lot | 0,0 lot |

  **Xulosa:** doim 2-o'rinda va doim yutqazadigan juftlik haqiqiy ma'lumotda placebodan ancha ko'p yonadi. Bezak
  taklif esa shovqindan ajralmaydi, shuning uchun u ballga kirmaydi.
- **(c) Og'irlik sezgirligi.** Og'irliklar +-50% tasodifiy o'zgartirildi (50 marta). Top-20 holatning
  asosiy top-20 bilan Jaccard ustma-ustligi o'rtacha 1,00, eng kami 1,00.
  10 ta holat sinovlarning 80% idan ko'pida top-20 da qoldi.
- **Jurnalist tekshirgan lotlar (zaif yorliq).** Ijobiy = @revizor_uzb lotlari (115 ta),
  salbiy = qolgan barcha lotlar. Ballimizning AUC i 0,614 (reestrsiz
  0,538); oddiy "<= 2 ishtirokchi"
  belgisining AUC i 0,621. Halol xulosa: xulq-atvor belgilari
  jurnalist holatlarini oddiy belgidan yaxshiroq ajratmaydi.
- **Reestr (moslangan holat-nazorat, 112 holat va
  96 nazorat).** G'olib va zahira o'rtasidagi bog'lanish
  holatlarning 21% ida topildi,
  nazoratda esa 1% da.
  AUC: reestr bilan 0,623, reestrsiz
  0,536. Manba:
  orginfo.uz ochiq sahifalari (2026-12-02); registr.stat.uz ishlatilmagan.
- **Oddiy sintetik test** (naqshlar signallar izlaydigan shaklda kiritilgan, optimistik): precision@20 =
  0,45, lift@20 = 4,95. Avvalgi 0,65 dan tushdi, chunki tarix qoidalari qattiqlashdi.

## Cheklovlar

- Bayonnoma 1 425 lotda bor (NeoTech 1041, o'zimiz 384). NeoTech bayonnomalari tasodifiy namuna emas: ular shartnomadan oldingi oynaga va ayrim buyurtmachilarga (ayniqsa Namangan) to'plangan. Shuning uchun navbatda bayonnomali lotlar, xususan Namangan seriyalari ko'p.
- NeoTech'dan import qilingan signallar (`nt_*`) ularning v2 modelida faqat oldingi ma'lumotdan hisoblangan. Biz ularni qayta hisoblamaganmiz, faqat matni, tekshirish qadami va VM-653 havolasi bilan ko'rsatamiz. Ballda ularga o'zimizning ekspert og'irligimiz qo'yilgan.
- PU ("AI: birinchi tekshirish") faqat 1 041 ta NeoTech bayonnomali lot uchun bor. U faqat tartibni bildiradi, ballga kirmaydi.
- O'zbekiston uchun tasdiqlangan yorliqlar yo'q, shuning uchun haqiqiy precision va recall noma'lum. Uchuvchi
  loyihada ular inspektor qarorlari jurnalidan o'lchanadi.
- Firmalar STIR bo'yicha bog'lanadi. STIR bo'lmasa, normallashgan nom ishlatiladi, shuning uchun yozuvi farq qiladigan
  nomlar alohida firma bo'lib qolishi mumkin.
- Bir buyurtmachining bir kunda, bir xil ishtirokchilar bilan chiqqan katta seriyalari (20–51 lot) bitta holatga
  birlashtiriladi. Hozir navbatdagi 20 holat 42 lotni qamraydi.
- Valyuta kurslari taxminiy, faqat summalarni solishtirish uchun olingan.
- Jurnal vaqti (`at`) kompyuter soatidan olinadi, "bugun" esa `data_as_of` dan.
