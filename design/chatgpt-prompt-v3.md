# Mustaqil promptlar: har bir ekran alohida akkauntda chizilishi uchun

**Qoida:** har bir promptni yuborayotganda **1-ekran rasmini biriktiring**:
`C:\Hakatonlar\Tender\app\design\mockups\screen1-main-reference.png`

Har bir prompt to'liq va mustaqil, oldingi suhbat kerak emas. Butun blokni nusxalab yuboring.

---

## 2-ekran: Navbat

```
You are a senior product designer. The attached image is the APPROVED Screen 1 of our web app. Design a NEW screen that clearly belongs to the SAME product: identical top bar, background, glass cards, colors, fonts, icon style, spacing and footer. Do not invent a new style. Desktop 1440×900, high-fidelity UI mockup. Generate 2 variants as images.

PRODUCT: "Risk" — AI screening of public procurement tenders in Uzbekistan for signs of bid rigging (collusion between bidders), for the Competition Committee. It never accuses and never picks a winner; it shows signals with evidence; a human decides.

STYLE (match the attached image exactly):
- Background: very light blue-lavender gradient (#EEF3FB → #F6F7FD) with large soft blurred pastel blobs (pale sky blue, mint, light lavender).
- Top bar on glass: navy shield logo + "Risk"; nav "Bosh sahifa", "Navbat", "Guruhlar" with outline icons (active = blue text + blue underline); rounded search "Lot, firma yoki STIR bo'yicha qidirish"; right: pill "Qo'mita inspektori ▾" with person icon, then "UZ | RU".
- Cards: frosted white glass (~70% white), backdrop blur, 1px white border, very soft shadow, radius 20–24px, padding 24px.
- Text: deep navy #0F1E3D, secondary slate #5B6B88, always high contrast.
- Primary button: solid blue #1F5AE0, white text, radius 12px.
- Risk ring: circular gradient ring teal #3CC4A9 → amber #F5B32E → coral #F2665A, number inside, navy bold.
- Signal families (same color + icon tile everywhere): Narx = amber #F5B32E coins; Ishtirok = blue #2F6BF0 circular arrows; Vaqt = violet #8B5CF6 clock; Bog'liqlik = green #22B573 link.
- Font: Manrope / Inter. Footer centered small with shield icon: "Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi."
- All UI text in Uzbek (Latin) exactly as quoted. Numbers: space thousands, comma decimals.

SCREEN 2 — "Navbat" (inspector role; "Navbat" active in nav):
Title "Bugungi navbat · 20 ta lot", subtitle "Shartnoma tuzilgunga qadar ko'rib chiqing".
Filter bar of glass pills: "Viloyat", "Soha", "Summa", "Signal turi", "Faqat komissiyadan".
A list of airy glass rows (not a dense table). Each row: risk ring (91, 88, 84, 80, 76, 73…); lot title + buyer ("Ofis texnikasi xaridi · Forish tumani hokimligi"); region · amount ("Jizzax · 412 mln so'm"); up to 3 signal chips with family icon+color ("Doim 2-o'rinda" Ishtirok, "Bezak taklif" Narx, "2 daqiqa farq" Vaqt); countdown "Shartnomagacha 41 soat"; primary button "Ko'rib chiqish". One row has a blue badge "Komissiyadan".
Right slim glass panel: donut chart "Navbat signal turlari bo'yicha" with the 4 family colors and a link "Qanday hisoblanadi?".
```

---

## 3-ekran: Lot "dalillar taxtasi" (eng muhimi)

