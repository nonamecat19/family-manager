import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { alpha } from "@fm/theme";

import { useUiTranslate } from "./labels.tsx";
import { Icon, StarIcon, type IconName } from "./icons.tsx";
import { useTheme } from "./theme.tsx";

export function RoundButton({
  icon,
  label,
  onPress,
  tone = "neutral",
  disabled = false,
  children,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  tone?: "neutral" | "translucent";
  disabled?: boolean;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`h-10 w-10 flex-none items-center justify-center rounded-full ${disabled ? "opacity-50" : ""}`}
      style={{ backgroundColor: tone === "translucent" ? alpha(t.neutral[100], 0.7) : t.neutral[200] }}
    >
      {children ?? (icon ? <Icon name={icon} size={20} /> : null)}
    </Pressable>
  );
}

export function Chip({
  label,
  active,
  onPress,
  tone = "accent",
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  tone?: "accent" | "accent2";
}) {
  const t = useTheme();
  const [edge, fill, ink] = !active
    ? [t.neutral[400], "transparent", t.neutral[700]]
    : tone === "accent2"
      ? [t.accent2[500], t.accent2[200], t.accent2[800]]
      : [t.accent.DEFAULT, t.accent.DEFAULT, t.accentFg];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className="flex-none rounded-full border-[1.5px] px-3.75 py-sm"
      style={{ borderColor: edge, backgroundColor: fill }}
    >
      <Text className="text-13.5" style={{ color: ink, fontFamily: t.fonts?.bold }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Tag({ label, tone = "accent" }: { label: string; tone?: "accent" | "accent2" }) {
  const t = useTheme();
  return (
    <View
      className="rounded-full px-2.5 py-0.75"
      style={{ backgroundColor: tone === "accent2" ? t.accent2[100] : t.accentSoft }}
    >
      <Text
        className="text-11"
        style={{ color: tone === "accent2" ? t.accent2[800] : t.accent[800], fontFamily: t.fonts?.semibold }}
      >
        {label}
      </Text>
    </View>
  );
}

export function SegTabs<T extends string>({
  options,
  value,
  onChange,
  labels,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  labels: Record<T, string>;
}) {
  const t = useTheme();
  return (
    <View className="flex-row gap-1.5 rounded-full p-1.25" style={{ backgroundColor: t.neutral[200] }}>
      {options.map((option) => {
        const active = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityLabel={labels[option]}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option)}
            className="flex-1 items-center rounded-full py-2.25"
            style={active ? { backgroundColor: t.neutral[100] } : undefined}
          >
            <Text
              className="text-14"
              style={{ color: active ? t.text : t.neutral[600], fontFamily: t.fonts?.bold }}
            >
              {labels[option]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PrimaryButton({
  title,
  onPress,
  disabled = false,
  className = "",
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`items-center rounded-full py-3.75 ${disabled ? "opacity-50" : ""} ${className}`}
      style={{ backgroundColor: t.accent.DEFAULT }}
    >
      <Text className="text-15.5" style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function OutlineButton({
  title,
  onPress,
  disabled = false,
  className = "",
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`flex-none items-center rounded-full border-2 px-5.5 py-3.25 ${disabled ? "opacity-50" : ""} ${className}`}
      style={{ borderColor: t.accent.DEFAULT }}
    >
      <Text className="text-15.5" style={{ color: t.accent[700], fontFamily: t.fonts?.heavy }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function DashedButton({
  title,
  onPress,
  className = "",
}: {
  title: string;
  onPress: () => void;
  className?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      className={`items-center rounded-2xl border-2 border-dashed py-3.5 ${className}`}
      style={{ borderColor: t.neutral[400] }}
    >
      <Text className="text-14.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Stepper({
  value,
  onChange,
  label,
  min = 1,
  max = 20,
  compact = false,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number;
  max?: number;
  compact?: boolean;
}) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const size = compact ? "h-[26px] w-[26px]" : "h-[28px] w-[28px]";
  return (
    <View
      className={`flex-none flex-row items-center rounded-full ${compact ? "gap-2.75 p-1.25" : "gap-3.5 px-sm py-1.5"}`}
      style={{ backgroundColor: compact ? t.bg : t.neutral[100] }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tLabel("ui.decrease", { label })}
        onPress={() => onChange(Math.max(min, value - 1))}
        className={`${size} items-center justify-center rounded-full`}
        style={{ backgroundColor: t.neutral[200] }}
      >
        <Text style={{ color: t.text, fontFamily: t.fonts?.heavy }}>
          −
        </Text>
      </Pressable>
      <Text
        className="min-w-[22px] text-center text-15"
        style={{ color: t.text, fontFamily: t.fonts?.heavy }}
      >
        ×{value}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={tLabel("ui.increase", { label })}
        onPress={() => onChange(Math.min(max, value + 1))}
        className={`${size} items-center justify-center rounded-full`}
        style={{ backgroundColor: t.accent.DEFAULT }}
      >
        <Text style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>
          +
        </Text>
      </Pressable>
    </View>
  );
}

export function RatingMark({ rating, size = 13 }: { rating: number; size?: number }) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  if (rating <= 0) return null;
  return (
    <View
      accessible
      accessibilityLabel={tLabel("ui.ratedOutOf5", { rating })}
      className="flex-none flex-row items-center gap-0.75"
    >
      <StarIcon size={size} />
      <Text className="text-13.5" style={{ color: t.accent[700], fontFamily: t.fonts?.heavy }}>
        {rating.toFixed(1)}
      </Text>
    </View>
  );
}

export function StarPicker({
  rating,
  onChange,
  size = 24,
}: {
  rating: number;
  onChange: (rating: number) => void;
  size?: number;
}) {
  const tLabel = useUiTranslate();
  return (
    <View className="flex-row gap-1.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          accessibilityRole="button"
          accessibilityLabel={tLabel("ui.stars", { count: n })}
          accessibilityState={{ selected: n <= rating }}
          onPress={() => onChange(n === rating ? 0 : n)}
        >
          <StarIcon size={size} filled={n <= rating} />
        </Pressable>
      ))}
    </View>
  );
}

export interface FabProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  disabled?: boolean;
}

export function Fab({ label, onPress, icon = "plus", disabled = false }: FabProps) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`fixed bottom-6 right-6 items-center gap-2 rounded-full px-5 py-3.5 shadow-lg ${disabled ? "opacity-50" : ""}`}
      style={{ backgroundColor: t.accent.DEFAULT }}
    >
      {icon && <Icon name={icon} size={20} color={t.accentFg} />}
      <Text className="text-15.5" style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>
        {label}
      </Text>
    </Pressable>
  );
}

export interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  weight?: "regular" | "fill";
  badge?: boolean;
  disabled?: boolean;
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
}: IconButtonProps) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      className={`h-9 w-9 flex-none items-center justify-center rounded-xl ${disabled ? "opacity-40" : ""}`}
    >
      <Icon name={icon} size={size} color={color ?? t.text} weight={weight} />
      {badge ? (
        <View
          className="absolute right-[7px] top-[7px] h-[7px] w-[7px] rounded-full"
          style={{ backgroundColor: t.accent.DEFAULT }}
        />
      ) : null}
    </Pressable>
  );
}
