import { useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";
import { ChartLegend } from "./Legend.tsx";
import { hoverOnly, joinParts, markShape, percentText, pointerIn, seriesColor, shareOf, spanIndex, type PointerHost } from "./series.ts";
import { ChartTooltip } from "./Tooltip.tsx";

export interface SplitPart {
  id: string;
  label: string;
  value: number;
  valueText?: string;
  color?: string;
}

export interface SplitBarProps {
  label: string;
  parts: readonly SplitPart[];
  height?: number;
  legend?: boolean;
  testID?: string;
}

const PART_GAP = 2;

export function SplitBar({ label, parts, height = 10, legend = true, testID }: SplitBarProps) {
  const t = useTheme();
  const tr = useUiTranslate();
  const host = useRef<PointerHost | null>(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const total = parts.reduce((sum, part) => sum + Math.max(part.value, 0), 0);
  const shares = parts.map((part) => shareOf(part.value, total));
  const shown = hovered ?? pinned;
  const valueOf = (index: number) => joinParts([parts[index]!.valueText ?? "", percentText(tr, shares[index]!)]);
  const summary = `${label}: ${joinParts(parts.map((part, index) => `${part.label} ${valueOf(index)}`))}`;
  const pickAt = (event: unknown) => {
    const point = pointerIn(event as never, host.current);
    return point ? spanIndex(point.x, point.width ?? width, shares, PART_GAP) : null;
  };
  const middleOf = (index: number) => (shares.slice(0, index).reduce((sum, share) => sum + share, 0) + shares[index]! / 2) * width;

  return (
    <View testID={testID} role="group" aria-label={label} style={{ gap: 10 }}>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ zIndex: 1 }}>
        <View
          accessible
          role="img"
          aria-label={summary}
          accessibilityLabel={summary}
          style={{ height, flexDirection: "row", gap: PART_GAP, borderRadius: height / 2, overflow: "hidden", backgroundColor: total > 0 ? undefined : t.neutral[200] }}
        >
          {total > 0
            ? parts.map((part, index) =>
                part.value > 0 ? (
                  <View
                    key={part.id}
                    style={{
                      flexGrow: Math.max(part.value, 0),
                      flexBasis: 0,
                      backgroundColor: seriesColor(t, index, part.color),
                      opacity: shown !== null && shown !== index ? 0.45 : 1,
                    }}
                  />
                ) : null,
              )
            : null}
        </View>
        <Pressable
          ref={host as never}
          aria-hidden
          accessible={false}
          focusable={false}
          tabIndex={-1}
          importantForAccessibility="no-hide-descendants"
          onPress={(event) => {
            const index = pickAt(event);
            if (index === null) return;
            setHovered(null);
            setPinned(pinned === index ? null : index);
          }}
          onPointerMove={(event) => {
            if (hoverOnly(event as never)) setHovered(pickAt(event));
          }}
          onHoverOut={() => setHovered(null)}
          hitSlop={{ top: 12, bottom: 12 }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height }}
        />
        {shown !== null && parts[shown] ? (
          <ChartTooltip
            testID={testID ? `${testID}-tooltip` : undefined}
            rows={[{ key: parts[shown]!.id, shape: markShape(shown), color: seriesColor(t, shown, parts[shown]!.color), label: parts[shown]!.label, value: valueOf(shown) }]}
            x={middleOf(shown)}
            y={height}
            width={width}
          />
        ) : null}
      </View>
      {legend ? (
        <ChartLegend
          testID={testID ? `${testID}-legend` : undefined}
          items={parts.map((part, index) => ({ id: part.id, label: part.label, value: valueOf(index), color: part.color }))}
          selectedId={pinned === null ? null : (parts[pinned]?.id ?? null)}
          onSelect={(id) => {
            const index = parts.findIndex((part) => part.id === id);
            if (pinned === index) setHovered(null);
            setPinned(pinned === index ? null : index);
          }}
          onActive={(id) => setHovered(id === null ? null : parts.findIndex((part) => part.id === id))}
        />
      ) : null}
    </View>
  );
}
