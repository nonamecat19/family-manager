import type { ReactNode } from "react";
import { Text as NativeText } from "react-native";

import { useTheme } from "../theme.tsx";

const SIZES = {
  1: { fontSize: 27, lineHeight: 31 },
  2: { fontSize: 22, lineHeight: 26 },
  3: { fontSize: 18, lineHeight: 22 },
} as const;

export interface HeadingProps {
  children: ReactNode;
  level?: keyof typeof SIZES;
  lines?: number;
  testID?: string;
}

export function Heading({ children, level = 1, lines, testID }: HeadingProps) {
  const t = useTheme();
  return (
    <NativeText
      testID={testID}
      accessibilityRole="header"
      aria-level={level}
      numberOfLines={lines}
      style={{ ...SIZES[level], color: t.text, fontWeight: "500", fontFamily: t.fonts?.display ?? t.fonts?.medium }}
    >
      {children}
    </NativeText>
  );
}

export interface LabelProps {
  children: ReactNode;
  lines?: number;
  testID?: string;
}

export function Label({ children, lines, testID }: LabelProps) {
  const t = useTheme();
  const upper = t.labelCase !== "sentence";
  return (
    <NativeText
      testID={testID}
      numberOfLines={lines}
      style={{
        color: t.muted,
        fontSize: 12,
        fontFamily: t.fonts?.medium,
        textTransform: upper ? "uppercase" : "none",
        letterSpacing: upper ? 0.6 : 0,
      }}
    >
      {children}
    </NativeText>
  );
}
