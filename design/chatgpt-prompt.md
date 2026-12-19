# ChatGPT uchun dizayn prompti

Foydalanish tartibi:
1. Avval **1-qism (loyiha konteksti)**ni yuboring.
2. Keyin 2-qismdagi ekran promptlarini **bittadan** yuboring.
3. Har bir ekran uchun 2–3 variant so'rang va eng yaxshisini tanlang.

Promptlar ingliz tilida, chunki rasm generatsiyasi shu tilda yaxshiroq ishlaydi. Ekrandagi yozuvlar esa o'zbekcha bo'lishi kerak, shuning uchun ular promptda qo'shtirnoq ichida aniq berilgan.

---

## 1-qism — Loyiha konteksti (birinchi yuboriladi)

```
You are a senior product designer. I need high-fidelity UI mockups (desktop, 1440×900) for a government analytics web app. Be creative and make it feel premium and "wow", but it must stay readable and credible for government staff.

PRODUCT
Name: "Risk" — AI screening of public procurement tenders in Uzbekistan for signs of bid rigging (collusion between bidders). Built for Uzbekistan's Competition Promotion and Consumer Protection Committee, at a national AI hackathon.
It analyses every completed tender: all bidders' prices, technical scores, submission times, and the history of which companies bid together. It never accuses anyone and never picks a winner — it shows SIGNALS WITH EVIDENCE, and a human makes the decision.

TWO ROLES (role switcher at the top right: "Qo'mita inspektori" | "Komissiya a'zosi")
1. Committee inspector — sees everything: risk score, all signals, company groups, map. Each day a queue of the 20 riskiest tenders. Decides: "Tekshiruvga o'tkazish" (send to investigation) or "Asossiz deb yopish" (close as unfounded), with a mandatory reason. Can download a PDF brief.
2. Procurement commission member (the buyer's committee, before they vote) — sees ONLY facts about the bidders of their own tender (prices vs start price, submission times, how often these firms bid together before). NO risk score, NO red labels. Actions: "Qo'mitaga xabar berish" (report to Committee) or "Belgi yo'q, davom etish".

SIGNAL FAMILIES (use these 4 consistently, each with its own icon + accent color)
- 💰 Narx (price) — e.g. a "decorative" bid sitting at 99–100% of the start price
- 🔁 Ishtirok (participation) — e.g. a firm that is always runner-up and never wins; firms passing contracts to each other in a ring
- ⏱ Vaqt (timing) — bids submitted minutes apart
- 🔗 Bog'liqlik (links) — one firm dominates a buyer; similar names; IP/phone data marked "ulanish kerak" (connector needed)

VISUAL STYLE
- Light, airy, whitish theme. Soft off-white / very light grey-blue background with subtle large blurred gradient blobs (pale sky blue, mint, very light lavender).
- Glassmorphism: frosted translucent white cards (backdrop blur, ~60–70% white, 1px white inner border, very soft shadow, 20–24px radius).
- Accent: deep navy for text, one confident blue for primary actions; risk shown by a calm-to-warm scale (teal → amber → coral red), never aggressive.
- Typography: modern geometric sans (like Inter / Manrope), clear hierarchy, big numbers in KPI cards.
- Text must stay high-contrast on glass (dark navy on light glass). No neon, no dark mode.
- Small persistent footer line on every screen: "Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi."
- All UI text in Uzbek (Latin script), exactly as given in quotes.
- Top bar: logo "Risk", nav items "Bosh sahifa", "Navbat", "Guruhlar", search field "Lot, firma yoki STIR bo'yicha qidirish", role switcher, language "UZ | RU".

Confirm you understand, then I will send screens one by one.
```

---

## 2-qism — Ekranlar (bittadan yuboriladi)

### Ekran 1 — Bosh sahifa: Uzbekiston xaritasi (asosiy WOW)

```
Screen 1: "Bosh sahifa" (inspector role). The hero of the page is a large interactive map of Uzbekistan (all 14 regions with real borders: Qoraqalpog'iston, Xorazm, Navoiy, Buxoro, Samarqand, Qashqadaryo, Surxondaryo, Jizzax, Sirdaryo, Toshkent viloyati, Toshkent shahri, Namangan, Andijon, Farg'ona), drawn as a soft 3D-ish glass/frosted relief floating on the light background.

On the map:
- Each region is tinted by the share of low-competition tenders (pale teal = low risk, warm amber/coral = high). Jizzax and Surxondaryo are the warmest.
- Glowing pulsing dots on regions = number of risky tenders today (bigger = more).
- Animated curved arcs with small light particles flowing between regions = the same suspicious group of companies winning tenders in several regions (e.g. an arc Jizzax → Samarqand → Toshkent). Draw 4–6 elegant arcs, thin, blue-to-coral gradient, like flight paths.
- Hovering a region shows a glass tooltip: "Jizzax viloyati · 214 ta savdo · past raqobat 35,7% · navbatda 4 ta".

Left/top KPI glass cards (big numbers):
- "Bugun yangi bayonnomalar" — 140
- "Navbatda" — 20 (subtitle "inspektorlar sig'imi bo'yicha")
- "Kuzatuvdagi summa" — "1,25 trln so'm"
- "Komissiyadan xabarlar" — 3 (with a small blue badge)

Right side: a glass panel "Bugungi navbat — top 5" with rows: risk ring (e.g. 91), lot title, region, amount, main signal chip (💰/🔁/⏱/🔗). Button "Navbatni ochish →".

Bottom: a slim glass strip chart "Signallar dinamikasi (12 oy)" with 4 thin colored lines for the 4 signal families, December spike visible.
Make the map feel alive and premium — this is the wow moment.
```

