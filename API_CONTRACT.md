# API shartnomasi — frontend ↔ backend (v1)

Frontend (`app/web`) va backend (`app/api`) shu fayl bo'yicha ishlaydi. Shartnomani faqat lead o'zgartiradi.

Asosiy qoidalar:
- Barcha javoblar JSON formatida, summalar so'mda (number).
- Sanalar ISO formatida yoziladi.
- `role` parametri ikki qiymat oladi: `inspector` (standart) yoki `commission`.
- "Bugun" ma'lumotdagi eng oxirgi `protocol_date` kunini bildiradi, kompyuter soatini emas. Haqiqiy qiymat `data_as_of` maydonida qaytariladi.

Dev portlar (Windows'da faqat `127.0.0.1` ga bog'lanadi):
- API: `http://127.0.0.1:8020`
- Web: `http://127.0.0.1:4400`. Vite `/api` so'rovlarini 8020 portga proxy qiladi.

## Viloyat kodlari (ISO 3166-2:UZ)

| Kod | Nomi |
|---|---|
| UZ-AN | Andijon |
| UZ-BU | Buxoro |
| UZ-FA | Farg'ona |
| UZ-JI | Jizzax |
| UZ-NG | Namangan |
| UZ-NW | Navoiy |
| UZ-QA | Qashqadaryo |
| UZ-QR | Qoraqalpog'iston |
| UZ-SA | Samarqand |
| UZ-SI | Sirdaryo |
| UZ-SU | Surxondaryo |
| UZ-TK | Toshkent shahri |
| UZ-TO | Toshkent viloyati |
| UZ-XO | Xorazm |

Viloyati aniqlanmagan buyurtmachilar uchun `region = null`. Bunday lotlar xaritada ko'rsatilmaydi, lekin umumiy sonlarga qo'shiladi.

## Signal oilalari

| `family` | Nomi | Rangi (frontend) |
|---|---|---|
| `narx` | Narx | amber |
| `ishtirok` | Ishtirok | blue |
| `vaqt` | Vaqt | violet |
| `boglanish` | Bog'liqlik | green |

## Turlar (TypeScript)

```ts
type Family = "narx" | "ishtirok" | "vaqt" | "boglanish";

interface SignalChip {
  code: string;            // masalan "perennial_runner_up"
  family: Family;
  label: string;           // qisqa nom: "Doim 2-o'rinda"
}

interface QueueItem {
  lot_id: string;          // lot_number, masalan "26110012525462"
  trade_id: number;
  title: string;
  customer: string;        // masked=true bo'lsa YTT nomlari yashiriladi
  region: string | null;   // UZ-xx
  region_name: string | null;
  sector: string | null;
  amount_som: number;
  score: number;           // 0–100, faqat role=inspector bo'lganda; commission'da null
  signals: SignalChip[];   // eng muhimlari, 3 tagacha
  hours_to_contract: number | null; // shartnomadan oldingi oynada bo'lsa
  from_commission: boolean;
  has_protocol: boolean;
}

interface RegionStat {
  code: string; name: string;
  deals: number;
  low_comp_share: number;  // 0..1 — ≤2 ishtirokchi va pasayish <1%
  queue_count: number;     // bugungi navbatdagi lotlar
  risky_count: number;     // kuzatuvdagi (yuqori balli) lotlar
}

interface Arc {             // bitta shubhali guruh 2+ viloyatda yutgan
  group_id: string;
  from: string; to: string; // UZ-xx
  lots: number;
  amount_som: number;
}

interface Overview {
  data_as_of: string;
  kpis: {
    new_protocols_today: number;
    new_protocols_delta_pct: number | null;
    queue_size: number;           // standart 20 (sig'im)
    watch_amount_som: number;     // kuzatuvdagi lotlar summasi
    commission_reports: number;
  };
  regions: RegionStat[];
  arcs: Arc[];
  queue_top: QueueItem[];         // 5 ta
  signal_trend: { month: string; narx: number; ishtirok: number; vaqt: number; boglanish: number }[]; // 12 oy, har oydagi lotlar ichida signal yongan ulush (0..1)
  totals: { lots: number; protocols: number; red_share_population: number };
}
```

## Endpointlar

| Metod | Yo'l | Javob |
|---|---|---|
| GET | `/api/health` | `{status:"ok", data_as_of, lots, protocols}` |
| GET | `/api/overview?role=` | `Overview` |
| GET | `/api/queue?role=&region=&sector=&family=&from_commission=` | `QueueItem[]` (inspector: top-N; commission: o'z lotlari) |
| GET | `/api/lots/{lot_id}?role=` | `LotDetail`. Turi v2'da beriladi: takliflar, vaqt chizig'i, juftlik tarixi, oilalar bo'yicha signallar, jurnal |
| GET | `/api/groups/{group_id}` | `GroupDetail` (v2) |
| POST | `/api/lots/{lot_id}/decision` | body `{decision:"investigate"\|"info_request"\|"dismiss", reason:string}`. Sabab majburiy (≥10 belgi) |
| POST | `/api/lots/{lot_id}/commission-report` | body `{action:"report"\|"no_signal", comment?:string}`. `report` tanlansa, lot inspektor navbatiga `from_commission=true` bilan tushadi |

Barcha GET so'rovlar `masked=1` ni standart deb oladi.

`role=commission` bo'lganda quyidagilar **hech qachon** qaytarilmaydi:
- `score`;
- `boglanish` oilasidagi buyurtmachi–firma signallari;
- "qo'mita tekshirmoqda" degan matn.

---

## v2 (approved)

v1 o'zgarmaydi; quyidagilar unga qo'shiladi. Backend shu shakllarni hozir qaytaradi (`app/api/main.py`).

### 1. Navbat: holat (batch) birlashtirish

- Inspektor navbatida bitta element = bitta **holat**. Bir xil `customer_stir`, bir xil g'olib, bir xil ishtirokchilar
  to'plami (bayonnoma bo'lmasa bo'sh to'plam) va bir kunda chiqqan `protocol_date` ga ega lotlar bitta holat bo'ladi.
- `lot_id` = holatdagi eng yuqori balli lot. `score` = holatdagi eng katta ball. `amount_som` = holat lotlari
  summasining yig'indisi. `hours_to_contract` = holatdagi eng kichik qiymat. `from_commission` = holatdagi biror lot
  haqida komissiya xabar bergan.
- Navbatda N = 20 ta **holat** turadi. `kpis.queue_size` ham holatlarni sanaydi. `overview.queue_top` = birinchi 5 holat.
- Komissiya xabar bergan holatlar ro'yxat **boshida** turadi. Ular N ga qo'shimcha, ya'ni ro'yxat N tadan uzun
  bo'lishi mumkin.
- `role=commission` bo'lganda lotlar birlashtirilmaydi, chunki komissiya har bir lotga alohida ovoz beradi. Har bir
  element uchun `batch_size = 1`, `batch_lot_ids = [lot_id]`.

```ts
interface QueueItem {               // v1 maydonlari + quyidagilar
  // ...v1
  n_participants: number;
  protocol_date: string;            // ISO, vakil lotniki
  batch_size: number;               // holatdagi lotlar soni (>=1)
  batch_lot_ids: string[];          // holatdagi BARCHA lotlar (o'zi ham), ball bo'yicha kamayish tartibida
}
```

`GET /api/queue` ga qo'shimcha parametrlar:
- `limit` (standart 20, 1–200): navbatdagi holatlar soni (inspektor).
- `customer`: buyurtmachi nomidan qism-satr bo'yicha filtr (komissiya).

### 2. LotDetail

