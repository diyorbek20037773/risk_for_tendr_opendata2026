# SPEC — Risk (muqobil versiya, NeoTech jamoasi ichida)

**Bir gap:** Raqobat qo'mitasi inspektori va xarid komissiyasi uchun ilova. U har bir tugagan tenderdagi takliflarni tahlil qilib, til biriktirish belgilarini **dalillari bilan** ko'rsatadi. Natijada inspektor 5 daqiqada "tekshiruvga o'tkazish" yoki "yopish" qarorini qabul qiladi, komissiya esa shartnomadan oldin shubhali holatni Qo'mitaga xabar qiladi.

**Foydalanuvchilar.** Tepada rol almashtiriladi:
1. **Qo'mita inspektori.** Asosiy foydalanuvchi, hamma signallarni ko'radi.
2. **Xarid komissiyasi a'zosi.** Faqat o'z lotidagi ishtirokchilar haqidagi faktlarni ko'radi.

**Muddat:** xakaton 2–4 dekabr 2026, Toshkent. **Topshiriladi:** jonli demo, ochiq repo, joriy etish rejasi.

---

## 1. Mantiq: jarayon va rollar qayerda ishlaydi

```
E'lon → Takliflar → Muddat tugaydi → Komissiya baholaydi → BAYONNOMA → G'olib qabul qiladi/rad etadi → Shartnoma → Ijro
                                                  ▲                 │
                                  KOMISSIYA (ovozdan oldin)         ▼
                                                    INSPEKTOR: bayonnoma chiqqanidan shartnomagacha bo'lgan oyna + tarix
```

| | Qo'mita inspektori | Xarid komissiyasi a'zosi |
|---|---|---|
| Qachon ishlaydi | Bayonnoma chiqqanidan shartnomagacha ("Баённома шакллантирилган") va tarixiy tahlilda | Ovoz berishdan oldin, faqat o'z buyurtmachisining lotida |
| Nimani ko'radi | Hamma signallar: narx, ishtirok, vaqt, bog'liqlik (jumladan buyurtmachi–firma), ball, guruhlar | **Faqat shu lotdagi ishtirokchilar haqidagi ochiq faktlar:** takliflar boshlang'ich narxga nisbatan, topshirish vaqti, shu firmalarning boshqa tenderlardagi birga qatnashish tarixi |
| Nimani ko'rmaydi | — | Ball, "qizil" belgisi, buyurtmachi–firma signallari, "Qo'mita tekshiryapti" degan xabar, g'olib tavsiyasi |
| Qanday harakat qiladi | **Tekshiruvga o'tkazish** yoki **Asossiz deb yopish** (sabab yozish majburiy). Ma'lumotnoma (PDF) yaratish | **Qo'mitaga xabar berish** yoki **Belgi yo'q, davom etish** (ikkalasi ham jurnalga yoziladi) |
| Bir-biriga qanday ulanadi | Komissiya xabar bergan lot inspektor navbatida **"Komissiyadan"** belgisi bilan paydo bo'ladi | — |

**Nega komissiya hamma narsani ko'rmaydi:**
- Komissiyaning o'zi buyurtmachi tomonida turadi va manfaatdor bo'lishi mumkin. Buyurtmachi–firma signallarini ko'rsa, ularni yashirishga harakat qilishi mumkin.
- Ball yoki "qizil" belgisi aybsizlik prezumpsiyasiga zid "hukm"dek ko'rinadi.
- G'olib tavsiyasi qonunga zid: g'olibni komissiya belgilangan mezonlar bo'yicha aniqlaydi.
- Shuning uchun komissiyaga **faqat faktlar** ko'rsatiladi. Bu faktlar bayonnomada baribir ochiq turadi, biz ularni tushunarli qilib beramiz.

**Nega qizil/yashil emas, navbat:**
- Inspektorlar soni cheklangan, signal esa ko'p bo'ladi. Koreyaning BRIAS tizimi oyiga 80 dan ortiq signal chiqargan, tergovchilar ulgurmagan.
- Shuning uchun navbatga kuniga ko'pi bilan N ta **holat** (N = 20; bir kunlik paket bitta holat) kiradi, ball > 0 shart. Hozir navbatda 10 holat (140 lot). Qolgan lotlar "kuzatuvda" turadi.
- Ichki 0–100 ball faqat tartiblash uchun ishlatiladi. Uning ulushi butun to'plam bo'yicha ko'rsatiladi.

