# Yangi ChatGPT uchun prompt (dizayn 1-ekran bilan bir xil chiqishi uchun)

## Qadamlar
1. Yangi chat oching.
2. Shu rasmni **biriktiring**: `C:\Hakatonlar\Tender\app\design\mockups\screen1-main-reference.png`
3. Rasm bilan birga quyidagi **ASOSIY XABAR**ni yuboring.
4. ChatGPT tushunganini tasdiqlagach, ekranlarni **bittadan** yuboring: 2, 3, 4, 5.

---

## ASOSIY XABAR (rasm bilan birga yuboriladi)

```
You are a senior product designer. The attached image is the APPROVED design of Screen 1 of our web app. I need you to design the remaining screens so they look like they belong to the SAME product: identical top bar, background, glass cards, colors, fonts, icon style, spacing and footer. Do not invent a new style. Desktop 1440×900, high-fidelity UI mockups, generated as images.

PRODUCT
"Risk" — AI screening of public procurement tenders in Uzbekistan for signs of bid rigging (collusion between bidders), for the Competition Promotion and Consumer Protection Committee. It never accuses anyone and never picks a winner: it shows SIGNALS WITH EVIDENCE, a human decides.
Two roles (switcher top-right): "Qo'mita inspektori" (sees everything incl. risk score) and "Komissiya a'zosi" (buyer's procurement commission before voting: sees only facts about bidders, NO score, NO red).

EXACT STYLE TO MATCH (taken from the attached Screen 1)
- Background: very light blue-lavender gradient (#EEF3FB → #F6F7FD) with large soft blurred pastel blobs (pale sky blue, mint, light lavender).
- Top bar: transparent/white glass. Left: navy shield logo + "Risk" (bold, navy). Nav: "Bosh sahifa", "Navbat", "Guruhlar" with outline icons; active item = blue text with blue underline. Center: rounded search field "Lot, firma yoki STIR bo'yicha qidirish". Right: pill "Qo'mita inspektori ▾" with person icon, then "UZ | RU".
- Cards: frosted white glass (~70% white), backdrop blur, 1px white border, very soft shadow, radius 20–24px, generous padding (24px).
- KPI cards: icon on the left (blue/amber/navy), label in navy 15px, big number 36–40px bold navy, faint pastel sparkline on the right.
- Text color: deep navy #0F1E3D; secondary text slate #5B6B88. All text must be high contrast on glass.
- Primary button: solid blue #1F5AE0, white text, radius 12px, full-width in side panels ("Navbatni ochish →").
- Risk ring: circular progress ring with a gradient (teal #3CC4A9 → amber #F5B32E → coral #F2665A), number inside in navy bold.
- Signal families — always the same color + icon in small rounded-square tiles:
  • Narx (price) — amber #F5B32E, coins icon
  • Ishtirok (participation) — blue #2F6BF0, circular-arrows icon
  • Vaqt (timing) — violet #8B5CF6, clock icon
  • Bog'liqlik (links) — green #22B573, link icon
- Risk scale for maps/highlights: pale teal (low) → yellow/amber → coral (high).
- Charts: thin lines with small dots, the 4 family colors, light grid, legend with colored dots.
- Font: modern geometric sans (Manrope / Inter). Headings semibold.
- Footer centered, small, with shield icon: "Natijalar xavf signali, ayblov emas. Yakuniy qarorni inson qabul qiladi."
- All UI text in Uzbek (Latin), exactly as written in quotes. Numbers: spaces for thousands, comma for decimals ("29 440 000 so'm", "99,96%").

Reply "Tayyor" and wait. I will send the screens one by one; for each, generate 2 variants as images.
```

---

## Ekran promptlari (har birini alohida yuboring)

### 2-ekran: Navbat
```
Screen 2: "Navbat" (inspector). Same top bar ("Navbat" active), same background and footer as the attached Screen 1.
Title "Bugungi navbat · 20 ta lot", subtitle "Shartnoma tuzilgunga qadar ko'rib chiqing".
Filter bar (glass pills): "Viloyat", "Soha", "Summa", "Signal turi", "Faqat komissiyadan".
List of glass rows (airy cards, not a dense table). Each row:
- risk ring with number (91, 88, 84, 80, 76…)
- lot title + buyer ("Ofis texnikasi xaridi · Forish tumani hokimligi")
- region · amount ("Jizzax · 412 mln so'm")
- up to 3 signal chips with family icons/colors: "Doim 2-o'rinda" (Ishtirok), "Bezak taklif" (Narx), "2 daqiqa farq" (Vaqt)
- countdown "Shartnomagacha 41 soat"
- one row has a blue badge "Komissiyadan"
- primary button "Ko'rib chiqish"
Right slim glass panel: donut "Navbat signal turlari bo'yicha" (4 families) and link "Qanday hisoblanadi?".
Generate 2 variants as images.
```