```ts
type DecisionAction = "investigate" | "info_request" | "dismiss";
type CommissionAction = "report" | "no_signal";

interface Bid {
  firm_id: string;                  // "F-xxxxxxxx" (xesh; STIR emas)
  name: string;                     // masked bo'lsa YTT-xxxxxx
  price: number | null;             // baholanayotgan narx (QQSsiz)
  price_total: number | null;       // QQS bilan
  vat: number | null;
  pct_of_start: number | null;      // price_total / boshlang'ich narx * 100
  tech: number | null;
  final: number | null;
  submitted_at: string | null;      // ISO, daqiqagacha
  is_winner: boolean;
  is_reserve: boolean;
  qualified: boolean;
  vat_anomaly: boolean;
}

interface TimelineEvent {
  at: string | null;                // ISO
  kind: "bid" | "protocol" | "deal" | "commission" | "inspector";  // "inspector" faqat role=inspector da
  label: string;                    // o'zbekcha
}

interface PairHistory {
  a: string; b: string;             // firma nomlari (masked)
  a_id: string; b_id: string;
  together: number;                 // OLDINGI bayonnomalarda birga qatnashgan
  a_wins: number; b_wins: number;   // juftlik ichida kim yuqori o'rinda
  history: { lot_id: string; date: string; a_pct: number | null; b_pct: number | null; winner: "a" | "b" }[];
}

interface SignalCard {
  code: string;
  family: Family;
  label: string;
  definition: string;               // o'zbekcha ta'rif
  applicable: boolean;              // bayonnoma kerak bo'lsa va yo'q bo'lsa false
  fired: boolean | null;            // true = yongan; false = tekshirildi, belgi yo'q; null = hisoblanmadi
  explanation: string;              // 1 gaplik o'zbekcha izoh
  evidence: Record<string, unknown> | null;  // signalga xos dalil (masked)
  weight?: number;                  // faqat role=inspector
}

interface AuditEntry {
  at: string;                       // ISO (kompyuter soati)
  lot_id: string;
  role: "inspector" | "commission";
  action: DecisionAction | CommissionAction;
  reason: string | null;
}

interface LotDetail {
  lot_id: string; trade_id: number; title: string;
  customer: string; region: string | null; region_name: string | null; sector: string | null;
  start_amount: number | null; contract_amount: number | null; currency: string; amount_som: number | null;
  n_participants: number; price_drop: number | null;
  status: string;                   // o'zbekcha holat
  protocol_date: string; lot_url: string;
  has_protocol: boolean;
  valuation: string | null;         // "Ball usuli" | "Eng past narx usuli"
  protocol_source: string | null;   // "neotech_402" | "risk_demo_public"
  in_window: boolean;               // shartnomadan oldingi faol oynada
  hours_to_contract: number | null;
  winner: string;
  batch_size: number;
  batch_lot_ids: string[];          // shu holatdagi BARCHA lotlar (o'zi ham)
  bids: Bid[];
  timeline: TimelineEvent[];        // vaqt bo'yicha tartiblangan
  pair_history: PairHistory[];
  signals: Record<Family, SignalCard[]>;   // commission: boglanish = [], faqat-inspektor signallari yo'q
  audit: AuditEntry[];              // commission: faqat komissiya yozuvlari
  disclaimer: string;
  // faqat role=inspector:
  score?: number;
  pool_rank?: number | null;
  in_queue?: boolean;
  in_watch?: boolean;
  from_commission?: boolean;
  top_reasons?: string[];           // 3 tagacha
  groups?: { group_id: string; kind: "refusal" | "always_loser" }[];
  connectors?: { code: "ip_phone_founder"; family: "boglanish"; label: string; status: "ulanish_kerak"; explanation: string }[];
  decision?: AuditEntry | null;     // oxirgi inspektor qarori
  report_url?: string;              // "/api/lots/{lot_id}/report.pdf?role=inspector"
  // faqat role=commission:
  commission_action?: AuditEntry | null;
}
```

### 3. GroupDetail (faqat inspektor; `role=commission` bo'lsa 403)

```ts
interface GroupSummary { group_id: string; kind: "refusal" | "always_loser"; n_firms: number; lots: number; amount_som: number; }

interface GroupDetail {
  group_id: string;                 // "R01".. (rad etish tarmog'i) yoki "P01".. (doim yutqazadigan juftliklar)
  kind: "refusal" | "always_loser";
  n_firms: number;
  firms: { id: string; name: string; lots_out: number; lots_in: number;
           net_id: string | null }[];   // §15: shu firmaning /api/network dagi tugun id si ("s:<stir>"), jismoniy shaxsda null
  edges: { from: string; to: string;           // firm id
           from_name: string; to_name: string;
           lots: number; amount_som: number; lot_ids: string[];
           reciprocal: boolean; in_cycle: boolean }[];   // refusal: from rad etgan -> to olgan; always_loser: from yutgan -> to yutqazgan
  cycles: string[][];               // firma nomlari halqa tartibida
  total_amount_som: number;
  n_lots: number;
  lots: { lot_id: string; date: string | null; title: string | null; customer: string | null;
          region: string | null; region_name: string | null; amount_som: number | null;
          from_name: string | null; to_name: string | null }[];
  regions: string[];                // UZ-xx
  explanation: string;
  note: string;
  disclaimer: string;
}
```

### 4. Yangi endpointlar

| Metod | Yo'l | Javob |
|---|---|---|
| GET | `/api/groups?role=&kind=&limit=` | `GroupSummary[]` (inspektor; commission → 403) |
| GET | `/api/methodology?role=` | `Methodology` (pastda) |
| POST | `/api/admin/reload` | `{ok, data_as_of}`: parquet fayllarni qayta yuklaydi (demo uchun) |
| GET | `/api/lots/{lot_id}/report.pdf?role=inspector&decision=&reason=&demo=` | `application/pdf` (A4, 1 sahifa) — Ma'lumotnoma. `role=commission` → 403. `decision` (`investigate`/`info_request`/`dismiss`) va `reason` ixtiyoriy; berilmasa `state.json` dagi oxirgi qaror olinadi, u ham bo'lmasa qaror bloki bo'sh qoladi. Nomlar maskalangan. `demo=1` — demo niqobi (§15): barcha yetkazib beruvchi nomlari "Firma A/B…", STIR lar chiqmaydi. Faqat agent topgan lot uchun → 404. |

```ts
interface MethodologySignal {
  code: string; family: Family; family_name: string; label: string;
  definition: string;               // o'zbekcha
  roles: "both" | "inspector"; who_sees: string;   // "Inspektor va komissiya" | "Faqat inspektor"
  needs: "protocol" | "deals"; needs_uz: string;
  weight?: number;                  // faqat inspector
  hit_rate?: { lots: number; applicable: number; rate: number; in_window_lots: number };  // faqat inspector
}

interface Methodology {
  signals: MethodologySignal[];     // commission: faqat roles="both"
  data_as_of: string; lots: number; protocols: number;
  protocol_sources: Record<string, number>;
  near_simultaneous_min: number;    // X daqiqa
  contract_window_days: number;     // W
  window_rationale: string;
  disclaimer: string;
  commission_view: string;          // komissiya nimani ko'radi va nega
  metrics: {
    runtime: { lots_10k: number; seconds_10k: number; full_lots: number; full_seconds: number;
               requirement: string; passed: boolean; text: string };
    synthetic?: { label: string; precision_at_20: number; lift_at_20: number; precision_at_10: number;
                  recall_at_20: number; setup: Record<string, unknown>; text: string };  // faqat inspector
  };
  // faqat inspector:
  score_rule?: string; queue_rule?: string; queue_n?: number;
  watch_threshold?: number; watch_rationale?: string; calib_cutoff?: string;
  red_share_population?: number; limitations?: string[];
}
```

### 5. Rollar va harakatlar

- `GET /api/overview?role=commission`: `regions = []`, `arcs = []`, `kpis.watch_amount_som = 0`,
  `totals.red_share_population = 0`, `signal_trend[].boglanish = 0`. `kpis.queue_size` = komissiyaning o'z lotlari
  soni. `queue_top` elementlarida `score = null`.
- `kpis.watch_amount_som` (inspektor) = faol oynadagi `score >= watch_threshold` bo'lgan barcha lotlar summasi.
- `POST /api/lots/{lot_id}/decision?role=`: `role=commission` → 403. Sabab 10 belgidan qisqa bo'lsa → 422.
  Muvaffaqiyatli bo'lsa `{ok, lot_id, decision, at, audit_entry}` qaytadi.
