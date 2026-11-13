import { forwardRef, type ComponentRef, useState } from "react";
import { Platform, Text, TextInput, View } from "react-native";

import { useTheme } from "../theme.tsx";
import { FormField } from "./FormField.tsx";
import { inputTreatment, type TextFieldProps } from "./TextField.tsx";

type InputHandle = ComponentRef<typeof TextInput>;

export function cleanAmountText(text: string, decimals = 2): string | null {
  const kept = text.replace(/[^\d.,]/g, "");
  const parts = kept.split(/[.,]/);
  if (parts.length === 1) return kept;
  const marks = kept.replace(/\d/g, "");
  const last = marks[marks.length - 1] ?? ".";
  const earlier = marks.slice(0, -1);
  const fraction = parts[parts.length - 1] ?? "";
  const whole = parts.slice(0, -1).join("");
  const middle = parts.slice(1, -1).every((group) => group.length === 3);
  if (parts.length > 2 && !middle) return null;
  if (parts.length > 2 && [...earlier].every((mark) => mark === last)) {
    return fraction.length === 3 ? `${whole}${fraction}` : null;
  }
  if (parts.length > 2 && new Set(earlier).size > 1) return null;
  if (decimals === 0) return parts.length === 2 && fraction.length === 3 ? `${whole}${fraction}` : null;
  if (fraction.length > decimals) return null;
  return `${whole}${last}${fraction}`;
}

export function parseAmountText(text: string): number | null {
  const cleaned = cleanAmountText(text, Number.POSITIVE_INFINITY);
  if (cleaned === null) return null;
  const normalized = cleaned.replace(",", ".");
  if (normalized === "" || normalized === ".") return null;
  const value = Number(normalized.startsWith(".") ? `0${normalized}` : normalized);
  return Number.isFinite(value) ? value : null;
}

export interface AmountFieldProps
  extends Omit<TextFieldProps, "value" | "onChangeText" | "keyboardType" | "inputMode" | "multiline"> {
  value: string;
  onChangeAmount: (text: string, amount: number | null) => void;
  decimals?: number;
  unit?: string;
}

export const AmountField = forwardRef<InputHandle, AmountFieldProps>(function AmountField(
  { label, hint, error, required, className = "", testID, value, onChangeAmount, decimals = 2, unit, onFocus, onBlur, ...input },
  ref,
) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <FormField label={label} hint={hint} error={error} required={required} className={className}>
      {(a11y, invalid) => {
        const treatment = inputTreatment(t, invalid);
        return (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              ...treatment,
              ...(focused && Platform.OS === "web"
                ? { outlineWidth: 2, outlineStyle: "solid" as const, outlineColor: t.accent[700], outlineOffset: 1 }
                : null),
            }}
          >
            <TextInput
              ref={ref}
              testID={testID}
              {...a11y}
              {...(unit && label ? { accessibilityLabel: `${label}, ${unit}` } : null)}
              {...input}
              value={value}
              onFocus={(event) => {
                setFocused(true);
                onFocus?.(event);
              }}
              onBlur={(event) => {
                setFocused(false);
                onBlur?.(event);
              }}
              onChangeText={(text) => {
                const next = cleanAmountText(text, decimals);
                if (next === null || next === value) return;
                onChangeAmount(next, parseAmountText(next));
              }}
              keyboardType="decimal-pad"
              inputMode="decimal"
              autoCorrect={false}
              placeholderTextColor={t.neutral[600]}
              style={{
                flex: 1,
                minWidth: 0,
                color: t.text,
                fontSize: 15,
                fontFamily: t.fonts?.body,
                fontVariant: ["tabular-nums"],
                padding: 0,
                ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null),
              }}
            />
            {unit ? (
              <Text
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={{ color: t.muted, fontSize: 15, fontFamily: t.fonts?.body, marginLeft: 8 }}
              >
                {unit}
              </Text>
            ) : null}
          </View>
        );
      }}
    </FormField>
  );
});
