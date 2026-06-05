import { Pressable, Text } from "react-native";

import { useTheme } from "../theme.tsx";

export function Chip({
  label,
  active,
  onPress,
  tone = "accent",
  testID,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  tone?: "accent" | "accent2";
  testID?: string;
}) {
  const t = useTheme();
  const [edge, fill, ink] = !active
    ? [t.neutral[400], "transparent", t.neutral[700]]
    : tone === "accent2"
      ? [t.accent2[500], t.accent2[200], t.accent2[800]]
      : [t.accent.DEFAULT, t.accent.DEFAULT, t.accentFg];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      className="flex-none rounded-full border-[1.5px] px-3.75 py-sm"
      style={{ borderColor: edge, backgroundColor: fill }}
    >
      <Text className="text-13.5" style={{ color: ink, fontFamily: t.fonts?.bold }}>
        {label}
      </Text>
    </Pressable>
  );
}