```
You are a senior product designer. The attached image is the APPROVED Screen 1 of our web app. Design a NEW screen that clearly belongs to the SAME product: identical top bar, background, glass cards, colors, fonts, icon style, spacing and footer. Do not invent a new style. Desktop 1440×900, high-fidelity UI mockup. Generate 2 variants as images.

PRODUCT: "Risk" — AI screening of public procurement tenders in Uzbekistan for signs of bid rigging (collusion between bidders), for the Competition Committee. It never accuses and never picks a winner; it shows signals with evidence; a human decides.

STYLE (match the attached image exactly):
- Background: very light blue-lavender gradient (#EEF3FB → #F6F7FD) with large soft blurred pastel blobs (pale sky blue, mint, light lavender).
- Top bar on glass: navy shield logo + "Risk"; nav "Bosh sahifa", "Navbat", "Guruhlar" with outline icons (active = blue text + blue underline); rounded search "Lot, firma yoki STIR bo'yicha qidirish"; right: pill "Qo'mita inspektori ▾" with person icon, then "UZ | RU".
- Cards: frosted white glass (~70% white), backdrop blur, 1px white border, very soft shadow, radius 20–24px, padding 24px.
- Text: deep navy #0F1E3D, secondary slate #5B6B88, always high contrast.
- Primary button: solid blue #1F5AE0, white text, radius 12px.
- Risk ring: circular gradient ring teal #3CC4A9 → amber #F5B32E → coral #F2665A, number inside, navy bold.
- Signal families (same color + icon tile everywhere): Narx = amber #F5B32E coins; Ishtirok = blue #2F6BF0 circular arrows; Vaqt = violet #8B5CF6 clock; Bog'liqlik = green #22B573 link.
- Font: Manrope / Inter. Footer centered small with shield icon: "Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi."
- All UI text in Uzbek (Latin) exactly as quoted. Numbers: space thousands, comma decimals.

SCREEN 3 — Lot evidence board (inspector role; "Navbat" active):
Header: back link "← Navbat", title "Lot 26110012525462 · Kanselyariya mollari · Namangan", risk ring 88, plain verdict line "Navbatda: 4 ta signal oilasidan 3 tasida belgi bor". Buttons: primary "Tekshiruvga o'tkazish", secondary "Asossiz deb yopish", ghost "Ma'lumotnoma (PDF)".
Main large glass card "Takliflar boshlang'ich narxga nisbatan": a horizontal price axis from 90% to 100% of the start price, bold vertical line labelled "Boshlang'ich narx · 29 440 000 so'm". Bidders as glass bubbles on the axis: "A firma" (g'olib) at 97,2%; "B firma" glued to the line at 99,96%, highlighted coral, label "bezak taklif?".
Card "Topshirish vaqti": timeline of the last 24 hours before the deadline with bidder markers; two markers 2 minutes apart joined by a coral bracket "2 daqiqa".
Card "Juftlik tarixi": "B firma ilgari A firma bilan 6 marta birga qatnashgan — 6 marta yutqazgan" shown as 6 small coral squares, plus "Zahira g'olib: 5 marta · Yutgan: 0".
Right column: 4 family cards (Narx, Ishtirok, Vaqt, Bog'liqlik), each with status "Belgi bor" or "Belgi yo'q" and a one-sentence Uzbek explanation; the Bog'liqlik card has a dashed placeholder "IP va telefon ma'lumotlari — ulanish kerak".
Bottom: decision panel with a required textarea "Qaror sababi" and a small "Harakatlar jurnali".
```

---

## 4-ekran: Guruh halqasi

```
You are a senior product designer. The attached image is the APPROVED Screen 1 of our web app. Design a NEW screen that clearly belongs to the SAME product: identical top bar, background, glass cards, colors, fonts, icon style, spacing and footer. Do not invent a new style. Desktop 1440×900, high-fidelity UI mockup. Generate 2 variants as images.

PRODUCT: "Risk" — AI screening of public procurement tenders in Uzbekistan for signs of bid rigging (collusion between bidders), for the Competition Committee. It never accuses and never picks a winner; it shows signals with evidence; a human decides.

STYLE (match the attached image exactly):
- Background: very light blue-lavender gradient (#EEF3FB → #F6F7FD) with large soft blurred pastel blobs (pale sky blue, mint, light lavender).
- Top bar on glass: navy shield logo + "Risk"; nav "Bosh sahifa", "Navbat", "Guruhlar" with outline icons (active = blue text + blue underline); rounded search "Lot, firma yoki STIR bo'yicha qidirish"; right: pill "Qo'mita inspektori ▾" with person icon, then "UZ | RU".
- Cards: frosted white glass (~70% white), backdrop blur, 1px white border, very soft shadow, radius 20–24px, padding 24px.
- Text: deep navy #0F1E3D, secondary slate #5B6B88, always high contrast.
- Primary button: solid blue #1F5AE0, white text, radius 12px.
- Risk ring: circular gradient ring teal #3CC4A9 → amber #F5B32E → coral #F2665A, number inside, navy bold.
- Signal families (same color + icon tile everywhere): Narx = amber #F5B32E coins; Ishtirok = blue #2F6BF0 circular arrows; Vaqt = violet #8B5CF6 clock; Bog'liqlik = green #22B573 link.
- Font: Manrope / Inter. Footer centered small with shield icon: "Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi."
- All UI text in Uzbek (Latin) exactly as quoted. Numbers: space thousands, comma decimals.

SCREEN 4 — "Guruh" (inspector role; "Guruhlar" active):
A suspicious ring of 6 companies with masked names "Firma A" … "Firma F". Center (the wow element): an elegant circular network — 6 frosted glass nodes arranged on a ring, curved arrows between them with flowing light particles showing contracts being handed from one firm to the next (tooltip "rad etdi → zahira g'olibga o'tdi"). Arrow thickness = number of lots. Two reciprocal arrows highlighted coral.
Left glass panel: "Guruh R01 · Jizzax, Forish tumani", "30 ta lot bir-biriga uzatilgan", "8 ta yopiq halqa", "Jami: 21,4 mlrd so'm", and a timeline slider "2024 → 2026".
Below: a glass list of lots in this ring with columns: sana, lot nomi, "Firma C → Firma D", summa.
Small note near the title: "Signal, ayblov emas".
```