---

## 2. Signallar: 4 ta oila, har biri ha/yo'q va o'z dalili bilan

Qoidalar:
- Faqat **oldingi** ma'lumotdan foydalaniladi.
- Tanlash sharti bilan bir xil bo'lgan aylana o'lchovlar ishlatilmaydi.

| Oila | Signal | Ta'rif | Kim ko'radi | Dalil (ekranda) |
|---|---|---|---|---|
| 💰 Narx | Bezak taklif (firma darajasida) | Firma **oldingi** lotlarda g'olib narxni ≥5% tushirgan bo'lsa ham, boshlang'ich narxning ≥99% ida taklif bergan va bu kamida 2 marta takrorlangan | Ikkalasi | Narx o'qi: boshlang'ich narx chizig'i va unga yopishgan takliflar |
| 💰 Narx | Narx tushmagan savdo | ≤2 ishtirokchi va pasayish <1% | Inspektor | Raqobatli lotlardagi o'rtacha pasayish bilan solishtirish |
| 💰 Narx | Narxlar to'planishi | ≥3 taklifda CV past, RD baland (Imhof skrinlari) | Ikkalasi | Takliflar taqsimoti |
| 🔁 Ishtirok | Doim yutqazadigan juftlik | Bu juftlik **oldin** ≥2 marta birga qatnashgan va har safar bir xil firma yutqazgan | Ikkalasi | "Oldingi 6 tadan 6" tarixi |
| 🔁 Ishtirok | **Doim 2-o'rinda** (Risk usuli) | Firma kamida 2 ta **oldingi** alohida xaridda qatnashib, kutilganidan ancha kam yutgan: beta-binomial test (Holm tuzatishi, p < 0,05), kamida 2 zahira; yoki aniq qoida: ≥10 oldingi lot, 0 g'alaba, ≥80% zahira. Risk v2 modelida eng kuchli signal (lift 6,1) | Ikkalasi | Firmaning "zahira 5 / yutgan 0" tarixi |
| 💰 Narx | QQS anomaliyasi (Risk usuli) | QQS sof narxning 1% idan kam. YHXX holatidagi "267 ming" xatosi shunday edi | Ikkalasi | Narxlar jadvalida ajratib ko'rsatiladi |
| 🔁 Ishtirok | Rad etish → zahira g'olib zanjiri | G'olib rad etadi, lot zahira g'olibga o'tadi va shu juftlik takrorlanadi yoki halqa hosil qiladi | Inspektor | Zanjir yoki halqa grafi |
| 🔁 Ishtirok | Navbat bilan yutish | Buyurtmachida 2–4 firma navbatma-navbat yutadi (aralashtirish testi, p ≤ 0,1) | Inspektor | ABAB ketma-ketligi |
| ⏱ Vaqt | Yaqin topshirish | Takliflar ≤ X daqiqa farq bilan topshirilgan (X ma'lumotdan aniqlanadi) | Ikkalasi | Vaqt chizig'i |
| 🔗 Bog'liqlik | Egallangan buyurtmachi | Buyurtmachining **oldingi** bitimlarining ≥50% ini bitta firma yutgan | Faqat inspektor | Ulushlar |
| 🔗 Bog'liqlik | Nom o'xshashligi | Buyurtmachi va g'olib nomida noyob so'zlar bir xil | Faqat inspektor | Nomlar yonma-yon |
| 🔗 Bog'liqlik | IP, telefon, ta'sischi | Ma'lumot yopiq. **"Ulanish kerak"** konnektori sifatida ko'rsatiladi | Inspektor | Bo'sh karta va izoh: "Qo'mita ulasa ishlaydi" |
| 🤖 Model | Anomaliya | **Amalga oshirilmagan.** IsolationForest rejada edi, kodda yo'q; ball faqat ochiq qoidalardan | — | — |

**Ball:** xom ball S = har signal guruhida eng katta og'irlik + qolganlarining 25% i, guruhlar qo'shiladi; ko'rsatiladigan ball = round(100·(1 − e^(−S/20))). Anomaliya modeli yo'q. Har bir lot uchun eng muhim 3 ta sabab o'zbek tilida chiqadi.

**Metrikalar (halol):**
- Chet el yorliqli datasetlarida tekshirilgan skrinlar (Risk benchmark'i: boshqa mamlakatga o'tkazilganda CV qoidasi ML'dan yaxshi chiqqan).
- Sintetik kartellar qo'shilgan test: precision@k va lift.
- O'zbekiston uchun yorliqlar hali yo'q. Uchuvchi loyiha rejasi: precision ≥ 0,90 bo'ladigan chegara qo'yiladi va recall o'lchanadi.
- 10 000 lot qancha vaqtda tahlil qilinishi o'lchab, ko'rsatiladi.

---

## 3. Ekranlar (4 ta asosiy + rol almashtirgich)

| Ekran | Inspektor | Komissiya |
|---|---|---|
| Bosh sahifa | Bugun: yangi bayonnomalar, navbatda N ta, **viloyatlar xaritasi**, signallar trendi | O'z lotlari ro'yxati (ovozni kutayotganlar) |
| Navbat / Lotlarim | Top holatlar (hozir 10 holat, 140 lot), ball, asosiy sabab va shartnomagacha qolgan vaqt | Lot va ishtirokchilar soni. Ball ko'rsatilmaydi |
| **Lot: dalillar taxtasi (WOW)** | Narx o'qi, vaqt chizig'i, juftlik tarixi, signal kartalari, qaror paneli, PDF | Xuddi shu taxta, faqat ruxsat etilgan faktlar, 2 ta harakat |
| **Guruh (WOW)** | Shubhali firmalar guruhi animatsiyali halqa ko'rinishida, lotlar va summalar bilan | — |
| "Qanday hisoblanadi?" (oyna) | Signallar, metrikalar va cheklovlar | Komissiya nimani ko'radi va nega |

---

## 4. Talablar jadvali

| # | Talab | Manba | Qanday bajaramiz | Qabul mezoni | Demoda | Holat |
|---|---|---|---|---|---|---|
| R1 | Ma'lumotlar auditi (EDA) | Xakaton, 01 | research/ fayllari, ilovada "Qanday hisoblanadi?" oynasi | Asosiy raqamlar manbasi bilan | Oyna | ⬜ |
| R2 | Model arxitekturasi va baholash metrikasi | Xakaton, 01 | Signallar (anomaliya modeli amalga oshirilmagan); precision@k, lift, PR-AUC | Hujjat va ekranda | Oyna | ⬜ |
| R3 | Ishlaydigan API / pipeline | Xakaton, 01 | FastAPI: `/api/queue`, `/api/lot/{id}`, `/api/group/{id}`, `/api/decision` | curl 200 | — | ⬜ |
| R4 | O'qitilgan model va benchmark | Xakaton, 02 | Skrinlar (IsolationForest amalga oshirilmagan); Risk benchmark natijalari + sintetik test | Jadval | Oyna | ⬜ |
| R5 | Real vaqtdagi dashboard | Xakaton, 02 | React ilova | 4 ta ekran ishlaydi | Butun demo | ⬜ |
| R6 | Xavfsizlik, maxfiylik, XAI | Xakaton, 02 | Nomlarni yashirish (standart), komissiya ismlari yo'q, har signalning dalili, rollar bo'yicha ko'rinish | Masking yoqilgan; komissiya rolida ball yo'q | Rol almashtirish | ⬜ |
| R7 | Jonli demo | Xakaton, 03 | Oflayn snapshot, internet shart emas | Toza kompyuterda 3 buyruq bilan ishga tushadi | — | ⬜ |
| R8 | Joriy etish rejasi | Xakaton, 03 | `docs/rollout.md`: Fair Tech portaliga API, bosqichlar, kerakli yopiq ma'lumotlar (IP, ta'sischilar) | Fayl bor | Yakuniy slayd | ⬜ |
| R9 | Ochiq repo va hujjatlar | Xakaton, 03 | README + docs | Havolalar ishlaydi | — | ⬜ |
| R10 | Takliflar orasidagi narx og'ishi | WB ToR, f1 | Narx signallari + narx o'qi | Lot ekranida ko'rinadi | Lot | ⬜ |
| R11 | Bir xil kontakt, IP, email | WB ToR, f2 | Konnektor sifatida (ma'lumot yopiq), halol izoh bilan | Karta bor | Lot | ⬜ |
| R12 | Bir nechta tenderdagi muvofiqlashtirilgan ishtirok | WB ToR, f3 | Doim yutqazadigan juftlik, rad etish zanjiri, rotatsiya, guruh | Guruh ekrani | Guruh | ⬜ |
| R13 | Vaqt anomaliyalari | WB ToR, f4 | Yaqin topshirish signali + vaqt chizig'i | Lot ekranida | Lot | ⬜ |
| R14 | Avtomatik ogohlantirish va hisobotlar | WB ToR, f5 | Navbat, "Komissiyadan" belgisi, PDF ma'lumotnoma | PDF yuklanadi | Lot | ⬜ |
| R15 | Texnik bo'lmagan xodim tushunadigan izoh | WB ToR | O'zbekcha sabablar, jargonsiz | Har signalda 1 gaplik izoh | Lot | ⬜ |
| R16 | 10 000 taklif 5 daqiqada | WB ToR | Tezlikni o'lchab, oynada ko'rsatish | Raqam bor | Oyna | ⬜ |
| R17 | O'zbek va rus tili | WB ToR | UZ asosiy, RU kalitlari (vaqt yetsa) | Til almashtirgich | — | ⬜ |
| R18 | Hududlar, soha, summa bo'yicha filtr | WB ToR | Navbatda filtrlar | Filtr ishlaydi | Navbat | ⬜ |
| R19 | Yakuniy qarorni inson qabul qiladi | WB ToR | Qaror tugmalari, sabab majburiy, jurnal | Jurnal yozuvi | Lot | ⬜ |
| R20 | Ayblamaslik | Etika | "Signal, ayblov emas" yozuvi har bir ekranda | Matn bor | Hamma ekranda | ⬜ |

---

## 5. Demo ssenariysi (90 soniya)

1. **Inspektor → Bosh sahifa.** "Bugun 140 ta yangi bayonnoma chiqdi, navbatda 10 ta holat (140 lot) bor." Xaritada Jizzax va Surxondaryo qizarib turibdi.
2. **Navbat → 1-lot → Dalillar taxtasi.** Narx o'qida ikkinchi firma boshlang'ich narxga yopishib turibdi. Juftlik "oldingi 6 tadan 6" marta yutqazgan. Takliflar 2 daqiqa farq bilan topshirilgan.
3. **WOW: Guruh.** 6 ta firma lotlarni halqa bo'ylab bir-biriga uzatadi (animatsiya), jami summa ko'rsatiladi.
4. **Rolni almashtirish → Komissiya.** Xuddi shu turdagi lotda komissiya ball ko'rmaydi, faqat faktlarni ko'radi. U "Qo'mitaga xabar berish" tugmasini bosadi.
5. **Rolni qaytarish → Inspektor.** Navbatda "Komissiyadan" belgili lot paydo bo'ladi. Inspektor "Tekshiruvga o'tkazish" tugmasini bosadi, sababni yozadi va PDF ma'lumotnomani yuklab oladi.
6. Yakuniy gap: "Tizim ayblamaydi va g'olibni belgilamaydi. Qarorni inson qabul qiladi."

## 6. MVP'dan tashqarida

- Login va haqiqiy autentifikatsiya: rol almashtirgich faqat demo uchun.
- Sig'im sozlamalari va inspektor tayinlash.
- Alohida "Loyiha haqida" sahifasi.
- Yangi ma'lumot yuklash: saytga qo'shimcha so'rov yuborilmaydi.
- Push-xabarlar: o'rniga navbatdagi belgi ishlatiladi.

## 7. Xavflar

| Xavf | Zaxira rejasi |
|---|---|
| Bayonnomali lotlar kam (402, Risk'da ~665) | Demo shu lotlar atrofida quriladi, qolganlari faqat bitimlar ma'lumotida ishlaydi |
| Risk ma'lumotini olib bo'lmaydi | O'z 73 ming bitimimiz va 402 bayonnomamiz yetadi |
| Hakam "aniqlik qancha?" deb so'raydi | Halol javob: 3 qatorli metrika slaydi va uchuvchi loyiha rejasi |
| Jonli demo yiqiladi | Oflayn snapshot va zaxira video |