- `POST /api/lots/{lot_id}/commission-report`: `{ok, lot_id, action, at, message}` qaytadi. `report` tanlansa, shu
  lotning holati inspektor navbati boshiga `from_commission=true` bilan tushadi.
- Barcha GET'larda `masked=1` standart. `masked=0` faqat inspektor uchun ishlaydi, komissiya uchun e'tiborsiz qoldiriladi.

### 6. QA tuzatishlari (v2.1)

**Komissiya lot ko'rinishi.** `GET /api/lots/{id}?role=commission` endi alohida, faqat faktlardan iborat shakl
qaytaradi. Unda `signals`, `pair_history`, `audit`, signal kodlari, og'irliklar va oila ballari yo'q.

```ts
interface CommissionLotDetail {
  lot_id: string; trade_id: number; title: string; customer: string;
  region: string | null; region_name: string | null; sector: string | null;
  start_amount: number | null; contract_amount: number | null; currency: string; amount_som: number | null;
  n_participants: number; price_drop: number | null; status: string; protocol_date: string; lot_url: string;
  has_protocol: boolean; valuation: string | null; protocol_source: string | null;
  in_window: boolean; hours_to_contract: number | null; winner: string;
  batch_size: number; batch_lot_ids: string[];
  bids: { firm_id: string; name: string; price: number | null; price_total: number | null;
          pct_of_start: number | null; submitted_at: string | null; is_winner: boolean; is_reserve: boolean }[];
  timeline: TimelineEvent[];        // kind: bid | protocol | deal | commission (faqat o'z harakatlari)
  pair_facts: { a: string; b: string; together: number; text: string }[];  // "A va B avval N marta birga qatnashgan."
  facts: string[];                  // komissiyaga ruxsat etilgan faktlar, oddiy gaplar bilan (kod yo'q)
  my_actions: AuditEntry[];         // faqat komissiyaning shu lotdagi o'z yozuvlari
  commission_action: AuditEntry | null;
  disclaimer: string;
}
```

Inspektor `LotDetail` iga qo'shildi: `status_decision: "open" | "investigate" | "info_request" | "dismissed"`.

**Navbat.**
- `role=commission` bo'lganda `QueueItem.signals = []` (chiplar yo'q). Har bir elementda
  `commission_action: "report" | "no_signal" | null` bor.
- `role=inspector` bo'lganda har bir elementda `status: "open" | "investigate" | "info_request" | "dismissed"` bor. Bu holatdagi lotlar
  bo'yicha oxirgi inspektor qarori.
- Tartib: avval komissiyadan kelgan OCHIQ holatlar, keyin top-N dagi ochiq holatlar, eng oxirida qaror qilingan
  holatlar (ball bo'yicha). Qaror qilingan holat ro'yxatda qoladi va N ga kiradi.
- Filtrlar (`region`, `sector`, `family`, `from_commission`) bugungi tanlangan navbatga **keyin** qo'llanadi.
  Shuning uchun `/api/queue?region=X` uzunligi `RegionStat.queue_count` ga teng.

**Xarita.**
- `RegionStat.queue_count` = bugungi inspektor navbatidagi shu viloyatga tegishli holatlar soni. Viloyat vakil lotdan
  olinadi. Viloyati aniqlanmagan holatlar hech qaysi viloyatga kirmaydi.
- `RegionStat.risky_count` = shu viloyatda **butun davr bo'yicha** balli `watch_threshold` (T = 12) dan yuqori bo'lgan
  lotlar soni, ya'ni kuzatuv chegarasidan yuqori lotlar (tarixiy). Bu bugungi navbat emas. Tavsiya etilgan yorliq:
  "kuzatuvda (tarixiy)".
- `kpis.queue_size` = bugungi navbatdagi holatlar soni.

**Overview.** `kpi_trends` qo'shildi: 12 oy, oxirgisi `data_as_of` oyi (bu oy to'liq emas).

```ts
interface KpiTrends {
  months: string[];                 // "YYYY-MM", 12 ta
  new_protocols: number[];          // oydagi bayonnomali lotlar soni (bitimlardagi noyob lot_id)
  queue: number[];                  // oyda bayonnomasi chiqqan, balli >= T bo'lgan holatlar (batch) soni; ball faqat oldingi ma'lumotdan
  watch_amount: number[];           // shu lotlarning summasi (so'm)
  commission_reports: number[];     // state.json dagi "report" yozuvlari, jurnal oyi bo'yicha
}
// Overview.kpi_trends: KpiTrends.  role=commission: queue va watch_amount nollar bilan.
```

**Guruh.** `GroupDetail` ga quyidagi maydonlar qo'shildi; v2 dagi maydonlar ham saqlanadi:

```ts
interface GroupDetail {
  // ...v2
  edge_type: "refusal" | "cobid_loss";
  nodes: { id: string; label: string; name: string; lots_out: number; lots_in: number }[];   // firms bilan bir xil
  edges: { source: string; target: string; from: string; to: string;
           type: "refusal" | "cobid_loss";
           relation: string;          // refusal: "rad etdi, lot keyingisiga o'tdi"; cobid_loss: "birga qatnashdi; birinchisi yutdi, ikkinchisi yutqazdi"
           source_label: string; target_label: string; from_name: string; to_name: string;
           lots: number; amount_som: number; lot_ids: string[]; reciprocal: boolean; in_cycle: boolean }[];
  lots: { lot_id: string; date: string | null; title: string | null; customer: string | null;
          region: string | null; region_name: string | null; amount_som: number | null;
          type: "refusal" | "cobid_loss";
          from_firm: string; to_firm: string; from_id: string; to_id: string;   // cobid_loss: from = yutgan, to = yutqazgan
          from_name: string; to_name: string }[];   // bir lot bir nechta qirrada bo'lsa, bir necha qator bo'ladi
  n_lots: number;                   // noyob lotlar soni
}
```

Tekshirildi: 113 ta guruhning hammasida har bir qirraning ikkala uchi tugun sifatida bor, har bir lotda
`from_firm` va `to_firm` to'ldirilgan.

**Qidiruv.** `GET /api/search?q=&role=&masked=&limit=` (limit <= 20).
- Qidiriladigan maydonlar: lot_id, lot nomi, buyurtmachi nomi va STIR, g'olib nomi va STIR, bayonnoma
  ishtirokchilarining nomi va STIR.
- Katta-kichik harf farq qilmaydi. Kirill va lotin yozuvi oddiy transliteratsiya bilan bir xil deb olinadi
  ("Жиззах" ~ "jizzax", "САДИЯ" ~ "sadiya"; o'/g' apostroflari e'tiborga olinmaydi).
- `masked=1` bo'lganda yakka tadbirkorlar faqat `YTT-xxxxxx` taxallusi bo'yicha topiladi va ularning STIR/JShShIR
  ko'rsatilmaydi.

```ts
interface SearchResult {
  query: string;
  lots: { lot_id: string; title: string; customer: string; region: string | null; region_name: string | null;
          amount_som: number | null; protocol_date: string; status: string; in_window: boolean; has_protocol: boolean;
          match: "lot_id" | "title" | "customer" | "customer_stir" | "winner" | "winner_stir" | "bidder" | "bidder_stir";
          score?: number }[];            // score faqat inspector uchun
  firms: { firm_id: string; name: string; stir: string | null; deals: number; bids: number;
           group_id: string | null; group_ids: string[] }[];   // role=commission: [] ; lots faqat komissiya ro'yxatidan
}
```

**O'nlik vergul.** API qaytaradigan o'zbekcha matnlarda (signal izohlari va ta'riflari, `facts`, guruh izohi,
`/api/methodology` dagi barcha matnlar) o'nlik vergul ishlatiladi: "0,3%", "21,6%", "0,65". Raqamli maydonlar oddiy
JSON son bo'lib qoladi.

### 7. Paket (holat) qarori va tezlik (v2.2)

- Holatning (batch) bitta lotiga yozilgan inspektor qarori butun holatni yopadi, chunki holat bitta ko'rib chiqish
  birligi. Holatda 2 va undan ko'p lot bo'lsa, `AuditEntry` ga quyidagilar qo'shiladi:
  `batch_lot_ids: string[]` va `package_note: "Paket (N lot) uchun qaror"`. Bu yozuv holatdagi har bir lotning
  `audit` va `timeline` ida chiqadi.
- Inspektor `LotDetail`: `case_status: "open" | "investigate" | "info_request" | "dismissed"`. U holatdagi hamma lot uchun bir xil.
  `status_decision` bilan ham bir xil. `decision` maydonida holat bo'yicha oxirgi qaror turadi.
- `POST .../decision` javobiga qo'shildi: `batch_lot_ids` va `case_status`.
- Komissiya inspektor qarorini ham, holat statusini ham ko'rmaydi.
- Javoblar xotirada keshlanadi va `state.json` o'zgarganda yangilanadi. Server ishga tushganda isitiladi (log:
  "warm-up done in X s"). Shuning uchun GET'lar odatda 150 ms dan tez.