### Ekran 2 — Navbat (inspektor)

```
Screen 2: "Navbat" (inspector). Title "Bugungi navbat · 20 ta lot", subtitle "Shartnoma tuzilgunga qadar ko'rib chiqing".
Filter bar (glass pills): "Viloyat", "Soha", "Summa", "Signal turi", "Faqat komissiyadan".
List of 20 glass rows (not a dense table — airy cards), each row:
- circular risk gauge with number (91, 88, 84…)
- lot title + buyer name (e.g. "Ofis texnikasi xaridi · Forish tumani hokimligi")
- region · amount ("Jizzax · 412 mln so'm")
- up to 3 signal chips with icons ("Doim 2-o'rinda", "Bezak taklif", "2 daqiqa farq")
- countdown "Shartnomagacha 41 soat"
- one row has a blue badge "Komissiyadan" (reported by the commission)
- primary button on each row: "Ko'rib chiqish"
Right side slim panel: donut of today's queue by signal family + "Qanday hisoblanadi?" link.
```

### Ekran 3 — Lot: dalillar taxtasi (2-WOW)

```
Screen 3: Lot evidence board (inspector). Header: "Lot 26110012525462 · Kanselyariya mollari · Namangan", risk gauge 88, verdict line in plain words: "Navbatda: 4 ta signaldan 3 tasi yondi". Buttons: primary "Tekshiruvga o'tkazish", secondary "Asossiz deb yopish", ghost "Ma'lumotnoma (PDF)".

Main visual (large glass card) "Takliflar boshlang'ich narxga nisbatan": a horizontal price axis from 90% to 100% of the start price with a bold vertical line labelled "Boshlang'ich narx · 29 440 000 so'm". Bidders are glass bubbles on the axis: winner "A firma" at 97.2%, "B firma" glued to the line at 99.96% (highlighted coral, label "bezak taklif?").

Second card "Topshirish vaqti": a timeline of the last 24 hours before the deadline with bidder markers; two markers 2 minutes apart are connected with a coral bracket "2 daqiqa".

Third card "Juftlik tarixi": "B firma ilgari A firma bilan 6 marta birga qatnashgan — 6 marta yutqazgan" shown as 6 small squares all filled coral, plus "Zahira g'olib: 5 marta · Yutgan: 0".

Right column: 4 signal family cards (💰 Narx, 🔁 Ishtirok, ⏱ Vaqt, 🔗 Bog'liqlik), each showing "Yondi" / "Yonmadi", a one-sentence Uzbek explanation, and the 🔗 card shows a dashed "IP va telefon ma'lumotlari — ulanish kerak" placeholder.
Bottom: decision panel with mandatory textarea "Qaror sababi" and a small audit log.
```

### Ekran 4 — Guruh: lotlarni uzatish halqasi (3-WOW)

```
Screen 4: "Guruh" — a suspicious ring of 6 companies (names masked like "Firma A … Firma F"). Center: an elegant circular network — 6 glass nodes arranged in a ring, curved arrows between them with flowing light particles showing contracts being handed from one firm to the next ("rad etdi → zahira g'olibga o'tdi"). Arrow thickness = number of lots. Two reciprocal arrows highlighted.
Side glass panel: "Guruh R01 · Jizzax, Forish tumani", "30 ta lot bir-biriga uzatilgan", "8 ta yopiq halqa", "Jami: 21,4 mlrd so'm", timeline slider "2024 → 2026".
Below: list of lots in the ring with dates and amounts. Footer note: "Signal, ayblov emas".
```

### Ekran 5 — Komissiya a'zosi ko'rinishi

```
Screen 5: Same lot, but role = "Komissiya a'zosi". Calmer, simpler. NO risk score, NO red/coral labels, NO "qizil". Title "Ishtirokchilar haqida faktlar · ovoz berishdan oldin".
Cards: the same price-axis visual (neutral blue colors), submission times, and "Bu firmalar avval 6 marta birga qatnashgan" as plain facts.
Info banner (soft blue glass): "Bu ma'lumot bayonnomadagi ochiq faktlardan olingan. G'olibni komissiya belgilangan mezonlar bo'yicha aniqlaydi."
Two buttons: primary "Qo'mitaga xabar berish", secondary "Belgi yo'q, davom etish". Small text: "Har ikki harakat jurnalga yoziladi."
```

---

## 3-qism — Qo'shimcha so'rovlar (kerak bo'lsa)

```
Now make a mobile (390px) version of Screen 1 and Screen 3. Same light glass style, single column, map stays the hero.
```

```
Give me a small design system sheet for this style: colors (hex), glass card recipe (blur, opacity, border, shadow), type scale, signal family icons and colors, risk gauge component, chips, buttons.
```
