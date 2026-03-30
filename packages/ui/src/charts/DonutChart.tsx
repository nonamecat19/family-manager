import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useUiTranslate } from "../labels.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { ChartLegend } from "./Legend.tsx";
import { angleIndex, hoverOnly, joinParts, markShape, percentText, pointerIn, seriesColor, shareOf, type PointerHost } from "./series.ts";
import { ChartTooltip } from "./Tooltip.tsx";

export interface DonutSegment {
  id: string;
  label: string;
  value: number;
  valueText?: string;
  color?: string;
}

export interface DonutChartProps {
  label: string;
  segments: readonly DonutSegment[];
  size?: number;
  thickness?: number;
  centerValue?: string;
  centerLabel?: string;
  legend?: boolean;
  selectedId?: string | null;
  onSelect?: (segment: DonutSegment) => void;
  testID?: string;
}

const GAP_ANGLE = 0.035;

function arc(center: number, outer: number, inner: number, from: number, to: number): string {
  const large = to - from > Math.PI ? 1 : 0;
  const point = (radius: number, angle: number) => `${center + radius * Math.cos(angle)} ${center + radius * Math.sin(angle)}`;
  return [
    `M ${point(outer, from)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${point(outer, to)}`,
    `L ${point(inner, to)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${point(inner, from)}`,
    "Z",
  ].join(" ");
}

export function DonutChart({
  label,
  segments,
  size = 196,
  thickness = 26,
  centerValue,
  centerLabel,
  legend = true,
  selectedId,
  onSelect,
  testID,
}: DonutChartProps) {
  const t = useTheme();
  const tr = useUiTranslate();
  const host = useRef<PointerHost | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const total = segments.reduce((sum, segment) => sum + Math.max(segment.value, 0), 0);
  const shares = segments.map((segment) => shareOf(segment.value, total));
  const outer = size / 2;
  const inner = Math.max(0, outer - thickness);
  const center = outer;
  const drawn = shares.filter((share) => share > 0).length;
  const active = hovered ?? pinned;
  const focus = active ?? selectedId ?? null;

  const valueOf = (index: number) => joinParts([segments[index]!.valueText ?? "", percentText(tr, shares[index]!)]);
  const summary = `${label}: ${joinParts(segments.map((segment, index) => `${segment.label} ${valueOf(index)}`))}`;

  const pick = (index: number | null, press: boolean) => {
    if (index === null) {
      if (!press) setHovered(null);
      return;
    }
    const segment = segments[index]!;
    if (press) {
      setHovered(null);
      setPinned(pinned === segment.id ? null : segment.id);
      onSelect?.(segment);
    } else {
      setHovered(segment.id);
    }
  };

  let start = -Math.PI / 2;
  const paths = segments.map((segment, index) => {
    const sweep = shares[index]! * Math.PI * 2;
    const from = start;
    start += sweep;
    if (sweep <= 0) return null;
    const gap = drawn > 1 ? Math.min(GAP_ANGLE, sweep / 3) : 0;
    const dimmed = focus !== null && focus !== segment.id;
    const color = seriesColor(t, index, segment.color);
    if (drawn === 1) {
      return <Circle key={segment.id} cx={center} cy={center} r={(outer + inner) / 2} stroke={color} strokeWidth={outer - inner} fill="none" opacity={dimmed ? 0.4 : 1} />;
    }
    return <Path key={segment.id} d={arc(center, outer, inner, from + gap / 2, from + sweep - gap / 2)} fill={color} opacity={dimmed ? 0.4 : 1} />;
  });

  const activeIndex = active === null ? -1 : segments.findIndex((segment) => segment.id === active);
  const tooltip = (() => {
    if (activeIndex < 0) return null;
    const before = shares.slice(0, activeIndex).reduce((sum, share) => sum + share, 0);
    const middle = -Math.PI / 2 + (before + shares[activeIndex]! / 2) * Math.PI * 2;
    const radius = (outer + inner) / 2;
    const segment = segments[activeIndex]!;
    return (
      <ChartTooltip
        testID={testID ? `${testID}-tooltip` : undefined}
        rows={[{ key: segment.id, shape: markShape(activeIndex), color: seriesColor(t, activeIndex, segment.color), label: segment.label, value: valueOf(activeIndex) }]}
        x={center + radius * Math.cos(middle)}
        y={center + radius * Math.sin(middle)}
        width={size}
      />
    );
  })();

  return (
    <View testID={testID} role="group" aria-label={label} style={{ gap: 16, alignItems: "center" }}>
      <View style={{ width: size, height: size, zIndex: 1 }}>
        <View accessible role="img" aria-label={summary} accessibilityLabel={summary} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
          <Svg width={size} height={size} aria-hidden>
            <Circle cx={center} cy={center} r={(outer + inner) / 2} stroke={t.neutral[200]} strokeWidth={outer - inner} fill="none" />
            {total > 0 ? paths : null}
          </Svg>
          {centerValue || centerLabel ? (
            <View aria-hidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={{ position: "absolute", alignItems: "center", maxWidth: inner * 1.6 }}>
              {centerValue ? (
                <Text variant="title" align="center" tabular>
                  {centerValue}
                </Text>
              ) : null}
              {centerLabel ? (
                <Text variant="caption" tone="muted" align="center">
                  {centerLabel}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
        <Pressable
          ref={host as never}
          aria-hidden
          accessible={false}
          focusable={false}
          tabIndex={-1}
          importantForAccessibility="no-hide-descendants"
          onPress={(event) => {
            const point = pointerIn(event as never, host.current);
            pick(point ? angleIndex(point.x, point.y, size, inner, shares) : null, true);
          }}
          onPointerMove={(event) => {
            if (!hoverOnly(event as never)) return;
            const point = pointerIn(event as never, host.current);
            pick(point ? angleIndex(point.x, point.y, size, inner, shares) : null, false);
          }}
          onHoverOut={() => setHovered(null)}
          style={{ position: "absolute", top: 0, left: 0, width: size, height: size, borderRadius: size / 2 }}
        />
        {tooltip}
      </View>
      {legend || onSelect ? (
        <View style={{ alignSelf: "stretch" }}>
        <ChartLegend
          testID={testID ? `${testID}-legend` : undefined}
          layout="list"
          items={segments.map((segment, index) => ({ id: segment.id, label: segment.label, value: valueOf(index), color: segment.color }))}
          selectedId={pinned ?? selectedId ?? null}
          onSelect={(id) => {
            const index = segments.findIndex((segment) => segment.id === id);
            if (index >= 0) pick(index, true);
          }}
          onActive={(id) => setHovered(id)}
        />
        </View>
      ) : null}
    </View>
  );
}