### 8. VM-653, tekshirish qadami, ball shkalasi, EDA (v2.3)

**VM-653 havolalari.** Manba: VM 653-son qarori (01.12.2026), 2-nizom ilovasidagi 25 ta xavf indikatori. Matn
skaner nusxadan olingan, shuning uchun iqtiboslar mazmunan berilgan.

```ts
interface Vm653Ref {
  no: number | null;                   // 1..25 (2-nizom ilovasi); null = indikator emas, nizom bandi (clause)
  title_uz: string;
  indirect: boolean;                   // true = bilvosita (zaif) proksi
  clause?: string;                     // masalan "2-nizom 17-band d" (rotatsiya shu bandga mos)
}
// LotDetail.connectors[i].vm653: Vm653Ref[] (21, 22, 23; status "integratsiya kerak")

interface SignalCard {                 // inspektor LotDetail.signals[...]: v2 maydonlari + quyidagilar
  // ...v2
  vm653: Vm653Ref[];                   // shu signal mos keladigan indikator(lar)
  check_uz: string;                    // inspektor uchun 1 gaplik amaliy "Tekshirish" qadami (dalildagi raqamlar bilan)
}
interface MethodologySignal {          // v2 + quyidagilar
  // ...v2
  vm653: Vm653Ref[];
  check_uz?: string;                   // umumiy shakl (inspector)
}
interface Methodology {                // v2 + quyidagilar
  // ...v2
  vm653: {
    citation: string;                  // "VM 653-son qaror, 01.12.2026; 5-band: ...; Raqobat qo'mitasi ... (2-nizom 7, 10, 11-bandlar)"
    source_note: string;               // "manba: qaror matni (skaner)"
    coverage: { no: number; title_uz: string;
                status: "to'liq" | "qisman" | "integratsiya kerak" | "qamrab olinmagan";
                signals: string[];     // signal kodlari (bo'sh bo'lishi mumkin)
                signal_labels: string[];
                note: string }[];      // 25 ta
    summary: { "to'liq": number; "qisman": number; "integratsiya kerak": number; "qamrab olinmagan": number };
    clauses: { clause: string; status: string; signals: string[]; signal_labels: string[]; note: string }[];  // 2-nizom 17-band d
  };
  score_formula: string;               // pastga qarang
}
```

`methodology?role=commission` dagi signallarda ham `vm653` bor. `check_uz` faqat inspektor uchun. Komissiyada ball
yo'q.

**Ball shkalasi.**
- `score_raw` = yongan signallar og'irliklarining xom yig'indisi S (cheklanmagan).
- Ko'rsatiladigan ball: `score = round(100 · (1 − e^(−S/20)))`, ya'ni S og'irlikning 10 balli birliklarida olinadi.
  Asl taklif `e^(−S/2)` edi, lekin bizning og'irliklarda (6–25) u bitta signalda ham 98–100 ni berib, ballarni
  bir-biridan ajratib bo'lmay qoladi.
- Navbat tartibi `score_raw` bo'yicha, tartib o'zgarmaydi.
- `watch_threshold` yangi shkalada, o'sha muzlatilgan qoida bo'yicha (2026-06-01 gacha eng yuqori ~5%).
- `score_raw` faqat inspektor uchun: `LotDetail.score_raw`, inspektor `QueueItem.score_raw` (holat maksimumi).
  Komissiyada hech qanday ball yo'q.

**Komissiya navbati.** `QueueItem.facts_count: number`: shu lotdagi komissiyaga ko'rinadigan faktlar soni (faqat
`role=commission`). UI'da "Diqqat: N ta fakt" deb ko'rsatiladi.

**EDA.** `GET /api/eda?role=inspector` (komissiya → 403). U oldindan hisoblangan `app/data/eda.json` dan beriladi.
Har bir blokda `takeaway_uz` bor: bitta gap, o'nlik vergul bilan.

```ts
interface Eda {
  data_as_of: string;
  competition_curve: { rows: { n: string; lots: number; median_drop: number }[]; takeaway_uz: string };   // n: "1".."7", "8+"
  low_competition: { definition: string;
                     by_region: { code: string; name: string; lots: number; share: number }[];
                     by_sector: { sector: string; lots: number; share: number }[];   // eng yuqori ulushli 10 ta (>= 200 lot)
                     takeaway_uz: string };
  bunching: { threshold_bhm: number; bin_width_bhm: number;
              bins: { from: number; to: number; count: number }[];   // 23 000–27 000 BHM
              below_2pct: number; above_2pct: number;                 // [24 500; 25 000) va [25 000; 25 500)
              bhm_assumptions: { bhm_som: number; from: string; to: string; deals: number }[];
              note: string; takeaway_uz: string };
  december: { rows: { month: number; lots: number; low_comp_share: number }[];   // 1..12, barcha yillar
              december_share: number; rest_share: number; delta_pp: number; takeaway_uz: string };
  rotation: { customers_tested: number; significant: number; p_threshold: number;
              examples: { customer: string; deals: number; k: number; p_value: number; pattern: string; firms: string[] }[];
              takeaway_uz: string };
  refusal_chains: { lots: number; pairs: number; repeated_pairs: number; reciprocal_pairs: number; cycles: number;
                    groups: number; takeaway_uz: string };
  protocol_screens: { definition: string;
                      by_group: { group: string; lots: number; share: number }[];   // random | sleepy | refusal
                      takeaway_uz: string };
}
```

### 9. NeoTech to'liq ma'lumoti asosida qayta qurish (v2.4)

- **Bitimlar manbai.** NeoTech (Risk) jamoasining maskalangan `etender_deals.parquet` fayli: 88 945 bitim,
  86 851 lot, 2023-05 … 2026-12. Zaxira manba: bizning CSV.
- **Bayonnomalar.** Jami 1 425 ta: NeoTech'dan 1 041 ta va o'zimizning 384 ta (NeoTech'da yo'qlari), `trade_id`
  bo'yicha takrorlanmaydi.
- Signallarimizning hammasi yangi bazada faqat oldingi ma'lumotdan qayta hisoblandi.
- `masked=0` ham yakka tadbirkor ismini ochmaydi: ular hamma joyda `YTT-xxxxxx`, faqat yuridik shaxs nomlari ochiq.

**Yangi signal kodlari.** Faqat inspektor uchun, NeoTech v2 dan import qilingan. Ular NeoTech tomonida faqat oldingi
ma'lumotdan hisoblangan. B yo'nalishdagi signallar komissiyaga ko'rsatilmaydi.
- `nt_commission_concentration` (boglanish, VM-653 №8)
- `nt_new_firm_winner` (boglanish, №8; manba orginfo.uz reyestri)

Ularning `evidence` maydoni:
`{source: "NeoTech v2 (Risk), MIT", route: "B", weight_neotech: number, check: string, vm653_text: string,
vm653_no: number[], prior_only: true}`.

