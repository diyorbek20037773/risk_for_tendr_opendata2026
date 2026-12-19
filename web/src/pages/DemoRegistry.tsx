import { RegistryCompare } from "../components/lot/RegistryCompare";
import { GlassCard } from "../components/ui";
import type { Registry } from "../types";

/** SANDBOX ONLY: fully fictional firms to demonstrate RegistryCompare. Never linked from real lots. */
const SAMPLE: Registry = {
  source: "NAMUNA — to‘qima ma’lumot",
  checked_at: "2026-12-01",
  winner: { label: "G‘olib", name: "Firma A MCHJ", stir: "000000001", reg_date: "2023-03-14", status: "faol", address: "Namuna ko‘chasi, 1", oked: "00000" },
  reserve: { label: "Zahira", name: "Firma B MCHJ", stir: "000000002", reg_date: "2023-04-02", status: "faol", address: "Namuna ko‘chasi, 1", oked: "00000" },
  matches: [
    { field: "founder", match: true, detail_uz: "Namuna: ikkala firmada bir shaxs ta’sischi." },
    { field: "director", match: false },
    { field: "address", match: true, detail_uz: "Namuna: yuridik manzil bir xil." },
    { field: "phone", match: true, detail_uz: "Namuna: telefon raqami bir xil." },
    { field: "reg_period", match: true, detail_uz: "Namuna: 19 kun farq bilan ro‘yxatdan o‘tgan." },
  ],
};

export default function DemoRegistry() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <GlassCard className="flex flex-wrap items-center gap-3 border-2 !border-[#f2a33a] px-5 py-4">
        <span className="rounded-lg bg-[#f2a33a] px-3 py-1 font-display text-[18px] font-extrabold tracking-wide text-white">NAMUNA (to‘qima)</span>
        <p className="text-[14.5px] text-ink-2">Bu sahifadagi firmalar va ma’lumotlar to‘qima. Komponent ko‘rinishini namoyish qilish uchun; real lot yoki firma bilan bog‘liq emas.</p>
      </GlassCard>
      <RegistryCompare registry={SAMPLE} mode="inspector" />
      <RegistryCompare registry={SAMPLE} mode="facts" />
    </div>
  );
}
