import { View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { Mark } from "./Mark.tsx";
import { joinParts, markShape, seriesColor } from "./series.ts";

export interface ChartLegendItem {
  id: string;
  label: string;
  value?: string;
  color?: string;
}

export interface ChartLegendProps {
  items: readonly ChartLegendItem[];
  layout?: "wrap" | "list";
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onActive?: (id: string | null) => void;
  testID?: string;
}

export function ChartLegend({ items, layout = "wrap", selectedId, onSelect, onActive, testID }: ChartLegendProps) {
  const t = useTheme();
  const list = layout === "list";
  return (
    <View
      testID={testID}
      role="list"
      style={list ? { gap: 2 } : { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 }}
    >
      {items.map((item, index) => {
        const color = seriesColor(t, index, item.color);
        const body = (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingVertical: list ? 6 : 2,
              paddingHorizontal: onSelect ? 6 : 0,
              justifyContent: list ? "space-between" : "flex-start",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
              <Mark shape={markShape(index)} color={color} />
              <View style={{ flexShrink: 1 }}>
                <Text variant="note" tone={selectedId === item.id ? "default" : "muted"}>
                  {item.label}
                </Text>
              </View>
            </View>
            {item.value ? (
              <Text variant="note" tabular>
                {item.value}
              </Text>
            ) : null}
          </View>
        );
        return (
          <View key={item.id} role="listitem">
            {onSelect ? (
              <Touchable
                testID={testID ? `${testID}-${item.id}` : undefined}
                label={joinParts([item.label, item.value ?? ""])}
                selected={selectedId === item.id}
                radius={8}
                onPress={() => onSelect(item.id)}
                onHoverChange={(hovered) => onActive?.(hovered ? item.id : null)}
                onFocusChange={(focused) => onActive?.(focused ? item.id : null)}
              >
                {body}
              </Touchable>
            ) : (
              body
            )}
          </View>
        );
      })}
    </View>
  );
}
