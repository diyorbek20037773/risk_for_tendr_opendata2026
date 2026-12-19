# PROGRESS — Risk (muqobil) ilovasi

Oxirgi yangilanish: 2026-12-02 kechqurun. Ish to'xtagan payt: egasi kompyuterni vaqtincha o'chirdi.

## Ishga tushirish (kompyuter qayta yoqilgandan keyin)

```bash
# 1) Backend (C:\Hakatonlar\Tender papkasidan)
cd C:\Hakatonlar\Tender
pip install -r app/api/requirements.txt          # bir marta
python app/pipeline/build.py                      # ma'lumot o'zgarmagan bo'lsa shart emas (~1 daqiqa)
uvicorn app.api.main:app --host 127.0.0.1 --port 8020

# 2) Frontend (yangi terminalda)
cd C:\Hakatonlar\Tender\app\web
npm run dev                                       # http://127.0.0.1:4400
```

Demodan oldin backend'ni "isitib" qo'ying: bir marta `curl http://127.0.0.1:8020/api/overview` yuboring.

## Tayyor
- **Backend** (`app/api`, `app/pipeline`):
  - signallar faqat oldingi ma'lumotdan hisoblanadi;
  - navbat bir kunlik paketlarni bitta ish qilib yig'adi;
  - guruhlar va xarita yoylari;
  - qidiruv (`/api/search`);
  - `kpi_trends` (KPI sparkline'lari uchun);
  - PDF ma'lumotnoma (`/api/lots/{id}/report.pdf`);
  - komissiya API'si faqat faktlarni qaytaradi;
  - `state.json` tozalangan.
- **Frontend** (`app/web`):
  - Bosh sahifa: 3D xarita;
  - Navbat;
  - Lot "dalillar taxtasi";
  - Komissiya: lot ko'rinishi va bosh sahifa;
  - Guruh halqasi va guruhlar ro'yxati;
  - Metodologiya oynasi;
  - Mobil ko'rinish.
- **Tekshiruvlar:** QA o'tkazildi, mockup'larga moslik ~78% chiqdi. Natijalar `research/08`, `scratchpad` va quyidagi ro'yxatda.

## Frontend: oxirgi bosqich tugadi (o'chirishdan oldin tekshirildi)
`npm run build` xatosiz o'tdi. `-v3` skrinshotlar `app/design/screens/` papkasida. Quyidagi 1–4 punktlar **bajarilgan deb hisoblanadi**, faqat 5-qadamdagi qayta tekshiruvda tasdiqlanishi kerak:

1. **Dizayn tuzatishlari:**
   - Narx o'qi: takliflar orasidagi farq 1% dan kichik bo'lsa avtomatik kattalashsin, yorliqlar o'q ustida va ostida navbatma-navbat joylashsin, "Bezak taklif belgisi" yozuvi.
   - Navbat 400 ms ichida chiqsin (bosh sahifada oldindan yuklab, keshda saqlash).
   - Mobil qurilmada pastki panel (sticky bar) kontentni yopmasin.
   - Uzun sarlavhalar qisqartirilsin (line-clamp).
   - Risk balining diapazon legendasi va navbatdagi o'rni ko'rsatilsin.
   - Kasr belgisi vergul bo'lsin.
   - Footer bir marta chiqsin, RU yashirilsin.
2. **QA tuzatishlari:**
   - 2–3 firmali guruh grafi tugunlari ustma-ust tushmasin.
   - Qidiruv `/api/search` dan foydalanib, natijani ochiladigan ro'yxatda ko'rsatsin.
   - Kutish vaqti (timeout) 10 soniya bo'lsin, sekin javobda jimgina mock ma'lumotga o'tib ketmasin.
   - Komissiya ekranida chiplar bo'lmasin, faqat `facts` ko'rsatilsin.
   - Xaritadagi badge'lar navbat bilan mos kelsin.
   - Donut grafik filtrga qarab o'zgarsin.
   - Qaror qabul qilingan lotlarga status pill qo'yilsin.
   - Fon gradienti butun sahifa bo'ylab yoyilsin.
3. **Xarita "kometalari":**
   - Yoylar bo'ylab dumli paketlar uchsin, yetib borganda "zarba" to'lqini chiqsin.
   - Yoy oxirida yo'nalish o'qi bo'lsin.
   - Yoy ustiga kursor kelganda tooltip chiqsin, bosilganda guruh sahifasi ochilsin.
4. **Mockup'larga moslik bosqichi** (maqsad 90% dan yuqori):
   - Qalinroq shisha effekti va yorug'lik (glow).
   - 44–48 px li rangli gradient ikonka plitalari.
   - Kattaroq shriftlar.
   - Faol tab to'liq bo'yalgan pill shaklida.
   - KPI sparkline'lari `kpi_trends` dan olinsin.
   - Guruh grafida yorug'lik chiqaradigan katta tugunlar va tinchroq qirralar.
   - Metodologiya oynasi skrollsiz sig'sin.
   - Mobil lot sahifasida ixcham sarlavha va faqat 2 tugmali pastki panel.

## Keyin qilinadiganlar
5. QA va mockup'larga moslikni qayta tekshirish.
6. `app/data/state.json` ni demodan oldin tozalash. Demo yo'li: Bosh sahifa → top-5 lot → narx grafigi va juftlik tarixi → Guruh R01 (Forish) → rolni almashtirib komissiya xabari → inspektor navbatida "Komissiyadan".
7. README: 3 ta buyruq bilan ishga tushirish.
8. Kodni do'st jamoasiga ("Risk", NeoTech) topshirish. Avval ogohlantiriladi. Ularning ilovasi asosiy mahsulot bo'lib qoladi, ular bizdan g'oyalarni ko'chiradi. Ular skrinshotlar va ekranlarning matnli tavsifini kutmoqda.

## ⚠️ Limit tufayli to'xtagan ishlar (2026-12-03, ~02:30; limit 03:10 da yangilanadi)
Hamma agentlar ishning o'rtasida to'xtadi. Shuning uchun fayllar chala tahrirlangan bo'lishi mumkin. Avval `cd app/web && npm run build` va `python app/pipeline/build.py` ni ishga tushiring, xato chiqsa tuzating.
1. **Backend.** Mantiq auditi tuzatishlari (`research/review/logic_audit.md`) chala qolgan:
   - korrelyatsiyali signallar guruhi va kontekst bayrog'i (`common.py`) yozilayotgan edi;
   - klaster inflyatsiyasi, info_leak, QQS va narx bazasi tuzatishlari;
   - jurnalist to'plamida AUC o'lchovi;
   - maxfiylik: salt env/fayldan o'qilishi, `orig_firm` ustunini olib tashlash, `key` ustunidagi STIR'lar.
2. **Frontend.** UX tuzatishlari chala qolgan:
   - RegionPanel, navbat skeleti, "Shartnoma predmeti", "Ma'lumot oqimi"ni soddalashtirish va "Ochiq reyestr" plitasi;
   - lot sahifasi: RegistryCompare va "Nima qilish kerak";
   - mobil versiya.
   - **P0 maxfiylik:** `withRegistryMock`ni real lotlardan olib tashlash, mock'larni to'liq to'qima nomlarga o'tkazish, "Demo niqobi", "Tekshirishga arziydigan guruhlar".
3. **Reyestr sinovi** (`research/registry_test/`): bayonnomalar yuklangan, firmalar qisman tekshirilgan (~40+ ta). Qolgani: firmalarni tugatish (halol User-Agent bilan), `links.csv` va `results.md`.
4. **Telegram:** davletovuz, mufasa va boshqa kanallar tahlili to'xtadi. Hozircha `scratchpad/cases_official.csv` (66 qator) va `scratchpad/cases_davletovuz.csv` (16 qator) bor. Qolgani: hammasini `research/telegram/more/cases_more.csv` ga birlashtirish va `summary.md` yozish.
5. Tayyor bo'lganlar: `pitch/` (5 ta fayl), `research/review/` (logic_audit, privacy_legal, ux), `research/15-integratsiyalar-zarurmi.md`.

## Rejada (2026-12-03)
- **Integratsiyalar haqiqatan kerakmi, birma-bir tekshirish.** Masalan, MIB: xarid jarayonida malaka tekshiruvi ishtirokchining MIB oldidagi qarzini allaqachon tekshiradi. Qarzi bor firmaga "qarzi yo'q" ma'lumotnomasi berilmaydi, demak u tenderga kira olmaydi. Shuning uchun MIB'ni alohida integratsiya qilish ortiqcha bo'lishi mumkin. Qolgan 11 ta manba ham shu savol bilan ko'rib chiqiladi: bu ma'lumot xarid jarayonining o'zida allaqachon tekshiriladimi? Integratsiya kartelni aniqlashga haqiqatan nima qo'shadi?
- **Telegram kanallari** (@revizor_uzb, @revizoruzb_documents): ochiq ma'lumotlardan noqonuniy holatlarni qanday topishini o'rganish va real holatlar to'plamini kengaytirish. Xom postlar: `research/telegram/`.

## Kodni do'stga topshirishdan oldin (maxfiylik, `research/review/privacy_legal.md`)
Topshiriladigan nusxaga yoki ochiq repoga **kirmasligi** kerak bo'lgan fayllar:
- `research/registry_test/cache/` (orginfo sahifalari, ichida ism va telefonlar bor), `.salt`, `app/data/.mask_salt`;
- `data/raw/protocols/` va `research/registry_test/protocols/` (PDF ichida komissiya a'zolarining to'liq ismlari bor);
- `research/telegram/*.md` (xom postlar);
- `prot_*.csv` va `protocols_*.csv` (YTT ismlari ochiq turibdi);
- `external/` (do'stning ma'lumoti, u o'zida bor).

Topshirishdan oldin har bir faylni ism va STIR bo'yicha grep qilib tekshirish kerak.

## Muhim fayllar
- Mahsulot mantiqi: `app/SPEC.md`
- API shartnomasi: `app/API_CONTRACT.md` (v1 + v2)
- Mockup'lar: `app/design/mockups/`. Skrinshotlar: `app/design/screens/`.
- Tadqiqot: `research/00-XULOSA.md` … `10-ikki-ilova-taqqoslash.md`
