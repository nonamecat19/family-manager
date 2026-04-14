import { Pressable, Text, View } from "react-native";

import { pressA11y } from "../actions/pressA11y.ts";
import { Avatar } from "../data/Avatar.tsx";
import { Icon, SearchIcon } from "../icons.tsx";
import { initialOf } from "../tokens.ts";
import { useTheme } from "../theme.tsx";

export interface SearchLauncherProps {
  label: string;
  onPress: () => void;
  testID?: string;
}

export function SearchLauncher({ label, onPress, testID }: SearchLauncherProps) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center gap-2.5 rounded-full border px-4.5 py-3.25"
      style={{ borderColor: t.neutral[300], backgroundColor: t.neutral[100] }}
    >
      <SearchIcon />
      <Text style={{ color: t.muted, fontFamily: t.fonts?.body, fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
}

export interface ProfileButtonProps {
  name: string;
  label: string;
  onPress: () => void;
  testID?: string;
}

export function ProfileButton({ name, label, onPress, testID }: ProfileButtonProps) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <Avatar initial={initialOf(name)} tint={{ bg: t.accent2[300], fg: t.accent2[800] }} size={48} />
    </Pressable>
  );
}

export interface FilterButtonProps {
  title: string;
  onPress: () => void;
  testID?: string;
}

export function FilterButton({ title, onPress, testID }: FilterButtonProps) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="flex-none flex-row items-center gap-sm rounded-full px-4.25 py-2.75"
      style={{ backgroundColor: t.accent.DEFAULT }}
    >
      <Icon name="filter" size={16} color={t.accentFg} />
      <Text style={{ color: t.accentFg, fontFamily: t.fonts?.bold, fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

export interface SortOption<T extends string | number> {
  value: T;
  label: string;
  a11yLabel: string;
}

export interface SortBarProps<T extends string | number> {
  title: string;
  options: readonly SortOption<T>[];
  value: T;
  onChange: (value: T) => void;
  testID?: string;
}

export function SortBar<T extends string | number>({ title, options, value, onChange, testID }: SortBarProps<T>) {
  const t = useTheme();
  return (
    <View testID={testID} className="flex-row items-center gap-2.25">
      <Text style={{ color: t.muted, fontFamily: t.fonts?.bold, fontSize: 13 }}>{title}</Text>
      {options.map((option) => {
        const active = option.value === value;
        const choose = () => onChange(option.value);
        return (
          <Pressable
            key={String(option.value)}
            {...pressA11y("button", { selected: active }, choose)}
            accessibilityLabel={option.a11yLabel}
            onPress={choose}
            className="rounded-full px-3.25 py-1.5"
            style={active ? { backgroundColor: t.accent[200] } : undefined}
          >
            <Text style={{ color: active ? t.accent[800] : t.muted, fontFamily: t.fonts?.bold, fontSize: 13 }}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface WeekPlanCardProps {
  title: string;
  summary: string;
  onPress: () => void;
  testID?: string;
}

export function WeekPlanCard({ title, summary, onPress, testID }: WeekPlanCardProps) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center gap-lg rounded-2xl px-5 py-4.5"
      style={{ backgroundColor: t.accent2[200] }}
    >
      <View className="flex-1">
        <Text style={{ color: t.text, fontFamily: t.fonts?.display, fontSize: 17, lineHeight: 19 }}>{title}</Text>
        <Text className="mt-xs" style={{ color: t.accent2[800], fontFamily: t.fonts?.semibold, fontSize: 13.5 }}>
          {summary}
        </Text>
      </View>
      <Icon name="forward" size={22} color={t.accent2[800]} />
    </Pressable>
  );
}

export interface LinkCardProps {
  title: string;
  onPress: () => void;
  testID?: string;
}

export function LinkCard({ title, onPress, testID }: LinkCardProps) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center justify-between rounded-2xl border-2 border-dashed px-5 py-3.75"
      style={{ borderColor: t.neutral[400] }}
    >
      <Text numberOfLines={2} className="flex-1" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold, fontSize: 14.5 }}>
        {title}
      </Text>
      <Icon name="forward" size={18} color={t.neutral[700]} />
    </Pressable>
  );
}
