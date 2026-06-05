import { Platform, Text as NativeText } from "react-native";

import { typography } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { TABULAR } from "./Text.tsx";

const SIZES = {
  sm: { fontSize: 13.5, lineHeight: 18 },
  md: { fontSize: 15, lineHeight: 20 },
  lg: { fontSize: typography.amount.size, lineHeight: typography.amount.lineHeight },
} as const;

export type MoneyKind = "neutral" | "income" | "expense" | "transfer";

export interface MoneyProps {
  amount: string;
  kind?: MoneyKind;
  size?: keyof typeof SIZES;
  accessibilityLabel?: string;
  testID?: string;
}

export function Money({ amount, kind = "neutral", size = "md", accessibilityLabel, testID }: MoneyProps) {
  const t = useTheme();
  return (
    <NativeText
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel && Platform.OS === "web" ? "image" : undefined}
      style={{
        ...SIZES[size],
        ...TABULAR,
        color: kind === "neutral" ? t.text : t[kind],
        fontFamily: size === "lg" ? t.fonts?.display : t.fonts?.semibold,
      }}
    >
      {amount}
    </NativeText>
  );
}