```ts
interface SignalCard {                 // inspector, v2.3 + quyidagilar
  // ...v2.3
  source?: "NeoTech v2";               // import qilingan signallarda
  crosscheck_neotech?: {               // faqat always_loser_pair, decorative_bid, perennial_runner_up kartalarida
    key: "cover_pair" | "decorative_bidder" | "perennial_runner_up";
    fired: boolean;                    // NeoTech v2 modelida o'xshash signal yonganmi
    source: string; note: string;      // ballga kirmaydi
  } | null;
}
interface LotDetail {                  // inspector
  // ...
  ai_priority: {                       // NeoTech PU modeli: faqat tartib, ballga kirmaydi, "qizil" emas
    top_pct: number;                   // 1..100 (bayonnomali 1 041 lot ichida)
    top_decile: boolean;               // top_pct <= 10
    text: string;                      // "AI: birinchi tekshirish — yuqori X%"
    source: string; note: string;
  } | null;                            // PU bahosi yo'q lotlar uchun null
}
interface QueueItem {                  // faqat role=inspector
  // ...
  ai_top_pct: number | null;           // holatdagi eng yaxshi PU o'rni
  ai_top_decile: boolean;              // navbatda teg sifatida: top 10%
}
interface Methodology {
  // ...
  attribution: string;   // "Ma'lumot: etender.uzex.uz, xarid.icppa.uz (manba ko'rsatilishi shart); bayonnomalar va reestr signallari: NeoTech jamoasi (Risk), MIT"
  sources: { id: "etender" | "icppa" | "neotech" | "orginfo" | "own"; name: string; what: string;
             used_in: ("overview" | "queue" | "lot" | "groups" | "eda" | "methodology" | "pdf")[];
             credit: string;   // shu manbadan foydalangan ekranning pastida ko'rsating
             note?: string }[];   // icppa: used_in = [] (hozircha ishlatilmaydi)
}
```

`Eda.protocol_screens.by_group[]` ga `group_name` qo'shildi. Guruhlar: `neotech | random | refusal | risk_demo`.
Shuningdek `overall_share` va `lots` maydonlari qo'shildi.

### 10. Metodologiya tuzatishlari, red-team (v2.5)

**Tarix hodisalarda sanaladi.**
- Hodisa = (buyurtmachi, kun). Faqat qat'iy oldingi kunlar hisobga olinadi.
- "Belgi bor" uchun kamida 2 xil kun kerak.
- Evidence maydonlari `events`, `distinct_days`, `customers` va `strong` ga o'zgardi (`strong` = buyurtmachilar
  >= 2).

Evidence o'zgarishlari:
- `perennial_runner_up.firms[]`:
  `{firm, events, wins, expected_wins, p_value, reserve_events, distinct_days, customers, strong, deal_wins_prior, prior_reserve}`
- `always_loser_pair.pairs[]`:
  `{winner, loser, events, together, loser_wins, partner_wins, expected_wins, p_value, distinct_days, customers, strong, lots}`
- `decorative_bid.firms[]`: `{firm, events, times, customers, strong, history, current_ratio}`
- `refusal_chain.chains[]`:
  `{refuser, taker, prior_events, prior_reverse_events, prior_customers, strong, in_cycle, strategic_refusal, refuser_wins_same_week, price_uplift}`
- `captured_customer`:
  `{prior_customer_events, winner_prior_events, share, market_winners_12m, market:{sector, region}, winner}`

**Yangi signal kodlari.** Hammasi faqat inspektor uchun va faqat oldingi ma'lumotdan:

| Kod | Oila | Og'irlik | VM-653 | Evidence |
|---|---|---|---|---|
| `tech_decided` | ishtirok | 12 | №5 | `{winner_more_expensive, tech_advantage, winner_expert_share, cheapest_expert_share, cheapest, prior_events_same_customer, threshold}` |
| `info_leak` | vaqt | 10 | №9 (bilvosita) + 17-band d | `{gap_to_second, winner_submitted_at, previous_last_at, minutes_after, prior_events_same_customer, threshold}` |
| `lot_splitting` | narx | 10 | №10 (bilvosita) | `{lots, n, sum_bhm, threshold_bhm, sector, note}` |

**Guruhlar.** `kind` endi `"refusal" | "community" | "always_loser"` qiymatlaridan birini oladi.
- `community`: Louvain jamoasi (C..). Unda >= 3 firma va >= 3 uzatish bor. Qirralar turi `"refusal"`.
- `/api/groups` va `GroupDetail` shu turni ham qaytaradi.

**Komissiya.** `pair_facts[].text` matni endi: "A va B avval N ta alohida xaridda birga qatnashgan."

**Methodology (inspector).**
- `metrics.validation` qo'shildi: `{adversarial, placebo, weight_sensitivity}`. Hammasi "sintetik / placebo" deb
  belgilangan.
- `method_notes: string[]` qo'shildi.

```ts
interface Validation {
  adversarial: { label: string; setup: Record<string, unknown>;
                 overall: { precision_at_20: number; recall_at_20: number; lift_at_20: number;
                            any_signal_recall: number; controls_with_any_signal: number };
                 per_signal: Record<string, { recall: number; false_positive_rate: number }> };
  placebo: { label: string; protocol_lots: number; seeds: number[];
             signals: Record<"always_loser_pair" | "perennial_runner_up" | "decorative_bid",
                             { real_lots: number; placebo_lots_mean: number; placebo_rate: number; real_rate: number }> };
  weight_sensitivity: { label: string; trials: number; jaccard_mean: number; jaccard_min: number; jaccard_p10: number;
                        stable_cases_80pct: number; top_n: number };
}
```

### 11. Qo'lda audit (131 holat) bo'yicha tuzatishlar (v2.6)

**Xarid hodisasi.** Hodisa = (buyurtmachi, takliflar topshirilgan oyna +-3 kun). Tarixga boshqa xaridlarning faqat
bayonnomasi qat'iy oldingi kunda chiqqan lotlari kiradi.

**Navbat holati endi `case_id` bo'yicha guruhlanadi.**
- Odatda `case_id` = paket.
- Lotning eng og'ir signali firma tarixiga tayansa (rad etish, bezak, doim 2-o'rinda, juftlik),
  `case_id` = `"F|<signal>|<firma>"`. Shunda bitta firma navbatda bitta o'rin egallaydi.
- `QueueItem.batch_lot_ids` va `batch_size` endi HOLATdagi lotlarni bildiradi; ular bir nechta paketdan bo'lishi
  mumkin.
- `LotDetail.batch_lot_ids` esa xarid paketi bo'lib qoladi (o'zgarmadi).

**Evidence o'zgarishlari:**
- `perennial_runner_up.firms[]`:
  `{firm, lots, events, wins, expected_wins, p_value, reserve_lots, reserve_share, explicit_rule, customers, strong, deal_wins_prior, prior_reserve, test}`
- `always_loser_pair.pairs[]`:
  `{winner, loser, events, together, lots_together, loser_wins, partner_wins, expected_wins, p_value, explicit_rule, customers, strong, lots, test}`
- `decorative_bid.firms[].current_ratio`: endi doim bor (>= 0,99), firma shu lotda g'olib emas.
- `refusal_chain.chains[]` ga qo'shildi: `taker_status`, `refused_at`. Matnda firmaning oldingi nomlari
  ko'rsatiladi.
- `captured_customer.market`: `{enkt_class, region, source: "xarid.icppa.uz"}`. Bu `sector` o'rniga keldi.
- `price_clustering`: `{n_bids, cv_discount, mean_discount, rd, cv_threshold, rd_threshold, min_mean_discount}`.
- `vat_anomaly`: `pair_same_odd_vat: boolean` qo'shildi.
- `tech_decided`: `price_basis: "QQS bilan"` qo'shildi.

**Og'irliklar.**

| Daraja | Signallar |
|---|---|
| Kuchli | `perennial_runner_up` 25, `always_loser_pair` 20, `rotation` 12, `price_clustering` 10, `lot_splitting` 10, `nt_commission_concentration` 10 |
| Pasaytirilgan | `refusal_chain` 10, `vat_anomaly` 8, `info_leak` 5, `near_simultaneous` 4 |
| Kontekst | `decorative_bid` 0 (placeboda shovqin), `captured_customer` 3, `tech_decided` 3, `nt_new_firm_winner` 3, `low_comp_no_drop` 2, `name_similarity` 0 |

