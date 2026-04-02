import type { ReactNode } from "react";
import { View } from "react-native";

import { alpha } from "@fm/theme";

import { Icon, type IconName } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { Touchable } from "./Touchable.tsx";

export interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  weight?: "regular" | "fill";
  badge?: boolean;
  disabled?: boolean;
  background?: "none" | "neutral" | "translucent";
  testID?: string;
}

export function IconButton({
  icon,
  label,
  onPress,
  size = 20,
  color,
  weight = "regular",
  badge = false,
  disabled = false,
  background = "none",
  testID,
}: IconButtonProps) {
  const t = useTheme();
  const round = background !== "none";
  const fill = background === "translucent" ? alpha(t.neutral[100], 0.7) : background === "neutral" ? t.neutral[200] : undefined;
  const dim = disabled ? (round ? "opacity-50" : "opacity-40") : "";
  return (
    <Touchable
      testID={testID}
      label={label}
      onPress={onPress}
      disabled={disabled}
      radius={round ? 999 : 12}
      minSlop={round ? 0 : 8}
      className={`${round ? "h-10 w-10 rounded-full" : "h-9 w-9 rounded-xl"} flex-none items-center justify-center ${dim}`}
      style={fill ? { backgroundColor: fill } : undefined}
    >
      <Icon name={icon} size={size} color={color ?? t.text} weight={weight} />
      {badge ? (
        <View
          className="absolute right-[7px] top-[7px] h-[7px] w-[7px] rounded-full"
          style={{ backgroundColor: t.accent.DEFAULT }}
        />
      ) : null}
    </Touchable>
  );
}

export function RoundButton({
  icon,
  label,
  onPress,
  tone = "neutral",
  disabled = false,
  children,
  testID,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  tone?: "neutral" | "translucent";
  disabled?: boolean;
  children?: ReactNode;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={label}
      disabled={disabled}
      onPress={onPress}
      radius={999}
      className={`h-10 w-10 flex-none items-center justify-center rounded-full ${disabled ? "opacity-50" : ""}`}
      style={{ backgroundColor: tone === "translucent" ? alpha(t.neutral[100], 0.7) : t.neutral[200] }}
    >
      {children ?? (icon ? <Icon name={icon} size={20} /> : null)}
    </Touchable>
  );
}
