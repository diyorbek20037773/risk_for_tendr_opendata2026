import type { Family } from "../types";
import { getLang } from "./i18n";

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const toHex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

function ramp(stops: [number, string][], t: number): string {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    const [t0, c0] = stops[i - 1];
    if (x <= t1) {
      const k = (x - t0) / (t1 - t0 || 1);
      const a = hex(c0);
      const b = hex(c1);
      return toHex([0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k) as RGB);
    }
  }
  return stops[stops.length - 1][1];
}

/** Calm-to-warm map fill: pale teal → mint → soft yellow → amber → coral. */
const MAP_STOPS: [number, string][] = [
  [0, "#8fd0ec"],
  [0.2, "#84dccb"],
  [0.4, "#b3e3a2"],
  [0.58, "#f2d97c"],
  [0.78, "#f7a562"],
  [1, "#f1695a"],
];
export const mapColor = (t: number) => ramp(MAP_STOPS, t);

/** Darker tone of the same scale for the extruded side walls. */
const WALL_STOPS: [number, string][] = [
  [0, "#62a6c8"],
  [0.2, "#5db3a5"],
  [0.4, "#88b97a"],
  [0.58, "#cdb35a"],
  [0.78, "#d88445"],
  [1, "#cc4c40"],
];
export const wallColor = (t: number) => ramp(WALL_STOPS, t);

export const RISK = { teal: "#2bb3a8", amber: "#f2a33a", coral: "#ec5f4f" };

export const FAMILY: Record<Family, { label: string; color: string; soft: string; ink: string }> = {
  narx: { get label() { return getLang() === "ru" ? "Цена" : "Narx"; }, color: "#f2a52a", soft: "#fff3dc", ink: "#8a5300" },
  ishtirok: { get label() { return getLang() === "ru" ? "Участие" : "Ishtirok"; }, color: "#2f6bff", soft: "#e6eeff", ink: "#1d47b8" },
  vaqt: { get label() { return getLang() === "ru" ? "Время" : "Vaqt"; }, color: "#8b5cf6", soft: "#f0eaff", ink: "#5b34c4" },
  boglanish: { get label() { return getLang() === "ru" ? "Связи" : "Bog‘liqlik"; }, color: "#1fae74", soft: "#e2f7ee", ink: "#0f7a4f" },
};

export const FAMILIES: Family[] = ["narx", "ishtirok", "vaqt", "boglanish"];
