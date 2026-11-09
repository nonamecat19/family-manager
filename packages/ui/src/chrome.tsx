import type { ReactNode } from "react";
import { Pressable, ScrollView, Text, View, type ColorValue } from "react-native";

import { fontFaces, organicTheme, type Theme } from "@fm/theme";

import { Icon, type IconName } from "./icons.tsx";
import { Display } from "./primitives.tsx";
import { PrimaryButton, RoundButton } from "./controls.tsx";
import { useUiTranslate } from "./labels.tsx";
import { useTheme } from "./theme.tsx";

export const APP_FONT_FACES = fontFaces;

export const appTheme: Theme = { ...organicTheme, fonts: { ...APP_FONT_FACES } };

export function useTabScreenOptions() {
  const t = useTheme();
  return {
    headerShown: false,
    tabBarActiveTintColor: t.accent[700],
    tabBarInactiveTintColor: t.neutral[600],
    tabBarStyle: {
      backgroundColor: t.neutral[100],
      borderTopColor: t.neutral[300],
      borderTopWidth: 1,
      height: 78,
      paddingTop: 10,
      paddingBottom: 22,
      elevation: 0,
    },
    tabBarLabelStyle: {
      fontFamily: t.fonts?.heavy,
      fontSize: 11,
      letterSpacing: 0.2,
    },
  };
}

export const hiddenTabOptions = {
  tabBarButton: () => null,
  tabBarItemStyle: { display: "none" as const },
};

export function tabIcon(name: IconName) {
  return function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} size={25} color={color as string} width={2.4} />;
  };
}

export function ScreenHeader({
  title,
  onBack,
  backLabel,
  size = 28,
  kicker,
  actions,
}: {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  size?: number;
  kicker?: string;
  actions?: ReactNode;
}) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  return (
    <View className="flex-row items-center gap-3">
      {onBack ? <RoundButton icon="back" label={backLabel ?? tLabel("common.back")} onPress={onBack} /> : null}
      <View className="flex-1">
        {kicker ? (
          <Text className="mb-0.5 text-13" style={{ color: t.neutral[600], fontFamily: t.fonts?.bold }}>
            {kicker}
          </Text>
        ) : null}
        <Display size={size}>{title}</Display>
      </View>
      {actions ? <View className="flex-row items-center gap-sm">{actions}</View> : null}
    </View>
  );
}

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

export function GateMessage({
  title,
  body,
  reference,
  actionTitle,
  onAction,
}: {
  title?: string;
  body: string;
  reference?: string;
  actionTitle?: string;
  onAction?: () => void;
}) {
  const t = useTheme();
  return (
    <View className="flex-1 justify-center gap-4.5 px-5.5">
      {title ? <Display size={30}>{title}</Display> : null}
      <Text className="text-15.5 leading-[23px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {body}
      </Text>
      {reference ? (
        <Text className="text-13 leading-[19px]" style={{ color: t.neutral[600], fontFamily: t.fonts?.body }}>
          {reference}
        </Text>
      ) : null}
      {actionTitle && onAction ? <PrimaryButton title={actionTitle} onPress={onAction} /> : null}
    </View>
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

export function StatTile({ value, label }: { value: string; label: string }) {
  const t = useTheme();
  return (
    <View className="flex-1 rounded-2xl px-3.5 py-3.75" style={{ backgroundColor: t.neutral[100] }}>
      <Text className="text-24" style={{ color: t.accent[700], fontFamily: t.fonts?.display }}>
        {value}
      </Text>
      <Text className="mt-0.75 text-12" style={{ color: t.neutral[600], fontFamily: t.fonts?.bold }}>
        {label}
      </Text>
    </View>
  );
}

export function PillButton({ title, onPress }: { title: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      className="items-center rounded-full py-3.25"
      style={{ backgroundColor: t.neutral[200] }}
    >
      <Text className="text-14.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function DangerLink({ title, onPress }: { title: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} className="items-center pt-xs">
      <Text className="text-14" style={{ color: t.danger, fontFamily: t.fonts?.semibold }}>
        {title}
      </Text>
    </Pressable>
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
