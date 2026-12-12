import type { ReactNode } from "react";
import { Platform, Pressable, Switch, Text, View } from "react-native";

import { Icon, type IconName } from "./icons.tsx";
import { useTheme } from "./theme.tsx";
import { pressA11y } from "./actions/pressA11y.ts";

export function SettingsSection({
  title,
  hint,
  children,
  className = "",
}: {
  title: string;
  hint?: string;
  children?: ReactNode;
  className?: string;
}) {
  const t = useTheme();
  return (
    <View className={className}>
      <Text className="mb-2.75 text-12 uppercase tracking-[1.2px]" style={{ color: t.muted, fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
      {hint ? (
        <Text
          className="mb-3 text-14 leading-[21px]"
          style={{ color: t.muted, fontFamily: t.fonts?.body }}
        >
          {hint}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

export function SettingsGroup({ children, className = "" }: { children: ReactNode; className?: string }) {
  const t = useTheme();
  return (
    <View className={`rounded-2xl px-lg ${className}`} style={{ backgroundColor: t.neutral[100] }}>
      {children}
    </View>
  );
}

export function SettingsLinkRow({
  label,
  onPress,
  trailing,
  icon,
  iconTone = "neutral",
  meta,
  className = "",
}: {
  label: string;
  onPress: () => void;
  trailing?: ReactNode;
  icon?: IconName;
  iconTone?: "neutral" | "accent";
  meta?: string;
  className?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={meta ? undefined : label}
      onPress={onPress}
      className={`flex-row items-center gap-3.5 rounded-2xl px-lg py-3.5 ${className}`}
      style={{ backgroundColor: t.neutral[100] }}
    >
      {icon ? (
        <Icon name={icon} size={18} color={iconTone === "accent" ? t.accent[600] : t.neutral[600]} />
      ) : null}
      <View className="flex-1">
        <Text className="text-15.5" style={{ color: t.text, fontFamily: t.fonts?.bold }}>
          {label}
        </Text>
        {meta ? (
          <Text
            className="mt-0.5 text-12"
            style={{ color: t.muted, fontFamily: t.fonts?.body }}
          >
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing ?? <Icon name="forward" size={16} color={t.muted} />}
    </Pressable>
  );
}

export function SettingsChoiceRow({
  label,
  selected,
  onPress,
  divider = false,
  testID,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  divider?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      testID={testID}
      {...pressA11y("button", { selected })}
      accessibilityLabel={label}
      onPress={onPress}
      className={`flex-row items-center justify-between py-3.5 ${divider ? "border-b" : ""}`}
      style={{ borderColor: t.divider }}
    >
      <Text className="text-15.5" style={{ color: t.text, fontFamily: t.fonts?.bold }}>
        {label}
      </Text>
      {selected ? (
        <View
          className="h-[22px] w-[22px] items-center justify-center rounded-full"
          style={{ backgroundColor: t.accent.DEFAULT }}
        >
          <CheckMark />
        </View>
      ) : null}
    </Pressable>
  );
}

function CheckMark() {
  const t = useTheme();
  return <Icon name="check" size={12} color={t.accentFg} width={3.4} />;
}

const WRAP_ANYWHERE = (Platform.OS === "web" ? { overflowWrap: "anywhere" } : {}) as object;

export function SettingsToggleRow({
  label,
  value,
  onValueChange,
  disabled = false,
  divider = false,
  indent = 0,
}: {
  label: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  divider?: boolean;
  indent?: number;
}) {
  const t = useTheme();
  return (
    <View
      className={`flex-row items-center justify-between gap-3 py-3.5 ${divider ? "border-b" : ""}`}
      style={{ borderColor: t.divider, paddingLeft: indent }}
    >
      <Text
        className="flex-1 text-15"
        style={{ minWidth: 0, color: t.text, fontFamily: t.fonts?.bold, ...WRAP_ANYWHERE }}
      >
        {label}
      </Text>
      <Switch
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
