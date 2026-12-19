# Risk — davlat xaridlarida til biriktirish signallari (muqobil versiya)

**Raqobat qo'mitasi inspektori va xarid komissiyasi uchun ilova.** U har bir tugagan tenderdagi takliflarni tahlil qiladi va til biriktirish belgilarini dalillari bilan ko'rsatadi. Inspektor lotni 5 daqiqada "tekshiruvga o'tkazish" yoki "yopish" haqida qaror qabul qiladi.

> Natijalar xavf signali, ayblov emas. Tizim g'olibni belgilamaydi. Yakuniy qarorni inson qabul qiladi.

AI Competition & Consumer Protection Challenge 2026 · AI-10 "Tenderdagi til biriktirishni aniqlash" · NeoTech jamoasi ichidagi muqobil UI va oqim.

## Open Data Challenge 2026

Loyiha **“Open Data Challenge 2026”** xakatonida taqdim etiladi: 18–20-dekabr 2026, IT Park Toshkent filiali (Maxtumquli ko'chasi, 114A). Yo'nalish: **korrupsiyaga qarshi yechimlar** — ochiq ma'lumotlar asosida davlat xaridlaridagi xavf signallarini aniqlash.

### Jamoa: NeoTech

| A'zo | Rol | LinkedIn |
|---|---|---|
| Shermamatova Maftuna, PhD | Loyiha menejeri (PM) | [profil](https://www.linkedin.com/in/maftuna-shermamatova-664579286/) |
| Ibragimov Diyorbek | AI muhandis | [profil](https://www.linkedin.com/in/diyorbek-ibragimov-757830338/) |
| Musayev Eldor | Full-stack dasturchi | [profil](https://www.linkedin.com/in/eldor-musayev-366884331/) |

Jamoa bo'limi ilovaning bosh sahifasida ham bor (`/#jamoa`, komponent: `web/src/components/TeamSection.tsx`).

**Bir qatorda:** tugagan tenderlardagi takliflardan til biriktirish signallarini topib, inspektorga dalillari bilan kunlik navbat (hozir 10 ish, 140 lot) beradigan ilova.

## Skrinshotlar

| Bosh sahifa (390) | Qaror oynasi (390) | "Qanday hisoblanadi?" (390) |
|---|---|---|
| ![Bosh sahifa](docs/screens/home-390-live.png) | ![Qaror](docs/screens/lot-390-sheet-v3.png) | ![Metodologiya](docs/screens/methodology-390-live.png) |

To'liq to'plam (1440/768/390, mockup'lar, ~105 MB) repoga kiritilmagan, mualliflarda `design/screens/` va `design/mockups/` papkalarida saqlanadi.

## Lokal ishga tushirish (3 buyruq)

Backend `app.api...` paketi sifatida import qilinadi, shuning uchun repo papkasi **`app`** deb nomlanishi va buyruqlar uning **ota papkasidan** bajarilishi kerak (muallif kompyuterida bu `C:\Hakatonlar\Tender`):

```bash
# bir marta: git clone <repo-url> app   (ota papkada)
pip install -r app/api/requirements.txt
uvicorn app.api.main:app --host 127.0.0.1 --port 8020             # backend, ~20 s isitiladi
cd app/web && npm install && npm run dev                           # http://127.0.0.1:4400 (/api -> 8020)
```

- Demo ma'lumot (`data/*.parquet`) repoda bor, pipeline'ni ishga tushirish shart emas.
- Windows'da avval `PYTHONIOENCODING=utf-8` ni o'rnating.
- Demo toza holatdan boshlansin desangiz, `app/data/state.json` ni o'chiring.
- Ma'lumotni qayta qurish (`python app/pipeline/build.py`) xom manbalarni talab qiladi: `external/risk-data` (NeoTech), `data/raw`, `research/registry_test`. Ular maxfiylik sababli repoga kiritilmagan, tafsilot `api/README.md` da.

## Docker (server)

```bash
cp .env.example .env            # ixtiyoriy
docker compose up -d --build    # web: http://localhost/ , API: http://localhost/api/health
```

`api` (FastAPI, uvicorn :8000, startup'da isitish, healthcheck `/api/health`) va `web` (nginx: `dist`, `/api` -> `api:8000`, SPA fallback, gzip, kesh sarlavhalari). Inspektor qarorlari `risk_state` volume'ida (`state.json`) saqlanadi. VPS uchun aniq buyruqlar: [DEPLOY.md](DEPLOY.md).

## Loyiha tuzilmasi

```
api/            FastAPI: main.py (endpointlar), report.py (PDF ma'lumotnoma), assets/ (DejaVu shriftlari)
pipeline/       build.py -> data/*.parquet; signals.py, common.py (niqoblash), vm653.py, synthetic.py, validation.py
data/           demo ma'lumot: lots/bids/deals/signals/groups...parquet, meta.json, metrics.json, registry.parquet
web/            React + Vite + Tailwind; d3-geo xarita; src/api.ts nisbiy /api ga murojaat qiladi
deploy/         nginx.conf, security_headers.conf
docs/screens/   README skrinshotlari
Dockerfile.api, Dockerfile.web, docker-compose.yml, .env.example, DEPLOY.md
SPEC.md, API_CONTRACT.md, PROGRESS.md
```

## Nimani ko'rsatadi

| Ekran | Inspektor | Komissiya a'zosi |
|---|---|---|
| Bosh sahifa | Uzbekiston xaritasi: viloyat bo'yicha past raqobat ulushi. Bir guruh firmalar bir necha viloyatda yutgan joylar yoylar bilan ko'rsatiladi, yoylar bo'ylab "kometa" uchadi. Yana: KPI kartalar, top-5 navbat, 12 oylik signal trendi | Ovozni kutayotgan lotlar |
| Navbat | Shartnomadan oldingi lotlardan kunlik navbat: hozir 10 ish (140 lot), ko'pi bilan 20 (bir kunlik paketlar bitta ish bo'ladi). Filtrlar, "Qanday hisoblanadi?" | "Lotlarim", ball ko'rsatilmaydi |
| Lot: dalillar taxtasi | Risk bali, 4 ta signal oilasi, takliflar boshlang'ich narxga nisbatan, topshirish vaqti, juftlik tarixi, qaror (sabab majburiy), PDF ma'lumotnoma | Faqat bayonnomadagi ochiq faktlar. "Qo'mitaga xabar berish" yoki "Belgi yo'q" |
| Guruhlar / Guruh | Lotlarni bir-biriga uzatadigan yoki doim birga qatnashadigan firmalar halqasi | Ko'rinmaydi |

Komissiya xabar yuborsa, lot inspektor navbatining eng tepasiga **"Komissiyadan"** belgisi bilan tushadi.

## Signallar (4 ta oila)

Har bir signal **faqat shu lotdan oldingi** ma'lumotdan hisoblanadi.

- 💰 **Narx:**
  - narx tushmagan savdo;
  - firma darajasida "bezak" taklif;
  - narxlar to'planishi (Imhof CV/RD skrinlari);
  - QQS anomaliyasi.
- 🔁 **Ishtirok:**
  - doim 2-o'rinda qoladigan firma;
  - doim yutqazadigan juftlik;
  - rad etish → zahira g'olib zanjiri;
  - navbat bilan yutish.
- ⏱ **Vaqt:** takliflar ≤4 daqiqa farq bilan topshirilgan.
- 🔗 **Bog'liqlik:**
  - egallangan buyurtmachi va nom o'xshashligi (faqat inspektor ko'radi);
  - IP, telefon, ta'sischi: ma'lumot yopiq, ilovada "ulanish kerak" konnektori sifatida ko'rsatiladi.

Ta'riflar va og'irliklar `app/api/README.md` da, ilovada esa "Qanday hisoblanadi?" oynasida.

## Natijalar (halol)

- **Tezlik:** 10 000 lot ~89 soniyada tahlil qilinadi (to'liq 86 851 lot ~180 s, `data/metrics.json`). Jahon banki ToR talabi ≤5 daqiqa.
- **Sintetik test:** precision@20 = 0,45, lift = 4,95. Bu **sintetik** kartellar ustidagi natija, haqiqiy aniqlik emas.
- **Haqiqiy aniqlik:** O'zbekiston uchun yorliqlar hali yo'q. Uchuvchi loyihada Qo'mitaning tasdiqlangan ishlari yorliq sifatida olinadi, chegara precision ≥ 0,90 qilib qo'yiladi va recall o'lchanadi.

## Arxitektura

```
data/raw (etender bitimlari) + bayonnoma PDF → pipeline/build.py → app/data/*.parquet
                                                     ↓
                               FastAPI (app/api) — API_CONTRACT.md bo'yicha
                                                     ↓
                               React + Vite + Tailwind (app/web), d3-geo xarita
```

Backend almashtirilishi mumkin: frontend faqat [API_CONTRACT.md](API_CONTRACT.md) ga tayanadi.

## Ma'lumot manbalari va mualliflik

- **etender.uzex.uz** (UZEX): amalga oshgan bitimlar va bayonnomalar, ommaviy e'lon qilingan ma'lumot. Manba ko'rsatilishi shart.
- **xarid.icppa.uz** (Davlat xaridlari portali): lot ma'lumotlari. Manba ko'rsatilishi shart.
- **NeoTech jamoasi, "Risk" repozitoriysi** (MIT): niqoblangan bitimlar va bayonnoma jadvallari, reestr signallari.
- **Viloyat chegaralari:** geoBoundaries / OpenStreetMap hissadorlari (ODbL).
- **Reestr belgilari:** orginfo.uz (norasmiy agregator), 2026-12-02 holatiga; faqat moslik belgilari, shaxs ismlari yo'q.
- **Shriftlar:** DejaVu (`api/assets/LICENSE_DEJAVU.txt`).

## Maxfiylik

- Yakka tadbirkorlar (YTT/ЯТТ/ИП) ismlari pipeline'da `YTT-xxxxxx` taxallusiga almashtiriladi; repodagi parquet fayllarida ochiq YTT ismi, PINFL, telefon yoki email yo'q (tekshirilgan).
- Komissiya a'zolarining ismlari ilova jadvallari va API'da saqlanmaydi (ular faqat asl bayonnoma PDF'larida bor, PDF'lar repoga kiritilmagan).
- Repoga kirmaydi (`.gitignore`): bayonnoma PDF'lari, orginfo keshi, Telegram xom postlari, `.salt` / `.mask_salt`, `state.json`, `external/`.
- Taxallus tuzi `RISK_MASK_SALT` muhit o'zgaruvchisidan yoki lokal `data/.mask_salt` dan o'qiladi, kodda turmaydi.
- Natija xavf signali, ayblov emas. Sahnada "kartel", "til biriktirgan" so'zlari ishlatilmasin.

## Hujjatlar

| Fayl | Tavsif |
|---|---|
| [SPEC.md](SPEC.md) | Mahsulot mantiqi, rollar, talablar jadvali |
| [API_CONTRACT.md](API_CONTRACT.md) | Endpointlar va turlar |
| [api/README.md](api/README.md) | Signal jadvali, cheklovlar |
| [PROGRESS.md](PROGRESS.md) | Ish holati |
| [DEPLOY.md](DEPLOY.md) | VPS'ga Docker bilan joylash |
