import type { ReactNode } from "react";
import { Text, View, type ViewStyle } from "react-native";

import type { Theme } from "@fm/theme";

import { Touchable } from "../actions/Touchable.tsx";
import { space, useBreakpoint, type Responsive, type Space } from "../layout/responsive.ts";
import { useTheme } from "../theme.tsx";

export interface CardProps {
  children: ReactNode;
  padding?: Responsive<Space>;
  gap?: Responsive<Space>;
  onPress?: () => void;
  label?: string;
  selected?: boolean;
  testID?: string;
}

export function Card({ children, padding = "none", gap = "none", onPress, label, selected, testID }: CardProps) {
  const t = useTheme();
  const at = useBreakpoint();
  const frame: ViewStyle = {
    backgroundColor: t.surface,
    borderRadius: t.radius.md,
    borderWidth: selected ? 2 : 1,
    borderColor: selected ? t.accent[700] : t.divider,
    overflow: "hidden",
    padding: space(padding, at),
    gap: space(gap, at),
  };
  if (!onPress) {
    return (
      <View testID={testID} style={frame}>
        {children}
      </View>
    );
  }
  return (
    <Touchable testID={testID} label={label} onPress={onPress} selected={selected} radius={t.radius.md} style={frame}>
      {children}
    </Touchable>
  );
}

export interface CardHeaderProps {
  title: string;
  action?: ReactNode;
}

export function CardHeader({ title, action }: CardHeaderProps) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 10,
        gap: 12,
      }}
    >
      <Text
        style={{ flexShrink: 1, color: t.muted, fontSize: 12, fontFamily: t.fonts?.medium, ...labelCase(t, 0.8) }}
      >
        {title}
      </Text>
      {action}
    </View>
  );
}

function labelCase(t: Theme, tracking: number) {
  return (t.labelCase ?? "uppercase") === "sentence"
    ? ({ textTransform: "none", letterSpacing: 0 } as const)
    : ({ textTransform: "uppercase", letterSpacing: tracking } as const);
}