Kontekst signallari kartada ko'rinadi, lekin ballga deyarli ta'sir qilmaydi.

### 12. Mantiq auditi va maxfiylik (v2.7)

**Ball guruhlab jamlanadi.**
- `score_raw` = har bir guruhdagi eng katta og'irlik + qolganlarining 25% i, guruhlar bo'yicha yig'indi.
- Guruhlar:
  - soxta_raqib: perennial, pair, nt_commission, within_package_cover, decorative;
  - bir_qol: near_simultaneous, info_leak, vat, price_clustering;
  - uzatish, navbat, bo'lish, reestr;
  - kontekst.
- `LotDetail` (inspector) ga qo'shildi:
  - `score_sum: number` — eski oddiy yig'indi, solishtirish uchun;
  - `eligible: boolean` — kontekstdan tashqari signal bor va takroriy kichik baholash emas;
  - `recurring_low_value: boolean`.
- `score_raw` endi o'nli son (float).

**Kuzatuv va navbat.**
- Faqat `eligible` lotlar kiradi, kontekst signallari yolg'iz o'zi kiritmaydi.
- Navbat 20 tadan kam bo'lishi mumkin. Sabab: kuchli holat bo'lmasa, ro'yxat majburan to'ldirilmaydi.
- Bitta firma (yoki sxema) bitta holat: `case_id` = `"F|<firma>"`.

**Yangi signal `within_package_cover`.**
- Oila: ishtirok. Og'irlik: 10. Kim ko'radi: ikkalasi. VM-653: №9.
- Evidence: `{firm, lots_same_reserve, lots_in_package_so_far, threshold_lots}`.

**p qiymati.** `perennial_runner_up` va `always_loser_pair` da `p_value` faqat < 0,05 bo'lsa beriladi, aks holda
`null`. Matnda "p≈…" yoki "statistik test kuchsiz, aniq qoida bajarilgan" yoziladi. Aniq qoida endi kamida 2 alohida
xaridni talab qiladi.

**Signal o'zgarishlari.**
- `info_leak`: kamida bitta taklif boshlang'ich narxning 99% idan past bo'lishi shart.
- `vat_anomaly`: QQS = 1, 3, 12, 12000 qiymatlari kiritish xatosi deb chiqariladi. `pair_same_odd_vat` faqat QQS
  summalari aynan teng bo'lganda `true` bo'ladi.
- `price_clustering`: CV va RD QQS bilan hisoblanadi.
- `captured_customer`: lot summasi >= 50 mln so'm bo'lishi shart.

**Metodologiya.**
- `metrics.journalist` qo'shildi:
  `{label, positives, lots, score:{auc, recall_at_5pct, recall_at_25pct, positives_in_watch, positives_in_queue},
  baseline_le2_bidders:{auc, recall_at_5pct, recall_at_25pct}}`.
- Bu "zaif yorliq" deb belgilangan.

**Maxfiylik.**
- Taxallus tuzi muhit o'zgaruvchisidan yoki `app/data/.mask_salt` faylidan olinadi. Fayl birinchi ishga tushishda
  tasodifiy yaratiladi va repoga qo'shilmaydi, shuning uchun taxalluslar o'zgardi.
- Yakka tadbirkorlarning firma kaliti `P:YTT-xxxxxx` ko'rinishida. STIR/JShShIR hech qaysi chiqishda va qidiruvda yo'q.
- `firm_id` ham tuzlangan.
- `bids.parquet` dan `orig_firm` olib tashlandi.
- PDF'da "Prototip · xavf signali, ayblov emas" qatori qo'shildi.

### 13. Reestr: g'olib va zahira bog'lanishi (v2.8)

**Manba.** `research/registry_test`. Ma'lumot faqat **orginfo.uz** ochiq sahifalaridan olingan, sana 2026-12-02;
registr.stat.uz ishlatilmagan.
- Tekshirilgan: 208 ta lot (jurnalist holatlari va moslangan nazorat). Ular hozircha shartnomadan oldingi oynada emas.
- Bu reestrning hozirgi holati. Rahbar va ta'sischi ma'lumoti ~2025 yil o'rtasiga tegishli, shuning uchun tarixiy lot
  uchun bu qat'iy "oldingi" ma'lumot emas.

```ts
interface RegistryFirm { label: string; name: string | null; stir: string; reg_date: string | null;
                         status: string | null; address: string | null; oked: string | null }
interface Registry {
  source: string;                    // "orginfo.uz (ochiq sahifa), 2026-12-02"
  checked_at: string;
  management_data_as_of: string | null;
  note: string;
  winner: RegistryFirm;              // faqat yuridik shaxslar; shaxs ismlari HECH QACHON yo'q
  reserve: RegistryFirm;
  matches: { field: "same_founder" | "same_director" | "cross_role" | "founder_chain" | "same_address_house" |
                    "same_address_exact" | "same_phone" | "same_email" | "reg_within_30d" | "new_winner";
             match: boolean; detail_uz: string; link: boolean }[];   // link = bog'lanish belgisi (kontekst emas)
}
// LotDetail.registry: Registry | null   — ikkala rolda (faktlar). Reestr tekshirilmagan lotlarda null.
```

**Yangi signal `registry_link`.**
- Oila: boglanish. Og'irlik: 30. Guruh: "reestr". VM-653: №8, №21. Kim ko'radi: ikkalasi (fakt sifatida); ball
  faqat inspektorga.
- Evidence: `{source, checked_at, management_data_as_of, matches:[{field, detail_uz}]}`.
- Reestr tekshirilmagan lotlarda karta `fired: null` va "Reestr bu lot uchun hali tekshirilmagan" matni bilan
  chiqadi.

**Metodologiya.** `metrics.journalist` ga qo'shildi:
- `score_without_registry` va `population_note`;
- `case_control_registry`:
  `{cases, controls, registry_any_link:{auc, sensitivity, false_positive_rate}, score_without_registry:{auc},
  score_with_registry:{auc}, baseline_le2_bidders:{auc, note}}`.

### 14. Agent jurnali: NeoTech "jurnalist usuli" agenti (v2.9)

