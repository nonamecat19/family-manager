import { Text } from "react-native";

import { useTheme } from "../theme.tsx";
import { Touchable } from "./Touchable.tsx";

function sidePadding(className: string, fallback: string): string {
  return /(^|\s)(p|px|pl|pr)-/.test(className) ? "" : fallback;
}

export function PrimaryButton({
  title,
  onPress,
  disabled = false,
  className = "",
  testID,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={title}
      disabled={disabled}
      onPress={onPress}
      radius={999}
      className={`items-center rounded-full py-3.75 ${sidePadding(className, "px-5")} ${disabled ? "opacity-50" : ""} ${className}`}
      style={{ backgroundColor: t.accent.DEFAULT }}
    >
      <Text className="text-center text-15.5" style={{ color: t.accentFg, fontFamily: t.fonts?.heavy }}>
        {title}
      </Text>
    </Touchable>
  );
}

export function OutlineButton({
  title,
  onPress,
  disabled = false,
  className = "",
  testID,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={title}
      disabled={disabled}
      onPress={onPress}
      radius={999}
      className={`flex-none items-center rounded-full border-2 px-5.5 py-3.25 ${disabled ? "opacity-50" : ""} ${className}`}
      style={{ borderColor: t.accent.DEFAULT }}
    >
      <Text className="text-center text-15.5" style={{ color: t.accent[700], fontFamily: t.fonts?.heavy }}>
        {title}
      </Text>
    </Touchable>
  );
}

export function DashedButton({
  title,
  onPress,
  className = "",
  testID,
}: {
  title: string;
  onPress: () => void;
  className?: string;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={title}
      onPress={onPress}
      radius={16}
      className={`items-center rounded-2xl border-2 border-dashed py-3.5 ${sidePadding(className, "px-4")} ${className}`}
      style={{ borderColor: t.neutral[400] }}
    >
      <Text className="text-center text-14.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
    </Touchable>
  );
}

export function PillButton({ title, onPress, testID }: { title: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={title}
      onPress={onPress}
      radius={999}
      className="items-center rounded-full py-3.25"
      style={{ backgroundColor: t.neutral[200] }}
    >
      <Text className="text-center text-14.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
    </Touchable>
  );
}

export function DangerLink({ title, onPress, testID }: { title: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Touchable testID={testID} label={title} onPress={onPress} radius={4} className="items-center pt-xs">
      <Text className="text-14" style={{ color: t.danger, fontFamily: t.fonts?.semibold }}>
        {title}
      </Text>
    </Touchable>
  );
}

export function InlineAction({
  label,
  onPress,
  tone = "accent",
  disabled = false,
  testID,
}: {
  label: string;
  onPress: () => void;
  tone?: "accent" | "danger";
  disabled?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  return (
    <Touchable
      testID={testID}
      label={label}
      disabled={disabled}
      onPress={onPress}
      radius={4}
      minSlop={8}
      style={{ opacity: disabled ? 0.4 : 1 }}
    >
      <Text
        style={{
          color: tone === "danger" ? t.danger : t.accent[700],
          fontSize: 13,
          fontWeight: "600",
          fontFamily: t.fonts?.semibold,
        }}
      >
        {label}
      </Text>
    </Touchable>
  );
}
