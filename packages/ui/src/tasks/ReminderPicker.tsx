import { Text, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Label } from "../text/Heading.tsx";
import { useTheme } from "../theme.tsx";
import { clampReminder } from "./types.ts";

export interface ReminderPickerProps {
  label: string;
  value: number;
  valueText: string;
  onChange: (days: number) => void;
  min?: number;
  max?: number;
  testID?: string;
}

export function ReminderPicker({ label, value, valueText, onChange, min = 0, max = 30, testID }: ReminderPickerProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const step = (by: number) => onChange(clampReminder(value + by, min, max));
  return (
    <View testID={testID} style={{ gap: 6 }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: t.radius.md, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: t.neutral[100] }}>
        <IconButton
          icon="minus"
          label={tLabel("ui.decrease", { label })}
          onPress={() => step(-1)}
          disabled={value <= min}
          testID={testID ? `${testID}-decrease` : undefined}
        />
        <Text
          accessibilityLabel={`${label}: ${valueText}`}
          accessibilityLiveRegion="polite"
          style={{ flex: 1, textAlign: "center", fontSize: 15, color: t.text, fontFamily: t.fonts?.semibold }}
        >
          {valueText}
        </Text>
        <IconButton
          icon="plus"
          label={tLabel("ui.increase", { label })}
          onPress={() => step(1)}
          disabled={value >= max}
          testID={testID ? `${testID}-increase` : undefined}
        />
      </View>
    </View>
  );
}
