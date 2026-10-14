import { Text, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFontScale } from "../fontScale.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { TAB_BAR, tabBarMetrics } from "../tabBar.ts";
import { useTheme } from "../theme.tsx";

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
