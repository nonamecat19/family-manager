import { Pressable, Text, View } from "react-native";

import type { Theme } from "@fm/theme";

import { pressA11y } from "../actions/pressA11y.ts";
import { CheckIcon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export type AisleKind = "produce" | "dairyAndEggs" | "meatAndFish" | "bakery" | "pantry" | "other";

function dotOf(t: Theme, kind: AisleKind): string {
  switch (kind) {
    case "produce":
      return t.accent2[500];
    case "dairyAndEggs":
      return t.accent[400];
    case "meatAndFish":
      return t.accent[600];
    case "bakery":
      return t.accent[300];
    case "pantry":
      return t.neutral[500];
    case "other":
      return t.neutral[400];
  }
}

export interface ShoppingItem {
  key: string;
  name: string;
  amount: string;
  checked: boolean;
}

export interface ShoppingAisleProps {
  kind: AisleKind;
  title: string;
  items: readonly ShoppingItem[];
  onToggle: (key: string) => void;
  itemTestID?: string;
  testID?: string;
}

export function ShoppingAisle({ kind, title, items, onToggle, itemTestID, testID }: ShoppingAisleProps) {
  const t = useTheme();
  return (
    <View testID={testID}>
      <View className="mb-2.25 flex-row items-center gap-2.25">
        <View className="h-[9px] w-[9px] rounded-full" style={{ backgroundColor: dotOf(t, kind) }} />
        <Text className="uppercase tracking-[1.2px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.heavy, fontSize: 12 }}>
          {title}
        </Text>
      </View>
      <View className="rounded-2xl px-lg py-xs" style={{ backgroundColor: t.neutral[100] }}>
        {items.map((item, i) => {
          const toggle = () => onToggle(item.key);
          const last = i === items.length - 1;
          return (
            <Pressable
              key={item.key}
              testID={itemTestID}
              {...pressA11y("checkbox", { checked: item.checked }, toggle)}
              accessibilityLabel={item.name}
              onPress={toggle}
              className={`flex-row items-center gap-3.25 py-3 ${last ? "" : "border-b"}`}
              style={last ? undefined : { borderColor: t.divider }}
            >
              <View
                className="h-[23px] w-[23px] flex-none items-center justify-center rounded-full border-2"
                style={{
                  backgroundColor: item.checked ? t.accent.DEFAULT : "transparent",
                  borderColor: item.checked ? t.accent.DEFAULT : t.neutral[400],
                }}
              >
                {item.checked ? <CheckIcon /> : null}
              </View>
              <Text
                className="flex-1"
                style={{
                  color: item.checked ? t.muted : t.text,
                  fontFamily: t.fonts?.semibold,
                  fontSize: 15.5,
                  textDecorationLine: item.checked ? "line-through" : "none",
                }}
              >
                {item.name}
              </Text>
              <Text style={{ color: item.checked ? t.muted : t.accent[700], fontFamily: t.fonts?.heavy, fontSize: 14 }}>{item.amount}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
