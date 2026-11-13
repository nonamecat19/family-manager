import { forwardRef, type ComponentRef, useState } from "react";
import { Platform, Text, TextInput, View } from "react-native";

import { useTheme } from "../theme.tsx";
import { FormField } from "./FormField.tsx";
import { inputTreatment, type TextFieldProps } from "./TextField.tsx";

type InputHandle = ComponentRef<typeof TextInput>;

export function cleanAmount(text: string, decimals = 2): string {
  const kept = text.replace(/[^\d.,]/g, "");
  const at = kept.search(/[.,]/);
  if (at === -1) return kept;
  const whole = kept.slice(0, at);
  const fraction = kept.slice(at + 1).replace(/[.,]/g, "");
  return decimals > 0 ? `${whole}${kept[at]}${fraction.slice(0, decimals)}` : whole;
}

export function parseAmount(text: string): number | null {
  const normalized = cleanAmount(text, Number.POSITIVE_INFINITY).replace(",", ".");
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
                const next = cleanAmount(text, decimals);
                onChangeAmount(next, parseAmount(next));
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