**Manba.** NeoTech tomonida e'lon qilinadigan ikki ochiq JSON (`agent-feed` shoxchasi): `agent_feed.json`
(`{meta, events[]}`) va `agent_cases.json` (`{meta, cases[]}`). Agent **qayta o'ynatish** rejimida ishlaydi
(keshdagi lotlar, saytlarga jonli yuklama yo'q). Kredit: "Risk AI agent: NeoTech".
- Backend (`app/api/agent_feed.py`) ikkalasini ishga tushishda va har 5 daqiqada fon oqimida yuklaydi (timeout 8 s).
  Natija xotirada va `app/data/agent/*.json` da saqlanadi; tarmoq bo'lmasa shu (repodagi) nusxalar ishlatiladi.
  `RISK_AGENT_OFFLINE=1` — faqat repodagi nusxa; `RISK_AGENT_FEED_URL` / `RISK_AGENT_CASES_URL` — manzilni almashtirish.
- **Maxfiylik.** Shaxs ismi (… o'g'li / qizi / -ovich / -ovna) yoki JShShIR ga o'xshagan maydon olib tashlanadi;
  yakka tadbirkor faqat `YTT-xxxxxx`; jismoniy shaxs STIR i (4–6 bilan boshlanadigan 9 xona) va unga havola chiqmaydi.
  Hisob `meta.privacy = {dropped_fields, aliased_names}`.
- Ikkala endpoint faqat inspektor uchun: `role=commission` -> **403**.

| Metod | Yo'l | Javob |
|---|---|---|
| GET | `/api/agent/feed?role=` | `AgentFeed` (hodisalar eng yangisi birinchi) |
| GET | `/api/agent/cases?role=` | `AgentCases` |

```ts
type AgentStep = "watch" | "read" | "lookup" | "compare" | "score" | "queue";
interface AgentEvent { seq: number;            // agent yozgan tartib (replay shu bo'yicha)
                       ts: string; run_id: string; lot: string | null; step: AgentStep;
                       status: "ok" | "skipped" | "error"; message_uz: string | null; details: Record<string, unknown>;
                       mode: string }
interface AgentFeed {
  meta: { generated_at: string; mode: string; run_id: string; credit: string; note?: string;
          privacy: { dropped_fields: number; aliased_names: number } };
  mode: "replay" | string;                      // "replay" -> sarlavha "qayta o'ynatish rejimi"
  source: "live" | "cache" | "bundled";         // live = shu 5 daqiqalik yuklash, bundled = repodagi nusxa
  fetched_at: string | null; error: string | null; refresh_s: number;
  summary: { lots_checked: number; links_found: number; recommended: number; queued: number };
  known_lots: string[];                         // bizning ma'lumotda bor lotlar (/lot/:id ochiladi)
  events: AgentEvent[];
}
interface AgentCase {                           // NeoTech maydonlari + quyidagilar
  lot_id: string; trade_id: number; title: string; customer: string; amount_som: number;
  status: "agent_recommended" | "agent_watch";
  registry_status: "evaluated" | "registry_not_fetched" | "no_reserve" | string;
  winner_stir: string | null; reserve_stir: string | null;
  evidence_uz: string[]; checks_uz: string[]; vm653: string[]; source_urls: string[]; processed_at: string;
  signals: { code: string; family: string; weight: number; text_uz: string | null; check_uz: string | null;
             vm653: string; our_code: string | null; our_label: string | null; our_weight: number | null }[];
  score: number;            // BIZNING qoida (0-100), faqat mos kelgan kodlar bo'yicha
  score_raw: number;        // S: guruhda eng katta og'irlik + qolganlarining 25% i
  agent_score: number;      // NeoTech agent balli (o'z shkalasi)
  agent_score_raw: number;
  our_codes: string[]; unmapped_codes: string[];
  registry_link: boolean;   // reestr TEKSHIRILGAN va bog'lanish topilgan
  registry_note_uz: string | null;   // "reestr hali tekshirilmagan" (registry_not_fetched), no_reserve izohi
  registry_text_uz: string | null;   // "manba: agent (orginfo.uz, <processed_at>)"
  registry_hits_uz: string[];        // ["bir manzil (uy)", ...]
  in_our_data: boolean; our_lot_score: number | null; lot_url: string | null;
  lot_score: number;        // §15: navbat va lot sahifasidagi ball (bitta qoida); bizda yo'q lot uchun = score
}
interface AgentCases { meta: AgentFeed["meta"]; mode: string; source: string; fetched_at: string | null;
                       score_rule: string; cases: AgentCase[] }
```

**Kodlar moslashuvi (ball uchun).** `registry_*` (same_address_house, same_founder, same_director, cross_role,
founder_chain, same_phone, same_email) -> `registry_link` (30, boglanish); `fast_submissions` -> `near_simultaneous`;
`low_comp_no_drop` -> `low_comp_no_drop`; `cover_pair` -> `always_loser_pair`; `perennial_runner_up` ->
`perennial_runner_up`; `commission_concentration` -> `nt_commission_concentration`. Mos kelmagan kodlar
(masalan `drop_below_expected`) ballga kirmaydi, faqat matn. Ball formulasi `pipeline/common.aggregate_raw` bilan bir xil.
`registry_link` faqat `registry_status = "evaluated"` bo'lganda qo'shiladi.

**Navbatga qo'shish (`GET /api/queue`, faqat `role=inspector`).**
- Agent tekshirgan lot (yoki uning paketi) navbatda bo'lsa — qator **boyitiladi**, takrorlanmaydi:
  `agent: AgentMeta` qo'shiladi; reestr tekshirilgan va bog'lanish topilgan bo'lsa birinchi chip
  `{code:"registry_link", family:"boglanish", label, text:"manba: agent (orginfo.uz, <processed_at>)", detail_uz}`
  va `score` = bizning qoida bo'yicha (o'z kodlari + registry_link), agar kattaroq bo'lsa.
  `registry_not_fetched` / `no_reserve` -> signal qo'shilmaydi, faqat `agent.registry_note_uz`.
- Navbatda yo'q `status = "agent_recommended"` holatlar `source: "agent"` bilan qo'shiladi: lot bizda bo'lsa bizning
  ma'lumotdan (`queue_item`), signallar = bizning kodlar + agentning mos kodlari, `score` shular bo'yicha. Ochiq
  qatorlardan keyin, qaror qilinganlardan oldin turadi; `region`/`sector`/`family` filtrlariga bo'ysunadi,
  `from_commission=1` da qo'shilmaydi. N (limit) ga qo'shimcha.
- `role=commission`: agent qatorlari, `agent` maydoni va registry signallari **hech qachon** qaytarilmaydi.
- ~~`overview.queue_top`, `kpis.queue_size` va `/api/map/events` o'zgarmagan~~ — v2.10 dan ular ham agent
  qatorlarini o'z ichiga oladi (§15).

```ts
interface AgentMeta { status: "agent_recommended" | "agent_watch"; agent_score: number; registry_status: string;
                      registry_note_uz: string | null; processed_at: string; mode: string; credit: string }
interface QueueItem { /* ...v2 */ source?: "agent"; agent?: AgentMeta }
interface SignalChip { /* ...v1 */ text?: string; detail_uz?: string }
```

### 15. Integratsiya: agent qatorlari hamma joyda bir xil, xarita hodisalari, lot sahifasi (v2.10)

