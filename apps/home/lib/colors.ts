import { HomeError } from "./errors.ts";

export const PRESET_COLORS = [
  { key: "color.white", hex: "#FFFFFF" },
  { key: "color.red", hex: "#FF0000" },
  { key: "color.violet", hex: "#8A2BE2" },
  { key: "color.lightBlue", hex: "#80D8FF" },
  { key: "color.blue", hex: "#0000FF" },
] as const;

export const PICKER_WHITE = "#FFFFFF";

export function normalizeColor(value: string): string {
  const hex = value.trim().replace(/^#/, "").toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(hex)) throw new HomeError("error.color");
  return `#${hex}`;
}
