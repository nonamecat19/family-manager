import { View, type DimensionValue } from "react-native";

import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface SkeletonProps {
  lines?: number;
  avatar?: boolean;
  label?: string;
  testID?: string;
}

const WIDTHS: DimensionValue[] = ["92%", "76%", "84%", "60%"];

export function Skeleton({ lines = 2, avatar = false, label, testID }: SkeletonProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const block = t.neutral[200];
  return (
    <View
      testID={testID}
      role="progressbar"
      aria-label={label ?? tLabel("ui.loading")}
      aria-busy
      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}
    >
      {avatar ? <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: block }} /> : null}
      <View style={{ flex: 1, gap: 8 }}>
        {Array.from({ length: Math.max(1, lines) }, (_, line) => (
          <View
            key={line}
            style={{
              width: line === 0 ? "48%" : WIDTHS[(line - 1) % WIDTHS.length],
              height: line === 0 ? 14 : 10,
              borderRadius: 5,
              backgroundColor: block,
            }}
          />
        ))}
      </View>
    </View>
  );
}
