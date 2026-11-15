import type { ReactNode } from "react";
import { Text as NativeText, type TextStyle } from "react-native";

import type { Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";

const VARIANTS = {
  body: { fontSize: 15, lineHeight: 22, face: "body" },
  small: { fontSize: 13.5, lineHeight: 21, face: "body" },
  note: { fontSize: 13, face: "body" },
  caption: { fontSize: 12, face: "body" },
  title: { fontSize: 15, fontWeight: "600", face: "semibold" },
  kicker: { fontSize: 12, textTransform: "uppercase", letterSpacing: 1.2, face: "bold" },
} as const;

export type TextVariant = keyof typeof VARIANTS;
export type TextTone = "default" | "muted" | "accent" | "danger" | "onAccent" | "onDanger";

export interface TextProps {
  children?: ReactNode;
  variant?: TextVariant;
  tone?: TextTone;
  align?: "left" | "center" | "right";
  lines?: number;
  tabular?: boolean;
  testID?: string;
}

export const TABULAR: TextStyle = { fontVariant: ["lining-nums", "tabular-nums"] };

export function textStyle(t: Theme, variant: TextVariant, color: string): TextStyle {
  const { face, ...type } = VARIANTS[variant];
  return { ...type, color, fontFamily: t.fonts?.[face] };
}

function inkOf(t: Theme, tone: TextTone): string {
  switch (tone) {
    case "muted":
      return t.muted;
    case "accent":
      return t.accent[700];
    case "danger":
      return t.danger;
    case "onAccent":
      return t.accentFg;
    case "onDanger":
      return t.dangerFg;
    default:
      return t.text;
  }
}

export function Text({ children, variant = "body", tone = "default", align, lines, tabular = false, testID }: TextProps) {
  const t = useTheme();
  return (
    <NativeText
      testID={testID}
      numberOfLines={lines}
      style={[textStyle(t, variant, inkOf(t, tone)), align ? { textAlign: align } : null, tabular ? TABULAR : null]}
    >
      {children}
    </NativeText>
  );
}
