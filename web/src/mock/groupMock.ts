// Offline fallback for /api/groups and /api/groups/{id}: a 6-firm refusal ring in Jizzax (masked names).
import type { GroupDetail, GroupSummary } from "../types";

const F = ["A", "B", "C", "D", "E", "F"].map((l, i) => ({ id: `F-MOCK${i}`, name: `YTT-${l}${(0x3a91 + i * 977).toString(16).toUpperCase()}` }));
const E: [number, number, number, boolean, boolean][] = [
  [5, 0, 3, false, true],
  [0, 1, 5, false, true],
  [1, 2, 4, false, true],
  [2, 3, 6, true, true],
  [3, 2, 8, true, true],
  [3, 4, 3, false, true],
  [4, 5, 2, false, true],
];
const TITLES = ["Ofis jihozlari", "Kompyuterlar", "Kanselyariya mollari", "Mebel jihozlari", "Ofis texnikasi", "Tozalash vositalari", "Xo‘jalik tovarlari", "Sarf materiallari"];

export function mockGroup(id: string): GroupDetail {
  let n = 0;
  const lots: GroupDetail["lots"] = [];
  const edges = E.map(([a, b, k, rec, cyc]) => {
    const ids: string[] = [];
    for (let i = 0; i < k; i++) {
      n++;
      const lot_id = `2${4 + (n % 3)}11001240${(1000 + n * 37).toString().padStart(4, "0")}`;
      ids.push(lot_id);
      const y = 2024 + (n % 3);
      lots.push({
        lot_id,
        date: `${y}-${String(((n * 5) % 12) + 1).padStart(2, "0")}-${String(((n * 7) % 27) + 1).padStart(2, "0")}T10:00:00`,
        title: TITLES[n % TITLES.length],
        customer: "Namuna buyurtmachi №1",
        region: "UZ-JI",
        region_name: "Jizzax",
        amount_som: 48_000_000 + ((n * 7919) % 900) * 1_000_000,
        from_name: F[a].name,
        to_name: F[b].name,
      });
    }
    return { from: F[a].id, to: F[b].id, from_name: F[a].name, to_name: F[b].name, lots: k, amount_som: 0, lot_ids: ids, reciprocal: rec, in_cycle: cyc };
  });
  edges.forEach((e) => (e.amount_som = lots.filter((l) => e.lot_ids.includes(l.lot_id)).reduce((s, l) => s + (l.amount_som ?? 0), 0)));
  const total = lots.reduce((s, l) => s + (l.amount_som ?? 0), 0);
  return {
    group_id: id,
    kind: "refusal",
    n_firms: F.length,
    firms: F.map((f) => ({ ...f, lots_out: edges.filter((e) => e.from === f.id).reduce((s, e) => s + e.lots, 0), lots_in: edges.filter((e) => e.to === f.id).reduce((s, e) => s + e.lots, 0) })),
    edges,
    cycles: [F.map((f) => f.name), [F[2].name, F[3].name]],
    total_amount_som: total,
    n_lots: lots.length,
    lots: lots.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "")),
    regions: ["UZ-JI"],
    explanation: `6 ta firma ${lots.length} ta lotni rad etish orqali bir-biriga uzatgan: 2 ta ikki tomonlama, 2 ta halqa.`,
    note: "Guruh butun davr bo‘yicha ta’riflovchi; lot balliga faqat oldingi ma’lumot ta’sir qiladi.",
    disclaimer: "Bu signal, ayblov emas. Yakuniy qarorni inson qabul qiladi.",
  };
}

export function mockGroups(): GroupSummary[] {
  const g = mockGroup("R01");
  return [
    { group_id: "R01", kind: "refusal", n_firms: 6, lots: g.n_lots, amount_som: g.total_amount_som, regions: ["UZ-JI"] },
    { group_id: "R02", kind: "refusal", n_firms: 4, lots: 11, amount_som: 3.89e9, regions: ["UZ-SU", "UZ-JI"] },
    { group_id: "R03", kind: "refusal", n_firms: 4, lots: 7, amount_som: 5.67e9, regions: ["UZ-SA"] },
    { group_id: "P01", kind: "always_loser", n_firms: 2, lots: 6, amount_som: 1.64e8, regions: ["UZ-QA"] },
    { group_id: "P03", kind: "always_loser", n_firms: 2, lots: 6, amount_som: 1.8e7, regions: ["UZ-NG"] },
  ];
}
