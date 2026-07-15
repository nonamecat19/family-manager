import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, Text, View, type ViewProps } from "react-native";

import { useUiTranslate } from "./labels.tsx";
import { Display } from "./primitives.tsx";
import { useTheme } from "./theme.tsx";
import { dialogName } from "./dialogName.ts";
import { ScrollOwner } from "./layout/scrollOwner.ts";

function formatMacro(grams: number): string {
  return Number.isInteger(grams) ? String(grams) : grams.toFixed(1);
}

export function Sheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} {...dialogName(title)}>
      <ScrollOwner.Provider value={null}>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tLabel("common.close")}
          onPress={onClose}
          className="absolute inset-0"
          style={{ backgroundColor: t.scrim }}
        />
        <View className="rounded-t-3xl px-5.5 pb-8.5 pt-5" style={{ backgroundColor: t.bg }}>
          <View
            className="mb-4.5 h-1.25 w-[44px] self-center rounded-full"
            style={{ backgroundColor: t.neutral[400] }}
          />
          <Display size={22} className="mb-lg">
            {title}
          </Display>
          {children}
        </View>
      </KeyboardAvoidingView>
      </ScrollOwner.Provider>
    </Modal>
  );
}

export function Panel({ className = "", style, ...props }: ViewProps & { className?: string }) {
  const t = useTheme();
  return <View className={`rounded-2xl ${className}`} style={[{ backgroundColor: t.neutral[100] }, style]} {...props} />;
}

export function NutritionStrip({
  kcal,
  proteinG,
  fatG,
  carbsG,
  className = "",
}: {
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  className?: string;
}) {
  const tLabel = useUiTranslate();
  const t = useTheme();
  if (kcal <= 0 && proteinG <= 0 && fatG <= 0 && carbsG <= 0) return null;
  const cells: { key: string; label: string; value: string }[] = [
    { key: "kcal", label: tLabel("nutrition.kcal"), value: String(Math.round(kcal)) },
    {
      key: "protein",
      label: tLabel("nutrition.protein"),
      value: tLabel("nutrition.grams", { value: formatMacro(proteinG) }),
    },
    {
      key: "fat",
      label: tLabel("nutrition.fat"),
      value: tLabel("nutrition.grams", { value: formatMacro(fatG) }),
    },
    {
      key: "carbs",
      label: tLabel("nutrition.carbs"),
      value: tLabel("nutrition.grams", { value: formatMacro(carbsG) }),
    },
  ];
  return (
    <Panel className={`flex-row px-1.5 py-3 ${className}`}>
      {cells.map((c) => (
        <View key={c.key} className="flex-1 items-center">
          <Text className="text-17" style={{ color: t.accent[800], fontFamily: t.fonts?.display }}>
            {c.value}
          </Text>
          <Text
            className="mt-0.5 text-11 uppercase tracking-[0.7px]"
            style={{ color: t.neutral[600], fontFamily: t.fonts?.body }}
          >
            {c.label}
          </Text>
        </View>
      ))}
    </Panel>
  );
}
