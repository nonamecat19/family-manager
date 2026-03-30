import type { AccentRamp, Ramp } from "./theme.ts";

export const neutral: Ramp = {
  100: "#f9f4ed",
  200: "#eee7db",
  300: "#dcd3c4",
  400: "#c0b6a5",
  500: "#a19786",
  600: "#82796a",
  700: "#645c50",
  800: "#474238",
  900: "#2e2b25",
};

export const accent: AccentRamp = {
  DEFAULT: "#c67139",
  100: "#fff2eb",
  200: "#ffe1d0",
  300: "#ffc6a5",
  400: "#f6a06b",
  500: "#d67f48",
  600: "#b2622d",
  700: "#8c491a",
  800: "#643312",
  900: "#402310",
};

export const accent2: AccentRamp = {
  DEFAULT: "#7a8a5e",
  100: "#f0fae1",
  200: "#e1eecc",
  300: "#ccdbb2",
  400: "#aebf92",
  500: "#8fa073",
  600: "#728157",
  700: "#56633f",
  800: "#3d472b",
  900: "#272e1b",
};

export const cream = "#f5ead8";
export const ink = "#201e1d";
export const white = "#ffffff";
export const brick = "#a5341f";
export const ochre = "#9a6b1f";
export const honey = "#deb362";
export const slate = "#3f5d6e";
export const coral = "#f08a73";
export const mist = "#a9c3d1";

export const charcoal = "#1a1a1a";
export const paper = "#f2f2f2";
export const graphite = "#6c6c6c";

export function alpha(hex: string, opacity: number): string {
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${channels.join(",")},${opacity})`;
}

export const STATE_LAYER = { hovered: 0.04, pressed: 0.08 } as const;
