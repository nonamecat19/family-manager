import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useUiTranslate } from "../labels.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { joinParts, percentText } from "./series.ts";
import { ChartTooltip } from "./Tooltip.tsx";

export interface BudgetBarProps {
  label: string;
  spent: number;
  limit: number;
  valueText?: string;
  height?: number;
  testID?: string;
}

export interface BudgetState {
  ratio: number;
  over: boolean;
}

export function budgetState(spent: number, limit: number): BudgetState | null {
  if (limit <= 0) return null;
  const ratio = Math.max(spent, 0) / limit;
  return { ratio, over: ratio > 1 };
}

function OverMark({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" aria-hidden>
      <Path d="M12 3.5L22 20.5H2z" fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" />
      <Path d="M12 10v4.5M12 17.4v.1" stroke={color} strokeWidth={2.6} strokeLinecap="round" />
    </Svg>
  );
}

export function BudgetBar({ label, spent, limit, valueText, height = 6, testID }: BudgetBarProps) {
  const t = useTheme();
  const tr = useUiTranslate();
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const state = budgetState(spent, limit);
  const over = state?.over ?? false;
  const fraction = state ? Math.min(state.ratio, 1) : 0;
  const percent = state ? percentText(tr, state.ratio) : "";
  const status = over ? tr("ui.overBudget") : "";
  const amount = [valueText ?? "", percent].filter((part) => part !== "").join(" · ");
  const valueTextFull = joinParts([valueText ?? "", percent, status]);
  const shown = hovered || pinned;

  return (
    <View testID={testID} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: 12 }}>
        <View style={{ flexShrink: 1 }}>
          <Text variant="note" tone="muted">
            {label}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {over ? <OverMark color={t.danger} /> : null}
          {over ? (
            <Text variant="note" tone="danger">
              {status}
            </Text>
          ) : null}
          <Text variant="note" tone={over ? "danger" : "muted"} tabular>
            {amount}
          </Text>
        </View>
      </View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ zIndex: 1 }}>
        <View
          testID={testID ? `${testID}-bar` : undefined}
          accessible
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          aria-valuetext={valueTextFull}
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100), text: valueTextFull }}
          style={{ height, borderRadius: height / 2, overflow: "hidden", backgroundColor: t.neutral[300] }}
        >
          <View style={{ width: `${fraction * 100}%`, height: "100%", borderRadius: height / 2, backgroundColor: over ? t.danger : t.accent[700] }} />
        </View>
        <Pressable
          aria-hidden
          accessible={false}
          focusable={false}
          tabIndex={-1}
          importantForAccessibility="no-hide-descendants"
          onPress={() => setPinned((current) => !current)}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          hitSlop={{ top: 12, bottom: 12 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height }}
        />
        {shown ? (
          <ChartTooltip
            testID={testID ? `${testID}-tooltip` : undefined}
            title={label}
            rows={[{ key: "spent", shape: over ? "triangle" : "bar", color: over ? t.danger : t.accent[700], label: amount, value: status || undefined }]}
            x={fraction * width}
            y={height}
            width={width}
          />
        ) : null}
      </View>
    </View>
  );
}
