import { useEffect, useId, useRef, type ReactNode } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";

import type { Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";

export interface FieldA11y {
  accessibilityLabel?: string;
  accessibilityHint?: string;
  nativeID?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
}

export interface FormFieldProps {
  label?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  className?: string;
  testID?: string;
  children: (a11y: FieldA11y, invalid: boolean) => ReactNode;
}

export function labelCase(t: Theme, tracking: number) {
  return (t.labelCase ?? "uppercase") === "sentence"
    ? ({ textTransform: "none", letterSpacing: 0 } as const)
    : ({ textTransform: "uppercase", letterSpacing: tracking } as const);
}

export function FieldLabel({ label }: { label: string }) {
  const t = useTheme();
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        color: t.muted,
        fontSize: 12,
        fontFamily: t.fonts?.medium,
        ...labelCase(t, 0.6),
      }}
    >
      {label}
    </Text>
  );
}

export function FormField({
  label,
  hint,
  error,
  required,
  className = "",
  testID,
  children,
}: FormFieldProps) {
  const t = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const invalid = error != null && error !== "";
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const described = [hint ? hintId : null, invalid ? errorId : null]
    .filter(Boolean)
    .join(" ");
  const spoken = [invalid ? error : null, hint].filter(Boolean).join(". ");
  const a11y: FieldA11y = { accessibilityLabel: label };
  if (spoken) a11y.accessibilityHint = spoken;
  if (Platform.OS === "web") {
    if (invalid) a11y["aria-invalid"] = true;
    if (described) a11y["aria-describedby"] = described;
    if (required) a11y["aria-required"] = true;
  }
  const native = Platform.OS !== "web";
  const shown = useRef(error);
  useEffect(() => {
    if (Platform.OS === "ios" && invalid && error && error !== shown.current)
      AccessibilityInfo.announceForAccessibility(error);
    shown.current = error;
  }, [invalid, error]);
  return (
    <View testID={testID} className={className} style={{ gap: 6 }}>
      {label ? <FieldLabel label={label} /> : null}
      {children(a11y, invalid)}
      {hint ? (
        <Text
          nativeID={hintId}
          accessibilityElementsHidden={native}
          importantForAccessibility={native ? "no-hide-descendants" : "auto"}
          style={{ color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}
        >
          {hint}
        </Text>
      ) : null}
      {invalid ? (
        <Text
          nativeID={errorId}
          accessibilityLiveRegion="polite"
          accessibilityElementsHidden={native}
          importantForAccessibility={native ? "no-hide-descendants" : "auto"}
          style={{ color: t.danger, fontSize: 12, fontFamily: t.fonts?.body }}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
