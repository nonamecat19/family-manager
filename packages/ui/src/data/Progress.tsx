import { View } from "react-native";

import type { Theme } from "@fm/theme";

import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";

export type ProgressTone = "accent" | "income" | "expense" | "danger";

export interface ProgressProps {
  label: string;
  value: number;
  max?: number;
  valueText?: string;
  tone?: ProgressTone;
  testID?: string;
}

function fillOf(t: Theme, tone: ProgressTone): string {
  if (tone === "income") return t.income;
  if (tone === "expense") return t.expense;
  if (tone === "danger") return t.danger;
  return t.accent[700];
}

export function Progress({ label, value, max = 1, valueText, tone = "accent", testID }: ProgressProps) {
  const t = useTheme();
  const limit = max > 0 ? max : 1;
  const now = Math.min(Math.max(value, 0), limit);
  const share = `${(now / limit) * 100}%` as const;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 12 }}>
        <View style={{ flexShrink: 1 }}>
          <Text variant="note">{label}</Text>
        </View>
        {valueText ? (
          <Text variant="note" tone="muted" tabular>
            {valueText}
          </Text>
        ) : null}
      </View>
      <View
        testID={testID}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={now}
        aria-valuetext={valueText}
        style={{ height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: t.neutral[300] }}
      >
        <View style={{ width: share, height: "100%", borderRadius: 3, backgroundColor: fillOf(t, tone) }} />
      </View>
    </View>
  );
}
