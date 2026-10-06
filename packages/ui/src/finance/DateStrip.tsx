import { Text as NativeText, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { useTheme } from "../theme.tsx";

export interface DateStripOption {
  iso: string;
  date: string;
  word: string;
}

export interface DateStripProps {
  options: readonly DateStripOption[];
  value: string;
  onChange: (iso: string) => void;
  calendarLabel: string;
  onOpenCalendar: () => void;
}

export function DateStrip({ options, value, onChange, calendarLabel, onOpenCalendar }: DateStripProps) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {options.map((option) => {
        const selected = option.iso === value;
        const ink = selected ? t.accentFg : t.muted;
        return (
          <Touchable
            key={option.iso}
            selected={selected}
            onPress={() => onChange(option.iso)}
            radius={t.radius.sm}
            style={{ alignItems: "center", borderRadius: t.radius.sm, paddingHorizontal: 9, paddingVertical: 6, backgroundColor: selected ? t.accent.DEFAULT : undefined }}
          >
            <NativeText style={{ color: selected ? t.accentFg : t.text, fontSize: 12, fontFamily: selected ? t.fonts?.semibold : t.fonts?.body }}>{option.date}</NativeText>
            <NativeText style={{ color: ink, fontSize: 11, fontFamily: t.fonts?.body }}>{option.word}</NativeText>
          </Touchable>
        );
      })}
      <View style={{ flex: 1 }} />
      <IconButton icon="calendar-dots" label={calendarLabel} onPress={onOpenCalendar} />
    </View>
  );
}