### 3-ekran: Lot "dalillar taxtasi" (eng muhimi)
```
Screen 3: Lot evidence board (inspector). Same top bar, background and footer as Screen 1.
Header: "Lot 26110012525462 · Kanselyariya mollari · Namangan", risk ring 88, verdict line "Navbatda: 4 ta signal oilasidan 3 tasida belgi bor". Buttons: primary "Tekshiruvga o'tkazish", secondary "Asossiz deb yopish", ghost "Ma'lumotnoma (PDF)".
Main large glass card "Takliflar boshlang'ich narxga nisbatan": horizontal price axis 90%–100% of start price, bold vertical line "Boshlang'ich narx · 29 440 000 so'm". Bidders as glass bubbles: "A firma" (g'olib) at 97,2%; "B firma" glued to the line at 99,96%, highlighted coral, label "bezak taklif?".
Card "Topshirish vaqti": timeline of the last 24 hours before the deadline; two markers 2 minutes apart joined by a coral bracket "2 daqiqa".
Card "Juftlik tarixi": "B firma ilgari A firma bilan 6 marta birga qatnashgan — 6 marta yutqazgan" as 6 small coral squares, plus "Zahira g'olib: 5 marta · Yutgan: 0".
Right column: 4 family cards (Narx, Ishtirok, Vaqt, Bog'liqlik) with status "Belgi bor" / "Belgi yo'q" and one-sentence Uzbek explanation; Bog'liqlik card has a dashed placeholder "IP va telefon ma'lumotlari — ulanish kerak".
Bottom: decision panel with required textarea "Qaror sababi" and small "Harakatlar jurnali".
Generate 2 variants as images.
```

### 4-ekran: Guruh halqasi
```
Screen 4: "Guruh" ("Guruhlar" active in nav). Same style as Screen 1.
A suspicious ring of 6 companies (masked "Firma A" … "Firma F"). Center: elegant circular network — 6 glass nodes on a ring, curved arrows with flowing light particles showing contracts handed from one firm to the next (tooltip "rad etdi → zahira g'olibga o'tdi"). Arrow thickness = number of lots. Two reciprocal arrows highlighted coral.
Left glass panel: "Guruh R01 · Jizzax, Forish tumani", "30 ta lot bir-biriga uzatilgan", "8 ta yopiq halqa", "Jami: 21,4 mlrd so'm", timeline slider "2024 → 2026".
Below: list of lots in the ring (sana, lot nomi, "Firma C → Firma D", summa).
Small note: "Signal, ayblov emas".
Generate 2 variants as images.
```

### 5-ekran: Komissiya a'zosi ko'rinishi
```
Screen 5: same lot as Screen 3, but role pill shows "Komissiya a'zosi". Same layout language as Screen 1 but calmer: NO risk ring, NO score, NO coral/red, only neutral blue accents.
Title "Ishtirokchilar haqida faktlar · ovoz berishdan oldin".
Cards: price-axis visual in neutral blue ("B firma — boshlang'ich narxning 99,96%"), "Topshirish vaqti" timeline, fact card "Bu firmalar avval 6 marta birga qatnashgan".
Soft blue info banner: "Bu ma'lumot bayonnomadagi ochiq faktlardan olingan. G'olibni komissiya belgilangan mezonlar bo'yicha aniqlaydi."
Buttons: primary "Qo'mitaga xabar berish", secondary "Belgi yo'q, davom etish". Small text: "Har ikki harakat jurnalga yoziladi."
Generate 2 variants as images.
```

### Oxirida (ixtiyoriy): dizayn tizimi
```
Give me a design system sheet for this exact style as an image AND as text: color hex codes, glass card recipe (blur, opacity, border, shadow, radius), type scale, the 4 signal family colors and icons, risk ring, chips, buttons.
```
