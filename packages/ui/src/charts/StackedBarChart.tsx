import { useState } from "react";
import { View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { ChartLegend } from "./Legend.tsx";
import { Mark } from "./Mark.tsx";
import { joinParts, markShape, seriesColor } from "./series.ts";
import { ChartTooltip } from "./Tooltip.tsx";

export interface BarSeries {
  id: string;
  label: string;
  color?: string;
}

export interface BarPoint {
  label: string;
  values: readonly number[];
}

export interface StackedBarChartProps {
  label: string;
  points: readonly BarPoint[];
  series: readonly BarSeries[];
  formatValue?: (value: number) => string;
  height?: number;
  activeIndex?: number;
  onPressPoint?: (index: number) => void;
  legend?: boolean;
  testID?: string;
}

const SEGMENT_GAP = 2;

const MARK_ROOM = 14;

export function StackedBarChart({
  label,
  points,
  series,
  formatValue = String,
  height = 150,
  activeIndex,
  onPressPoint,
  legend = true,
  testID,
}: StackedBarChartProps) {
  const t = useTheme();
  const tr = useUiTranslate();
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const totals = points.map((point) => point.values.reduce((sum, value) => sum + Math.max(value, 0), 0));
  const peak = Math.max(...totals, 0) || 1;
  const [hoveredSeries, setHoveredSeries] = useState<string | null>(null);
  const [pinnedSeries, setPinnedSeries] = useState<string | null>(null);
  const focusSeries = hoveredSeries ?? pinnedSeries;
  const shown = hovered ?? pinned;
  const dimmedBesides = shown ?? activeIndex ?? null;

  const describe = (index: number) => {
    const point = points[index]!;
    const parts = series.map((s, si) => `${s.label} ${formatValue(Math.max(point.values[si] ?? 0, 0))}`);
    return `${point.label}: ${joinParts([...parts, tr("ui.chartTotal", { value: formatValue(totals[index] ?? 0) })])}`;
  };

  const barHeight = (index: number) => ((totals[index] ?? 0) === 0 ? 2 : (height * (totals[index] ?? 0)) / peak);
  const columnWidth = points.length > 0 ? width / points.length : 0;

  return (
    <View testID={testID} role="group" aria-label={label} style={{ gap: 10 }}>
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ flexDirection: "row", alignItems: "flex-end", height, zIndex: 1 }}
      >
        {points.map((point, index) => {
          const total = totals[index] ?? 0;
          const dimmed = dimmedBesides !== null && dimmedBesides !== index;
          return (
            <View key={`${point.label}-${index}`} style={{ flex: 1, height, justifyContent: "flex-end", alignItems: "center" }}>
              <Touchable
                testID={testID ? `${testID}-point-${index}` : undefined}
                label={describe(index)}
                selected={activeIndex === undefined ? undefined : activeIndex === index}
                radius={10}
                layer={false}
                minSlop={4}
                onPress={() => {
                  if (pinned === index) setHovered(null);
                  setPinned(pinned === index ? null : index);
                  onPressPoint?.(index);
                }}
                onHoverChange={(on) => setHovered((current) => (on ? index : current === index ? null : current))}
                onFocusChange={(on) => setHovered((current) => (on ? index : current === index ? null : current))}
                style={{ width: "62%", maxWidth: 56, height: Math.max(barHeight(index), 12), justifyContent: "flex-end" }}
              >
                <View
                  style={{
                    height: barHeight(index),
                    borderRadius: 10,
                    overflow: "hidden",
                    gap: SEGMENT_GAP,
                    justifyContent: "flex-end",
                    opacity: dimmed ? 0.45 : 1,
                    backgroundColor: total === 0 ? t.neutral[300] : undefined,
                  }}
                >
                  {total > 0
                    ? series.map((s, si) => {
                        const value = Math.max(point.values[si] ?? 0, 0);
                        if (value === 0) return null;
                        const tall = (barHeight(index) * value) / total >= MARK_ROOM;
                        return (
                          <View
                            key={s.id}
                            style={{
                              flexGrow: value,
                              flexBasis: 0,
                              minHeight: 1,
                              alignItems: "center",
                              justifyContent: "center",
                              backgroundColor: seriesColor(t, si, s.color),
                              opacity: focusSeries !== null && focusSeries !== s.id ? 0.3 : 1,
                            }}
                          >
                            {tall ? <Mark shape={markShape(si)} color={t.surface} size={8} /> : null}
                          </View>
                        );
                      })
                    : null}
                </View>
              </Touchable>
            </View>
          );
        })}
        {shown !== null && points[shown] ? (
          <ChartTooltip
            testID={testID ? `${testID}-tooltip` : undefined}
            title={points[shown]!.label}
            rows={[
              ...series.map((s, si) => ({
                key: s.id,
                shape: markShape(si),
                color: seriesColor(t, si, s.color),
                label: s.label,
                value: formatValue(Math.max(points[shown]!.values[si] ?? 0, 0)),
              })),
            ]}
            x={columnWidth * (shown + 0.5)}
            y={height - barHeight(shown)}
            width={width}
          />
        ) : null}
      </View>
      <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row" }}>
        {points.map((point, index) => (
          <View key={`${point.label}-label-${index}`} style={{ flex: 1, alignItems: "center" }}>
            <Text variant="caption" tone={activeIndex === index || shown === index ? "default" : "muted"} align="center" lines={1}>
              {point.label}
            </Text>
          </View>
        ))}
      </View>
      {legend ? (
        <ChartLegend
          testID={testID ? `${testID}-legend` : undefined}
          items={series.map((s) => ({ id: s.id, label: s.label, color: s.color }))}
          selectedId={pinnedSeries}
          onSelect={(id) => setPinnedSeries((current) => (current === id ? null : id))}
          onActive={setHoveredSeries}
        />
      ) : null}
    </View>
  );
}
