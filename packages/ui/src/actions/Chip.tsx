import { Text } from "react-native";

import { useTheme } from "../theme.tsx";
import { Touchable } from "./Touchable.tsx";

export function Chip({
  label,
  active,
  onPress,
  tone = "accent",
  disabled = false,
  testID,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  tone?: "accent" | "accent2";
  disabled?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const [edge, fill, ink] = !active
    ? [t.neutral[400], "transparent", t.neutral[700]]
    : tone === "accent2"
      ? [t.accent2[500], t.accent2[200], t.accent2[800]]
      : [t.accent.DEFAULT, t.accent.DEFAULT, t.accentFg];
  return (
    <Touchable
      testID={testID}
      label={label}
      pressed={active}
      disabled={disabled}
      onPress={onPress}
      radius={999}
      className={`max-w-full shrink rounded-full border-[1.5px] px-3.75 py-sm ${disabled ? "opacity-50" : ""}`}
      style={{ borderColor: edge, backgroundColor: fill }}
    >
      <Text className="text-center text-13.5" style={{ color: ink, fontFamily: t.fonts?.bold }}>
        {label}
      </Text>
    </Touchable>
  );
}
