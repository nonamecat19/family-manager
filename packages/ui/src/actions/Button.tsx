import type { ReactNode } from "react";
import { ActivityIndicator, Text, type ViewStyle } from "react-native";

import type { Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { Touchable } from "./Touchable.tsx";

export type ButtonTone = "primary" | "secondary" | "outline" | "dashed" | "quiet" | "danger" | "link" | "dangerLink";

export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  title: string;
  onPress: () => void;
  tone?: ButtonTone;
  size?: ButtonSize;
  icon?: (color: string, size: number) => ReactNode;
  loading?: boolean;
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
}

const SIZES: Record<ButtonSize, { paddingHorizontal: number; paddingVertical: number; fontSize: number; icon: number }> = {
  sm: { paddingHorizontal: 12, paddingVertical: 7, fontSize: 13, icon: 16 },
  md: { paddingHorizontal: 16, paddingVertical: 11, fontSize: 14, icon: 18 },
  lg: { paddingHorizontal: 20, paddingVertical: 14, fontSize: 15.5, icon: 20 },
};

function look(t: Theme, tone: ButtonTone): { fill: string; ink: string; border?: { width: number; color: string; style?: "dashed" } } {
  switch (tone) {
    case "primary":
      return { fill: t.accent.DEFAULT, ink: t.accentFg };
    case "danger":
      return { fill: t.danger, ink: t.dangerFg };
    case "secondary":
      return { fill: t.neutral[200], ink: t.text };
    case "outline":
      return { fill: "transparent", ink: t.accent[700], border: { width: 1.5, color: t.accent.DEFAULT } };
    case "dashed":
      return { fill: "transparent", ink: t.neutral[700], border: { width: 1.5, color: t.neutral[400], style: "dashed" } };
    case "quiet":
      return { fill: "transparent", ink: t.accent[700], border: { width: 1, color: t.divider } };
    case "link":
      return { fill: "transparent", ink: t.accent[700] };
    case "dangerLink":
      return { fill: "transparent", ink: t.danger };
  }
}

export function Button({
  title,
  onPress,
  tone = "primary",
  size = "md",
  icon,
  loading,
  busy,
  disabled = false,
  testID,
}: ButtonProps) {
  const t = useTheme();
  const working = loading ?? busy ?? false;
  const inert = disabled || working;
  const { fill, ink, border } = look(t, tone);
  const metrics = SIZES[size];
  const inline = tone === "link" || tone === "dangerLink";
  const radius = inline ? 4 : t.radius.md;
  const style: ViewStyle = inline
    ? {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 6,
        borderRadius: radius,
        opacity: inert ? 0.4 : 1,
      }
    : {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        backgroundColor: fill,
        borderRadius: radius,
        borderWidth: border?.width ?? 0,
        borderColor: border?.color ?? t.divider,
        ...(border?.style ? { borderStyle: border.style } : null),
        paddingHorizontal: metrics.paddingHorizontal,
        paddingVertical: border && tone !== "quiet" ? metrics.paddingVertical - border.width : metrics.paddingVertical,
        opacity: inert ? 0.5 : 1,
      };
  return (
    <Touchable
      testID={testID}
      label={title}
      onPress={onPress}
      disabled={inert}
      busy={working}
      radius={radius}
      style={style}
    >
      {working ? <ActivityIndicator size="small" color={ink} accessibilityLabel={title} /> : null}
      {!working && icon ? icon(ink, metrics.icon) : null}
      <Text
        style={{
          color: ink,
          fontSize: inline ? (size === "md" ? 13 : metrics.fontSize) : metrics.fontSize,
          fontWeight: "600",
          fontFamily: t.fonts?.semibold,
        }}
      >
        {title}
      </Text>
    </Touchable>
  );
}
