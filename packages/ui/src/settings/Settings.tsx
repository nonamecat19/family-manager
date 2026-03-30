import type { ReactNode } from "react";
import { Platform, Switch, Text, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { space, type Space } from "../layout/responsive.ts";
import { useTheme } from "../theme.tsx";

export interface SettingsSectionProps {
  title: string;
  hint?: string;
  children?: ReactNode;
  testID?: string;
}

export function SettingsSection({ title, hint, children, testID }: SettingsSectionProps) {
  const t = useTheme();
  return (
    <View testID={testID}>
      <Text accessibilityRole="header" className="mb-2.75 text-12 uppercase tracking-[1.2px]" style={{ color: t.muted, fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
      {hint ? (
        <Text className="mb-3 text-14 leading-[21px]" style={{ color: t.muted, fontFamily: t.fonts?.body }}>
          {hint}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export type SettingsListInset = "none" | "rows" | "content";

export interface SettingsListProps {
  children: ReactNode;
  inset?: SettingsListInset;
  gap?: Space;
  testID?: string;
}

const INSET: Record<SettingsListInset, string> = { none: "", rows: "py-xs", content: "py-3.5" };

export function SettingsList({ children, inset = "rows", gap = "none", testID }: SettingsListProps) {
  const t = useTheme();
  return (
    <View testID={testID} className={`rounded-2xl px-lg ${INSET[inset]}`} style={{ backgroundColor: t.neutral[100], gap: space(gap, "base") }}>
      {children}
    </View>
  );
}

export interface SettingsLinkRowProps {
  label: string;
  onPress: () => void;
  trailing?: ReactNode;
  icon?: IconName;
  iconTone?: "neutral" | "accent";
  meta?: string;
  testID?: string;
}

export function SettingsLinkRow({ label, onPress, trailing, icon, iconTone = "neutral", meta, testID }: SettingsLinkRowProps) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      onPress={onPress}
      radius={t.radius.md}
      className="flex-row items-center gap-3.5 rounded-2xl px-lg py-3.5"
      style={{ backgroundColor: t.neutral[100] }}
    >
      {icon ? <Icon name={icon} size={18} color={iconTone === "accent" ? t.accent[600] : t.neutral[600]} /> : null}
      <View className="flex-1">
        <Text className="text-15.5" style={{ color: t.text, fontFamily: t.fonts?.bold }}>
          {label}
        </Text>
        {meta ? (
          <Text className="mt-0.5 text-12" style={{ color: t.muted, fontFamily: t.fonts?.body }}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing ?? <Icon name="forward" size={16} color={t.muted} />}
    </Touchable>
  );
}

export interface SettingsChoiceRowProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  divider?: boolean;
  testID?: string;
}

export function SettingsChoiceRow({ label, selected, onPress, divider = false, testID }: SettingsChoiceRowProps) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={label}
      selected={selected}
      onPress={onPress}
      radius={0}
      className={`flex-row items-center justify-between py-3.5 ${divider ? "border-b" : ""}`}
      style={{ borderColor: t.divider }}
    >
      <Text className="text-15.5" style={{ color: t.text, fontFamily: t.fonts?.bold }}>
        {label}
      </Text>
      {selected ? (
        <View className="h-[22px] w-[22px] items-center justify-center rounded-full" style={{ backgroundColor: t.accent.DEFAULT }}>
          <Icon name="check" size={12} color={t.accentFg} width={3.4} />
        </View>
      ) : null}
    </Touchable>
  );
}

const WRAP_ANYWHERE = (Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}) as object;

export interface SettingsToggleRowProps {
  label: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  divider?: boolean;
  indent?: number;
  testID?: string;
}

export function SettingsToggleRow({ label, value, onValueChange, disabled = false, divider = false, indent = 0, testID }: SettingsToggleRowProps) {
  const t = useTheme();
  return (
    <View
      className={`flex-row items-center justify-between gap-3 py-3.5 ${divider ? "border-b" : ""}`}
      style={{ borderColor: t.divider, paddingLeft: indent }}
    >
      <Text className="flex-1 text-15" style={{ minWidth: 0, color: t.text, fontFamily: t.fonts?.bold, ...WRAP_ANYWHERE }}>
        {label}
      </Text>
      <Switch
        testID={testID}
        accessibilityLabel={label}
        accessibilityState={{ checked: value, disabled }}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: t.neutral[300], true: t.accent.DEFAULT }}
        thumbColor={t.neutral[100]}
      />
    </View>
  );
}
