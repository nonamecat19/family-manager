import { useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";

import { Touchable, type HostNode } from "../actions/Touchable.tsx";
import { CheckIcon, Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { FormField } from "./FormField.tsx";
import { inputTreatment } from "./TextField.tsx";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string> {
  label: string;
  options: readonly SelectOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
  testID?: string;
}

interface Anchor {
  top: number;
  above: number;
  left: number;
  width: number;
}

export function Select<T extends string>({
  label,
  options,
  value,
  onChange,
  placeholder,
  hint,
  error,
  disabled = false,
  testID,
}: SelectProps<T>) {
  const t = useTheme();
  const window = useWindowDimensions();
  const trigger = useRef<HostNode | null>(null);
  const rows = useRef(new Map<T, HostNode | null>());
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [listHeight, setListHeight] = useState(0);
  const chosen = options.find((option) => option.value === value);
  const enabled = options.filter((option) => !option.disabled);

  const open = () => {
    trigger.current?.measureInWindow?.((x, y, width, height) => {
      setListHeight(0);
      setAnchor({ top: y + height + 4, above: y - 4, left: x, width });
    });
  };

  const close = () => {
    setAnchor(null);
    setTimeout(() => trigger.current?.focus?.(), 0);
  };

  useEffect(() => {
    if (!anchor) return;
    const target = chosen && !chosen.disabled ? chosen.value : enabled[0]?.value;
    if (target === undefined) return;
    const timer = setTimeout(() => rows.current.get(target)?.focus?.(), 0);
    return () => clearTimeout(timer);
  }, [anchor]);

  const move = (from: T, key: string) => {
    const at = enabled.findIndex((option) => option.value === from);
    const next =
      key === "ArrowDown"
        ? enabled[Math.min(enabled.length - 1, at + 1)]
        : key === "ArrowUp"
          ? enabled[Math.max(0, at - 1)]
          : key === "Home"
            ? enabled[0]
            : key === "End"
              ? enabled[enabled.length - 1]
              : undefined;
    if (!next) return false;
    rows.current.get(next.value)?.focus?.();
    return true;
  };

  const below = anchor ? window.height - anchor.top - 16 : 0;
  const upward = anchor !== null && listHeight > below && anchor.above - 16 > below;
  const room = anchor ? Math.max(120, upward ? anchor.above - 16 : below) : 0;
  const top = anchor ? (upward ? anchor.above - Math.min(listHeight, room) : anchor.top) : 0;

  return (
    <FormField label={label} hint={hint} error={error}>
      {(a11y, invalid) => (
        <>
          <Touchable
            hostRef={(node) => {
              trigger.current = node;
            }}
            testID={testID}
            label={chosen ? `${label}: ${chosen.label}` : placeholder ? `${label}: ${placeholder}` : label}
            expanded={anchor !== null}
            hint={a11y.accessibilityHint}
            popup="listbox"
            disabled={disabled}
            onPress={open}
            radius={t.radius.sm}
            style={{
              ...inputTreatment(t, invalid),
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              minHeight: 44,
              opacity: disabled ? 0.5 : 1,
            }}
            describedBy={a11y["aria-describedby"]}
            invalid={invalid}
          >
            <Text
              numberOfLines={1}
              style={{ flex: 1, color: chosen ? t.text : t.neutral[700], fontSize: 15, fontFamily: t.fonts?.body }}
            >
              {chosen?.label ?? placeholder ?? ""}
            </Text>
            <Icon name="caret-down" size={16} color={t.neutral[700]} />
          </Touchable>
          <Modal transparent visible={anchor !== null} onRequestClose={close} animationType="none" {...(Platform.OS === "web" ? ({ "aria-label": label } as object) : null)}>
            <Pressable accessible={false} focusable={false} onPress={close} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
            {anchor ? (
              <View
                testID={testID ? `${testID}-options` : undefined}
                {...(Platform.OS === "web" ? ({ role: "listbox" } as object) : null)}
                onLayout={(event) => setListHeight(event.nativeEvent.layout.height)}
                accessibilityLabel={label}
                style={{
                  position: "absolute",
                  top,
                  opacity: listHeight === 0 ? 0 : 1,
                  left: anchor.left,
                  width: anchor.width,
                  maxHeight: room,
                  borderRadius: t.radius.md,
                  backgroundColor: t.surface,
                  borderWidth: 1,
                  borderColor: t.divider,
                  shadowColor: t.scrim,
                  shadowOpacity: 0.18,
                  shadowRadius: 16,
                  shadowOffset: { width: 0, height: 6 },
                  elevation: 6,
                  overflow: "hidden",
                }}
              >
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingVertical: 6 }}>
                  {options.map((option) => {
                    const selected = option.value === value;
                    return (
                      <Touchable
                        key={option.value}
                        hostRef={(node) => {
                          rows.current.set(option.value, node);
                        }}
                        testID={testID ? `${testID}-${option.value}` : undefined}
                        role="option"
                        label={option.label}
                        selected={selected}
                        disabled={option.disabled}
                        onKeyDown={(event) => {
                          if (move(option.value, event.nativeEvent.key)) event.preventDefault?.();
                          if (event.nativeEvent.key === "Tab") close();
                        }}
                        onPress={() => {
                          onChange(option.value);
                          close();
                        }}
                        radius={0}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          minHeight: 44,
                          paddingHorizontal: 14,
                          backgroundColor: selected ? t.accentSoft : "transparent",
                          opacity: option.disabled ? 0.4 : 1,
                        }}
                      >
                        <Text style={{ flex: 1, color: t.text, fontSize: 15, fontFamily: t.fonts?.body }}>{option.label}</Text>
                        {selected ? <CheckIcon size={16} color={t.accent[800]} /> : null}
                      </Touchable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
          </Modal>
        </>
      )}
    </FormField>
  );
}
