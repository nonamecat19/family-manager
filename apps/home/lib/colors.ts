import { HomeError } from "./errors.ts";

export const PRESET_COLORS = [
  { key: "color.white", hex: "#FFFFFF" },
  { key: "color.red", hex: "#FF0000" },
  { key: "color.violet", hex: "#8A2BE2" },
  { key: "color.lightBlue", hex: "#80D8FF" },
  { key: "color.blue", hex: "#0000FF" },
] as const;

export const HUE_STOPS = ["#FF0000", "#FFFF00", "#00FF00", "#00FFFF", "#0000FF", "#FF00FF", "#FF0000"] as const;
export const PICKER_WHITE = "#FFFFFF";
export const PICKER_BLACK = "#000000";

export function normalizeColor(value: string): string {
  const hex = value.trim().replace(/^#/, "").toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(hex)) throw new HomeError("error.color");
  return `#${hex}`;
}

export function hsvToHex(hue: number, saturation: number, value: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, saturation));
  const v = Math.max(0, Math.min(1, value));
  const chroma = v * s;
  const second = chroma * (1 - Math.abs((h / 60) % 2 - 1));
  const match = h < 60 ? [chroma, second, 0] : h < 120 ? [second, chroma, 0] : h < 180 ? [0, chroma, second] : h < 240 ? [0, second, chroma] : h < 300 ? [second, 0, chroma] : [chroma, 0, second];
  const offset = v - chroma;
  return `#${match.map((component) => Math.round((component + offset) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export function hexToHsv(color: string): { hue: number; saturation: number; value: number } {
  const hex = normalizeColor(color).slice(1);
  const red = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const green = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const blue = Number.parseInt(hex.slice(4, 6), 16) / 255;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const delta = maximum - minimum;
  let hue = 0;
  if (delta > 0) {
    if (maximum === red) hue = ((green - blue) / delta) % 6;
    else if (maximum === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
  }
  return { hue: (hue * 60 + 360) % 360, saturation: maximum === 0 ? 0 : delta / maximum, value: maximum };
}
