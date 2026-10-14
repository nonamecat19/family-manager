import { Text, View } from "react-native";

import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

function formatMacro(grams: number): string {
  return Number.isInteger(grams) ? String(grams) : grams.toFixed(1);
}

export interface NutritionFactsProps {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  testID?: string;
}

export function NutritionFacts({ kcal, proteinG, fatG, carbsG, testID }: NutritionFactsProps) {
  const tLabel = useUiTranslate();
  const t = useTheme();
  if (kcal <= 0 && proteinG <= 0 && fatG <= 0 && carbsG <= 0) return null;
  const cells: { key: string; label: string; value: string }[] = [
    { key: "kcal", label: tLabel("nutrition.kcal"), value: String(Math.round(kcal)) },
    { key: "protein", label: tLabel("nutrition.protein"), value: tLabel("nutrition.grams", { value: formatMacro(proteinG) }) },
    { key: "fat", label: tLabel("nutrition.fat"), value: tLabel("nutrition.grams", { value: formatMacro(fatG) }) },
    { key: "carbs", label: tLabel("nutrition.carbs"), value: tLabel("nutrition.grams", { value: formatMacro(carbsG) }) },
  ];
  return (
    <View testID={testID} className="flex-row rounded-2xl px-1.5 py-3" style={{ backgroundColor: t.neutral[100] }}>
      {cells.map((c) => (
        <View key={c.key} accessible accessibilityLabel={`${c.value} ${c.label}`} className="flex-1 items-center">
          <Text className="text-17" style={{ color: t.accent[800], fontFamily: t.fonts?.display }}>
            {c.value}
          </Text>
          <Text className="mt-0.5 text-11 uppercase tracking-[0.7px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
            {c.label}
          </Text>
        </View>
      ))}
    </View>
  );
}
