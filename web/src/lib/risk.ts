import { useEffect, useState } from "react";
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

/** Map regions keep a navy base with a subtle risk tint; markers use the vivid tokens. */
const token = (name: string, fallback: string) => typeof document === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const trafficStops = (): [number,string][] => [[0,token("--risk-low","#22C55E")],[0.5,token("--risk-med","#F7F700")],[1,token("--risk-high","#F61718")]];
export const trafficColor = (t: number) => ramp(trafficStops(),t);
export const mapColor = (t: number) => { const base=hex(token("--map-neutral","#162947")); const tint=hex(token("--map-tint","#0b4aa8")); const a=.03+Math.max(0,Math.min(1,t))*.17; return toHex([0,1,2].map(i=>base[i]*(1-a)+tint[i]*a) as RGB); };
export const trafficWall = (t:number) => toHex(hex(mapColor(t)).map(v=>v*.68) as RGB);
export const wallColor = trafficWall;

export const RISK = { teal: "#22C55E", amber: "#F7F700", coral: "#F61718" };

export const FAMILY: Record<Family, { label: string; color: string; soft: string; ink: string }> = {
  narx: { get label() { return getLang() === "ru" ? "Цена" : "Narx"; }, color: "#ffb020", soft: "rgba(255,176,32,.14)", ink: "#ffd081" },
  ishtirok: { get label() { return getLang() === "ru" ? "Участие" : "Ishtirok"; }, color: "#4d8dff", soft: "rgba(77,141,255,.15)", ink: "#a9c8ff" },
  vaqt: { get label() { return getLang() === "ru" ? "Время" : "Vaqt"; }, color: "#b18aff", soft: "rgba(177,138,255,.14)", ink: "#d2baff" },
  boglanish: { get label() { return getLang() === "ru" ? "Связи" : "Bog‘liqlik"; }, color: "#39d98a", soft: "rgba(57,217,138,.14)", ink: "#83efb6" },
};

export const FAMILIES: Family[] = ["narx", "ishtirok", "vaqt", "boglanish"];

/** Re-render on theme switch: map colours are read from CSS tokens at render time. */
export function useThemeTick() {
  const [t, setT] = useState(0);
  useEffect(() => {
    const on = () => setT((x) => x + 1);
    window.addEventListener("risk-theme-change", on);
    return () => window.removeEventListener("risk-theme-change", on);
  }, []);
  return t;
}
