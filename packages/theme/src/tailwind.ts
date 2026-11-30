import { accent, accent2, neutral } from "./palette.ts";
import { colors, elevation, fontFaces, surfaceRadius, typography } from "./roles.ts";
import { radius, spacing } from "./tokens.ts";

const px = (value: number) => `${value}px`;

const pxValues = (scale: Record<string, number>) =>
  Object.fromEntries(Object.entries(scale).map(([key, value]) => [key, px(value)]));

// fine numeric scale, key n -> n * 4px, 1px resolution from 1px to 128px.
// gap/padding/margin brackets should use this instead of arbitrary [Npx] values.
function fineSpacing() {
  const scale: Record<string, string> = {};
  for (let value = 1; value <= 128; value += 1) {
    scale[String(value / 4)] = px(value);
  }
  return scale;
}

// the ×1.4 "roomy" variant seen in a few compact/expanded layouts — not on the 1px grain above.
const roomySpacing = {
  "0.7": "2.8px",
  "1.4": "5.6px",
  "2.1": "8.4px",
  "2.8": "11.2px",
  "4.2": "16.8px",
  "5.6": "22.4px",
};

// fine numeric scale, key = px value, 0.5px resolution from 1px to 96px.
// text-[Npx] brackets should use this instead of arbitrary values.
function fineFontSize() {
  const scale: Record<string, string> = {};
  for (let halfPx = 2; halfPx <= 192; halfPx += 1) {
    const value = halfPx / 2;
    scale[String(value)] = px(value);
  }
  return scale;
}

const namedFontSize = () =>
  Object.fromEntries(
    Object.entries(typography).map(([role, type]) => [role, [px(type.size), { lineHeight: px(type.lineHeight) }]]),
  );

const shadow = (level: { offsetY: number; blur: number; color: string }) =>
  `0 ${px(level.offsetY)} ${px(level.blur)} ${level.color}`;

const primary = () => ({ DEFAULT: colors.primary, fg: colors.primaryFg, muted: colors.primaryMuted });

const grounds = () => ({
  bg: colors.bg,
  surface: colors.surface,
  border: colors.border,
});

const inks = () => ({
  fg: colors.fg,
  muted: colors.muted,
  "bg-dark": colors.bgDark,
  "surface-dark": colors.surfaceDark,
  "border-dark": colors.borderDark,
  "fg-dark": colors.fgDark,
  "muted-dark": colors.mutedDark,
});

export function tailwindPreset() {
  return {
    theme: {
      extend: {
        colors: {
          primary: primary(),
          income: colors.income,
          expense: colors.expense,
          transfer: colors.transfer,
          ...grounds(),
          ...inks(),
        },
        spacing: { ...pxValues(spacing), ...fineSpacing(), ...roomySpacing },
        borderRadius: pxValues(radius),
        fontSize: { ...namedFontSize(), ...fineFontSize() },
      },
    },
  };
}

export function organicPreset() {
  return {
    theme: {
      extend: {
        colors: {
          neutral: { ...neutral },
          accent: { ...accent, DEFAULT: colors.primary },
          accent2: { ...accent2 },
          primary: primary(),
          ...grounds(),
          divider: colors.divider,
          scrim: colors.scrim,
          launcher: colors.launcher,
          ...inks(),
          expense: colors.expense,
          error: colors.danger,
        },
        borderRadius: {
          xl: px(surfaceRadius.sm),
          "2xl": px(surfaceRadius.md),
          "3xl": px(surfaceRadius.lg),
        },
        fontFamily: {
          cap: [fontFaces.display],
          fig: [fontFaces.body],
          "fig-med": [fontFaces.medium],
          "fig-semi": [fontFaces.semibold],
          "fig-bold": [fontFaces.bold],
          "fig-x": [fontFaces.heavy],
        },
        boxShadow: {
          card: shadow(elevation.card),
          fab: shadow(elevation.fab),
        },
      },
    },
  };
}

const namespaces: Record<string, string> = {
  colors: "color",
  spacing: "spacing",
  borderRadius: "radius",
  fontSize: "text",
  fontFamily: "font",
  boxShadow: "shadow",
};

const themeKey = (key: string) => key.replaceAll(".", "_");

function themeVariables(prefix: string, value: unknown): string[] {
  if (typeof value === "string") return [`${prefix}: ${value};`];
  if (Array.isArray(value)) {
    const [size, options] = value as [unknown, unknown];
    if (typeof options === "object" && options !== null && "lineHeight" in options) {
      return [`${prefix}: ${String(size)};`, `${prefix}--line-height: ${String(options.lineHeight)};`];
    }
    return [`${prefix}: ${value.map(String).join(", ")};`];
  }
  if (typeof value !== "object" || value === null) throw new Error(`unsupported theme value at ${prefix}`);
  return Object.entries(value).flatMap(([key, nested]) =>
    themeVariables(key === "DEFAULT" ? prefix : `${prefix}-${themeKey(key)}`, nested),
  );
}

export function renderTheme(preset: { theme: { extend: Record<string, unknown> } }): string {
  const lines = Object.entries(preset.theme.extend).flatMap(([group, values]) => {
    const namespace = namespaces[group];
    if (namespace === undefined) throw new Error(`no Tailwind 4 theme namespace for ${group}`);
    return themeVariables(`--${namespace}`, values);
  });
  return `@theme {\n${lines.map((line) => `  ${line}`).join("\n")}\n}\n`;
}

export const presetFiles = {
  "tailwind.theme.css": tailwindPreset,
  "organic.theme.css": organicPreset,
} as const;
