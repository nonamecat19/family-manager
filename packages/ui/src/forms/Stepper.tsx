import { Text, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface StepperProps {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number;
  max?: number;
  compact?: boolean;
  testID?: string;
}

export function Stepper({ value, onChange, label, min = 1, max = 20, compact = false, testID }: StepperProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const size = compact ? "h-[26px] w-[26px]" : "h-[28px] w-[28px]";
  const atMin = value <= min;
  const atMax = value >= max;
  return (
    <View
      testID={testID}
      className={`flex-none flex-row items-center rounded-full ${compact ? "gap-2.75 p-1.25" : "gap-3.5 px-sm py-1.5"}`}
      style={{ backgroundColor: compact ? t.bg : t.neutral[100] }}
    >
      <Touchable
        testID={testID ? `${testID}-decrease` : undefined}
        label={tLabel("ui.decrease", { label })}
        disabled={atMin}
        onPress={() => onChange(Math.max(min, value - 1))}
        radius={999}
        className={`${size} items-center justify-center rounded-full ${atMin ? "opacity-40" : ""}`}
        style={{ backgroundColor: t.neutral[200] }}
      >
        <Text style={{ color: t.text, fontFamily: t.fonts?.heavy }}>−</Text>
      </Touchable>
      <Text
        accessibilityLabel={`${label}: ${value}`}
        accessibilityLiveRegion="polite"
        className="min-w-[22px] text-center text-15"
        style={{ color: t.text, fontFamily: t.fonts?.heavy }}
      >
        ×{value}
      </Text>
      <Touchable
        testID={testID ? `${testID}-increase` : undefined}
        label={tLabel("ui.increase", { label })}
        disabled={atMax}
        onPress={() => onChange(Math.min(max, value + 1))}
        radius={999}
        className={`${size} items-center justify-center rounded-full ${atMax ? "opacity-40" : ""}`}
        style={{ backgroundColor: t.accent.DEFAULT }}
      >
        <Text style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>+</Text>
      </Touchable>
    </View>
  );
}