---

## 5-ekran: Komissiya a'zosi ko'rinishi

```
You are a senior product designer. The attached image is the APPROVED Screen 1 of our web app. Design a NEW screen that clearly belongs to the SAME product: identical top bar, background, glass cards, colors, fonts, icon style, spacing and footer. Do not invent a new style. Desktop 1440×900, high-fidelity UI mockup. Generate 2 variants as images.

PRODUCT: "Risk" — AI screening of public procurement tenders in Uzbekistan for signs of bid rigging (collusion between bidders), for the Competition Committee. It never accuses and never picks a winner; it shows signals with evidence; a human decides. This screen is for the buyer's procurement commission member BEFORE they vote: they see only facts about the bidders — NO risk score, NO red.

STYLE (match the attached image exactly, but calmer):
- Background: very light blue-lavender gradient (#EEF3FB → #F6F7FD) with large soft blurred pastel blobs (pale sky blue, mint, light lavender).
- Top bar on glass: navy shield logo + "Risk"; nav "Bosh sahifa", "Lotlarim" with outline icons (active = blue text + blue underline); rounded search "Lot raqami bo'yicha qidirish"; right: pill "Komissiya a'zosi ▾" with person icon, then "UZ | RU".
- Cards: frosted white glass (~70% white), backdrop blur, 1px white border, very soft shadow, radius 20–24px, padding 24px.
- Text: deep navy #0F1E3D, secondary slate #5B6B88, always high contrast.
- Primary button: solid blue #1F5AE0, white text, radius 12px.
- ONLY neutral blue accents on this screen: no risk ring, no score, no coral/red, no amber warnings.
- Font: Manrope / Inter. Footer centered small with shield icon: "Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi."
- All UI text in Uzbek (Latin) exactly as quoted. Numbers: space thousands, comma decimals.

SCREEN 5 — Commission view of a lot:
Header: "Lot 26110012525462 · Kanselyariya mollari · Namangan", title "Ishtirokchilar haqida faktlar · ovoz berishdan oldin".
Card "Takliflar boshlang'ich narxga nisbatan": price axis 90%–100% with the start price line "Boshlang'ich narx · 29 440 000 so'm"; bubbles "A firma — 97,2%" and "B firma — 99,96%" in neutral blue shades.
Card "Topshirish vaqti": timeline of the last 24 hours with two markers and a neutral label "2 daqiqa farq".
Fact card: "Bu firmalar avval 6 marta birga qatnashgan".
Soft blue info banner: "Bu ma'lumot bayonnomadagi ochiq faktlardan olingan. G'olibni komissiya belgilangan mezonlar bo'yicha aniqlaydi."
Action panel: primary "Qo'mitaga xabar berish", secondary "Belgi yo'q, davom etish", optional comment field "Izoh (ixtiyoriy)", small text "Har ikki harakat jurnalga yoziladi."
```

---

## Ixtiyoriy: dizayn tizimi varag'i

```
The attached image is the APPROVED Screen 1 of our web app "Risk" (light glassmorphism gov-tech dashboard, Uzbek UI). Extract and present its design system as an image AND as text: color hex codes (background gradient, glass fill, borders, navy text, slate text, primary blue, the 4 signal family colors Narx amber / Ishtirok blue / Vaqt violet / Bog'liqlik green, risk scale teal→amber→coral), glass card recipe (blur, opacity, border, shadow, radius), type scale, risk ring component, chips, buttons, KPI card anatomy.
```
