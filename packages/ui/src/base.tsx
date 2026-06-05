import type { ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";

import { fontFaces, organicTheme, type Theme } from "@fm/theme";

import { Display } from "./primitives.tsx";
import { useTheme } from "./theme.tsx";

export const APP_FONT_FACES = fontFaces;

export const appTheme: Theme = { ...organicTheme, fonts: { ...APP_FONT_FACES } };

export function ScrollBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName={`gap-5 px-5.5 pb-7 pt-sm ${className}`}
    >
      {children}
    </ScrollView>
  );
}

export function BootSplash({ title, label }: { title: string; label?: string }) {
  const t = useTheme();
  return (
    <View className="flex-1 items-center justify-center gap-2.5" style={{ backgroundColor: t.bg }}>
      <Display size={30}>{title}</Display>
      {label ? (
        <Text className="text-13.5" style={{ color: t.neutral[600], fontFamily: t.fonts?.bold }}>
          {label}
        </Text>
      ) : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text className="text-12" style={{ color: t.danger, fontFamily: t.fonts?.semibold }}>
      {children}
    </Text>
  );
}
