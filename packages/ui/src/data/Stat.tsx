import { Children, isValidElement, type ReactNode } from "react";
import { Text, View } from "react-native";

import type { Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { FitText } from "./FitText.tsx";

export type StatTone = "accent" | "default" | "income" | "expense";

export interface StatProps {
  value: string;
  label: string;
  tone?: StatTone;
  testID?: string;
}

const VALUE_SIZE = 24;

function inkOf(t: Theme, tone: StatTone): string {
  if (tone === "default") return t.text;
  if (tone === "income") return t.income;
  if (tone === "expense") return t.expense;
  return t.accent[700];
}

export function Stat({ value, label, tone = "accent", testID }: StatProps) {
  const t = useTheme();
  return (
    <View
      testID={testID}
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 0,
        minWidth: 0,
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 15,
        backgroundColor: t.neutral[100],
      }}
    >
      <FitText size={VALUE_SIZE} font={{ color: inkOf(t, tone), fontFamily: t.fonts?.display }}>
        {value}
      </FitText>
      <Text style={{ marginTop: 3, color: t.muted, fontSize: 12, fontFamily: t.fonts?.bold }}>{label}</Text>
    </View>
  );
}

export interface StatGroupProps {
  children: ReactNode;
  testID?: string;
}

const TILE_MIN_WIDTH = 88;
const TILE_GAP = 10;

export function StatGroup({ children, testID }: StatGroupProps) {
  return (
    <View testID={testID} style={{ flexDirection: "row", flexWrap: "wrap", gap: TILE_GAP }}>
      {Children.toArray(children).map((child, index) => (
        <View key={isValidElement(child) ? child.key : index} style={{ flexGrow: 1, flexShrink: 1, flexBasis: TILE_MIN_WIDTH, flexDirection: "row" }}>
          {child}
        </View>
      ))}
    </View>
  );
}

export function StatTile(props: StatProps) {
  return <Stat {...props} />;
}