**Bitta navbat manbai.** `main.merged_queue(role, …)` = `build_queue` + `agent_feed.merge_queue` (faqat inspektor).
U `/api/queue`, `/api/overview` va `/api/map/events` da ishlatiladi, shuning uchun:
- `overview.kpis.queue_size` = `/navbat` dagi qatorlar soni (agent qatorlari ham, filtrsiz);
- `overview.queue_top` = shu ro'yxatning birinchi 5 tasi (boyitilgan qatorlarda `agent` maydoni bor);
- `overview.regions[].queue_count` va `map.regions[].queue_cases` agent qatorlarini ham sanaydi (viloyati bo'lsa).
- Kesh kalitlari agent ma'lumoti versiyasini o'z ichiga oladi (agent yangilansa javoblar qayta hisoblanadi).
- Komissiya: o'zgarish yo'q — agent qatorlari, `agent` maydoni va reestr signallari hech qachon qaytarilmaydi.

**Bitta ball qoidasi (navbat = lot sahifasi).** `agent_feed.extra_codes(case)`:
`status = "agent_recommended"` -> agentning barcha mos kodlari; `agent_watch` -> faqat tekshirilgan
(`registry_status = "evaluated"`) `registry_link`. Ball = `our_score(bizning kodlar ∪ extra_codes)`
(`pipeline/common.aggregate_raw`, 100·(1−e^(−S/20))); navbat qatori va lot sahifasi `max(bizning ball, shu ball)`.

**GET `/api/map/events?role=inspector&masked=`** (`role=commission` → 403). Bosh sahifa xaritasidagi har bir vizual:

```ts
interface MapEvents {
  data_as_of: string; today: string;
  window_days: number; window_from: string; window_lots: number;   // faol shartnoma oynasi (meta.contract_window_days)
  fill_days: number;      // 90: rang davri
  low_comp_max: number;   // 2: "past raqobat" = <= 2 ishtirokchi
  regions: { code: string; name: string;
             lots_90d: number; low_comp_90d: number; low_comp_share: number | null;   // viloyat rangi
             window_lots: number; window_low_comp: number; window_signal_lots: number;
             queue_cases: number;   // bugungi navbatdagi holatlar (agent qatorlari ham)
             rings: number }[];     // shu viloyatda yutgan shubhali guruhlar
  arcs: { group_id: string; kind: string; n_firms: number; group_lots: number;
          from: string; to: string;           // vaqt bo'yicha: guruh avval `from` da, keyin `to` da yutgan
          lots: number; amount_som: number; direction: "time" | "none";
          first_from: string | null; first_to: string | null; firms_both: number; top_firms: string[] }[];
  pulses: { lot_id: string; region: string | null; score: number | null; from_commission: boolean;
            case_size: number; status: string | null; title: string;
            source: "risk" | "agent";   // "agent" = agent qo'shgan qator; viloyati null bo'lgan agent qatorlari chiqarilmaydi
            agent: boolean }[];         // agent tekshirgan (qo'shilgan yoki boyitilgan)
  queue_total: number;    // = kpis.queue_size (viloyatsiz agent qatorlari ham)
  days: { date: string; protocols: number; signals: number; unknown_region: number;
          regions: Record<string, [number, number]> }[];   // [yangi bayonnomalar, ulardan signalli]
  sources: Record<string, string>;
}
```

**LotDetail (`GET /api/lots/{lot_id}?role=inspector`) — agent boyitgan lot.** Lot agent holatlarida bo'lsa:
- `signals[family][code]` — `extra_codes` dagi, bizda yonmagan kodlar kartasi `fired: true`, `applicable: true`,
  `explanation` ("Reestr (agent, orginfo.uz, <sana>): …" yoki "Agent: <text_uz>"), `evidence: {source:"agent"}`,
  `source_agent: "Risk AI agent: NeoTech"`, `check_uz` — agentning tekshiruv matni. `top_reasons` shu kartalar bilan
  qayta tuziladi (reestr bog'lanishi og'irligi 30 — birinchi).
- `score`, `score_raw` — navbatdagi bilan bir xil (yuqoridagi qoida); `score_ours` — agentsiz bizning ball.
- `registry` — bizda reestr bo'lmasa va agent reestrni tekshirgan bo'lsa agentning solishtiruvidan:
  `{source: "Agent: orginfo.uz (ochiq sahifa)", checked_at, by_agent: true, note, winner, reserve, matches[]}`
  (`winner/reserve.name` — bizning takliflardan, bo'lmasa `null`; shaxs ismi yo'q, faqat moslik belgilari).
- `registry_evaluated_at: string | null` — agent reestrni solishtirgan vaqt (`registry_status = "evaluated"` bo'lsa).
- `agent: LotAgent`.
- `role=commission`: bu maydonlarning hech biri yo'q (o'zgarishsiz qo'riqlash).

```ts
interface LotAgent extends AgentMeta {
  score: number; score_raw: number;          // agent kodlari bo'yicha bizning qoida
  our_codes: string[];
  counted_codes: string[];                   // ballga kirgan kodlar (extra_codes)
  signals: { code: string; family: string | null; text_uz: string | null; check_uz: string | null; vm653: string | null;
             our_code: string | null; our_label: string | null; our_weight: number | null }[];
  evidence_uz: string[]; checks_uz: string[]; source_urls: string[];
  registry_link: boolean; registry_hits_uz: string[]; registry_text_uz: string | null;
  registry_evaluated_at: string | null;
  winner_stir: string | null; reserve_stir: string | null;   // demo=1 PDF da null
  in_our_data: boolean;
}
```

**Faqat agent topgan lot** (bizning `lots.parquet` da yo'q, `agent_cases` da bor): `GET /api/lots/{lot_id}?role=inspector`
404 emas, `{agent_only: true, lot_id, trade_id, title, customer, region, region_name, sector, amount_som, n_participants,
protocol_date, has_protocol, batch_size, batch_lot_ids, winner_stir, reserve_stir, evidence_uz, checks_uz, vm653,
source_urls, score, score_raw, lot_url, processed_at, registry_evaluated_at, agent: LotAgent, disclaimer, credit}`.
Frontend `/lot/:id` uni "Agent topgan lot" ko'rinishida chizadi. `role=commission` → 404; `report.pdf` → 404.

**Demo niqobi** (`localStorage["risk.demoMask"]="1"`, frontend): yetkazib beruvchi nomlari "Firma A/B…", 9 xonali
STIR lar "•••" (agent dalillari, manba havolalari, reestr kartasi); PDF uchun `report.pdf?demo=1`.


## v2.4 — lot dalil kartasi, 3 ta qaror, juftlik Tarmog'i (2026-12-04)

**Qaror turlari.** `POST /api/lots/{lot_id}/decision` endi uch qarorni qabul qiladi:
`"investigate"` (Tekshiruvga yuborish) · `"info_request"` (Qo'shimcha ma'lumot so'rash) · `"dismiss"` (Yopish).
Sabab hammasida majburiy (≥10 belgi, aks holda 422). `info_request` holati (`status` / `case_status` /
`status_decision` = `"info_request"`) ish ochiq qoladi: navbatda ochiq holatlar qatorida turadi, nishon "Ma'lumot so'raldi".
Jurnalda (`audit[]`, `timeline`) `action: "info_request"`, matn "Inspektor: qo'shimcha ma'lumot so'raldi".

**`LotDetail.points` ga qo'shildi** (faqat inspektor, `api/points.py`):
```ts
compared: { n: 2; n_participants: number | null; text: "2 firma solishtirildi: g'olib va 2-o'rindagi firma" };
frequency: { n_firms: number; as_of: string | null;               // bizdagi reestr firmalari (data/registry.parquet STIR lari)
             cross_role: "winner_director" | "reserve_director" | "both" | null;
             items: { field: "same_address_house" | "same_phone" | "same_email"; n: number; n_firms: number;
                      shared: boolean;                              // n >= 3
                      text: string;                                 // "bu manzil bizdagi 344 firmaning 2 tasida bor"
                      note: string | null }[] } | null;             // n >= 3: "biznes markaz / umumiy buxgalter bo'lishi mumkin"
registry_as_of: string | null;       // reestr olingan sana (orginfo)
protocol_date: string | null;        // tender (bayonnoma) sanasi: reestr shu sana uchun tasdiqlanmagan
next_step: { group: "A" | "B" | "C" | "D"; text: string } | null;   // eng kuchli mos guruh bo'yicha (A > B > C > D)
net_pair: { a: string; b: string; url: "/tarmoq?pair=<a>,<b>" } | null;  // graf tugun idlari: s:<STIR> (YTT: s:YTT-xxxxxx)
```
Chastota `app/data/registry_freq.json` dan (`python -m app.pipeline.registry_freq`): faqat sonlar, xom manzil, telefon,
email yoki xesh chiqmaydi. Moslik qoidasi reestr testi bilan bir xil (telefon/email xeshlangan, manzil normallashgan).

**`GET /api/network/pair?a=&b=&role=inspector&mask=1&per_node=6`** — juftlik markazidagi graf: ikki firma va har birining
eng kuchli yetkazib beruvchi/buyurtmachi qo'shnilari. Javob `/api/network/ego` bilan bir xil shaklda, qo'shimcha
`pair: [a, b]`. Reestr qirralarida endi `as_of` (reestr sanasi), `source_name` (`"orginfo"` | `"agent"`) va
`cross_dir` (`source` = g'olib: `"winner_director"` — g'olib rahbari 2-o'rindagi firmaning ta'sischisi) bor.
Frontend aniq jumla quradi: "A rahbari = B ta'sischisi · orginfo, 02.12.2026"; boshqa qirralar kulrang uzuq, "kontekst".

**Maskalash javob vaqtida.** `is_individual` (pipeline/common.py) endi `ЧП`, `YaTT`/`YATT` bilan boshlanadigan nomlarni
ham yakka tadbirkor deb biladi. Parquet fayllar oldindan tayyorlangani uchun API ishga tushishda `*_masked` ustunlarini
qayta tekshiradi (lots, deals, bids, pairs, group_edges, signal matnlari) va `/api/risks`, lotdagi `registry` blokida
ham YTT taxallusini qo'yadi (demo niqobidan qat'i nazar).

**`/api/risks` summary**: `data_as_of` (YYYY-MM-DD, `meta.json`) — bosh sahifadagi "… gacha yig'ilgan ma'lumot · qayta
o'ynatish rejimi" qatori uchun. `ledger.combined` = `{case_share: 0.375, control_share: 0.063}`.
