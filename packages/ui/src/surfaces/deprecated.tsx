import { View } from "react-native";

import { NutritionFacts, type NutritionFactsProps } from "./Nutrition.tsx";

export function NutritionStrip({ className = "", ...facts }: Omit<NutritionFactsProps, "testID"> & { className?: string }) {
  if (facts.kcal <= 0 && facts.proteinG <= 0 && facts.fatG <= 0 && facts.carbsG <= 0) return null;
  return (
    <View className={className}>
      <NutritionFacts {...facts} />
    </View>
  );
}
