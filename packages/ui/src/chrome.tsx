import type { ReactNode } from "react";
import { Text, View, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "./icons.tsx";
import { useFontScale } from "./fontScale.tsx";
import { Display } from "./primitives.tsx";
import { PrimaryButton } from "./actions/deprecated.tsx";
import { RoundButton } from "./actions/IconButton.tsx";
import { useUiTranslate } from "./labels.tsx";
import { TAB_BAR, tabBarMetrics } from "./tabBar.ts";
import { useTheme } from "./theme.tsx";

export function useTabScreenOptions() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const metrics = tabBarMetrics(useFontScale(), insets.bottom);
  const labelStyle = {
    fontFamily: t.fonts?.heavy,
    fontSize: TAB_BAR.labelFontSize,
    lineHeight: TAB_BAR.labelLineHeight,
    letterSpacing: 0.2,
  };
  return {
    headerShown: false,
    tabBarActiveTintColor: t.accent[700],
    tabBarInactiveTintColor: t.neutral[600],
    tabBarStyle: {
      backgroundColor: t.neutral[100],
      borderTopColor: t.neutral[300],
      borderTopWidth: TAB_BAR.borderTopWidth,
      height: metrics.height,
      paddingTop: TAB_BAR.paddingTop,
      paddingBottom: metrics.paddingBottom,
      elevation: 0,
    },
    tabBarLabelStyle: labelStyle,
    ...(metrics.scaledLabel
      ? {
          tabBarLabel: ({ color, children }: { color: ColorValue; children: string }) => (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              maxFontSizeMultiplier={TAB_BAR.labelMaxScale}
              style={[labelStyle, { color, textAlign: "center", alignSelf: "stretch" }]}
            >
              {children}
            </Text>
          ),
        }
      : {}),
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
    <View testID="gate-message" className="flex-1 justify-center gap-4.5 px-5.5">
      {title ? <Display size={30}>{title}</Display> : null}
      <Text className="text-15.5 leading-[23px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {body}
      </Text>
      {reference ? (
        <Text className="text-13 leading-[19px]" style={{ color: t.neutral[600], fontFamily: t.fonts?.body }}>
          {reference}
        </Text>
      ) : null}
      {actionTitle && onAction ? <PrimaryButton testID="gate-action" title={actionTitle} onPress={onAction} /> : null}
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
