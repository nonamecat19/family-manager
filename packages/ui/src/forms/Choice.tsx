import { useId, useRef } from "react";
import { Platform, Switch as NativeSwitch, Text, View } from "react-native";

import { Touchable, type HostNode } from "../actions/Touchable.tsx";
import { CheckIcon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
  disabled?: boolean;
  testID?: string;
}

function ChoiceText({
  label,
  hint,
  hintId,
  dim = false,
  hidden = false,
}: {
  label: string;
  hint?: string;
  hintId?: string;
  dim?: boolean;
  hidden?: boolean;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      style={{ flex: 1, minWidth: 0, gap: 2 }}
    >
      <Text
        style={{
          color: dim ? t.muted : t.text,
          fontSize: 15,
          fontFamily: t.fonts?.semibold,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
      {hint ? (
        <Text
          nativeID={hintId}
          style={{ color: t.muted, fontSize: 13, fontFamily: t.fonts?.body }}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  hint,
  disabled = false,
  testID,
}: CheckboxProps) {
  const t = useTheme();
  const hintId = `checkbox-hint-${useId().replace(/[^\w-]/g, "")}`;
  return (
    <Touchable
      testID={testID}
      role="checkbox"
      label={label}
      hint={hint}
      describedBy={hint ? hintId : undefined}
      checked={checked}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      radius={t.radius.sm}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 44,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 2,
          alignItems: "center",
          justifyContent: "center",
          borderColor: checked ? t.accent.DEFAULT : t.neutral[700],
          backgroundColor: checked ? t.accent.DEFAULT : "transparent",
        }}
      >
        {checked ? <CheckIcon size={14} color={t.accentFg} /> : null}
      </View>
      <ChoiceText label={label} hint={hint} hintId={hintId} />
    </Touchable>
  );
}

export interface SwitchProps {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  hint?: string;
  disabled?: boolean;
  testID?: string;
}

export function Switch({
  label,
  value,
  onValueChange,
  hint,
  disabled = false,
  testID,
}: SwitchProps) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 44,
      }}
    >
      <ChoiceText
        label={label}
        hint={hint}
        dim={disabled}
        hidden={Platform.OS !== "web"}
      />
      <NativeSwitch
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ checked: value, disabled }}
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: t.neutral[600], true: t.accent.DEFAULT }}
        thumbColor={t.neutral[100]}
        {...(Platform.OS === "web"
          ? { activeThumbColor: t.neutral[100] }
          : null)}
      />
    </View>
  );
}

export interface RadioOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export interface RadioGroupProps<T extends string> {
  label: string;
  options: readonly RadioOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  testID?: string;
}

export function RadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  testID,
}: RadioGroupProps<T>) {
  const t = useTheme();
  const nodes = useRef(new Map<T, HostNode | null>());
  const groupId = `radio-hint-${useId().replace(/[^\w-]/g, "")}`;
  const enabled = options.filter((option) => !option.disabled);
  const current =
    enabled.find((option) => option.value === value)?.value ??
    enabled[0]?.value ??
    null;
  const step = (from: T, key: string) => {
    const at = enabled.findIndex((option) => option.value === from);
    const next =
      key === "ArrowDown" || key === "ArrowRight"
        ? enabled[(at + 1) % enabled.length]
        : key === "ArrowUp" || key === "ArrowLeft"
          ? enabled[(at - 1 + enabled.length) % enabled.length]
          : undefined;
    if (!next) return false;
    onChange(next.value);
    nodes.current.get(next.value)?.focus?.();
    return true;
  };
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ gap: 4 }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Touchable
            key={option.value}
            hostRef={(node) => {
              nodes.current.set(option.value, node);
            }}
            testID={testID ? `${testID}-${option.value}` : undefined}
            role="radio"
            label={option.label}
            hint={option.hint}
            describedBy={option.hint ? `${groupId}-${option.value}` : undefined}
            checked={selected}
            disabled={option.disabled}
            focusable={option.value === current}
            onKeyDown={(event) => {
              if (step(option.value, event.nativeEvent.key))
                event.preventDefault?.();
            }}
            onPress={() => onChange(option.value)}
            radius={t.radius.sm}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              minHeight: 44,
              opacity: option.disabled ? 0.5 : 1,
            }}
          >
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: 2,
                alignItems: "center",
                justifyContent: "center",
                borderColor: selected ? t.accent.DEFAULT : t.neutral[700],
              }}
            >
              {selected ? (
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: t.accent.DEFAULT,
                  }}
                />
              ) : null}
            </View>
            <ChoiceText
              label={option.label}
              hint={option.hint}
              hintId={`${groupId}-${option.value}`}
            />
          </Touchable>
        );
      })}
    </View>
  );
}
