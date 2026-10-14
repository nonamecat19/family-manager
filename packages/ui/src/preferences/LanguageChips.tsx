import { View } from "react-native";

import { Chip } from "../actions/Chip.tsx";
import { useUiTranslate } from "../labels.tsx";

export const LANGUAGES = [
  { value: "uk", labelKey: "settings.ukrainian" },
  { value: "en", labelKey: "settings.english" },
] as const;

export type LanguageValue = (typeof LANGUAGES)[number]["value"];

export interface LanguageChipsProps {
  value: LanguageValue;
  onChange: (next: LanguageValue) => void;
}

export function LanguageChips({ value, onChange }: LanguageChipsProps) {
  const tLabel = useUiTranslate();
  return (
    <View className="flex-row flex-wrap justify-center gap-sm pt-sm">
      {LANGUAGES.map((option) => (
        <Chip
          key={option.value}
          testID={`language-${option.value}`}
          label={tLabel(option.labelKey)}
          active={option.value === value}
          onPress={() => onChange(option.value)}
        />
      ))}
    </View>
  );
}
