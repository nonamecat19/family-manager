import { useState } from "react";
import { View } from "react-native";

import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { Mark } from "./Mark.tsx";
import type { MarkShape } from "./series.ts";

export interface TooltipRow {
  key: string;
  shape: MarkShape;
  color: string;
  label: string;
  value?: string;
}

export interface ChartTooltipProps {
  title?: string;
  rows: readonly TooltipRow[];
  x: number;
  y: number;
  width: number;
  testID?: string;
}

const GAP = 8;
const MAX_WIDTH = 240;

export function ChartTooltip({ title, rows, x, y, width, testID }: ChartTooltipProps) {
  const t = useTheme();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const shown = size ?? { width: 0, height: 0 };
  const left = Math.max(0, Math.min(x - shown.width / 2, width - shown.width));
  const above = y - shown.height - GAP;
  const top = above >= 0 ? above : y + GAP;
  return (
    <View
      testID={testID}
      role="tooltip"
      aria-live="polite"
      accessibilityLiveRegion="polite"
      pointerEvents="none"
      onLayout={(event) => {
        const next = event.nativeEvent.layout;
        setSize((current) => (current && current.width === next.width && current.height === next.height ? current : { width: next.width, height: next.height }));
      }}
      style={{
        position: "absolute",
        left,
        top,
        zIndex: 2,
        opacity: size ? 1 : 0,
        maxWidth: Math.min(MAX_WIDTH, width),
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 4,
        borderRadius: 12,
        backgroundColor: t.surface,
        borderWidth: 1,
        borderColor: t.divider,
        shadowColor: t.scrim,
        shadowOpacity: 0.18,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 4,
      }}
    >
      {title ? (
        <Text variant="note" tone="default">
          {title}
        </Text>
      ) : null}
      {rows.map((row) => (
        <View key={row.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Mark shape={row.shape} color={row.color} />
          <View style={{ flexShrink: 1 }}>
            <Text variant="caption" tone="muted">
              {row.label}
            </Text>
          </View>
          {row.value ? (
            <Text variant="caption" tabular>
              {row.value}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}
