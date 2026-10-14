import { Text, View } from "react-native";

import { useTheme } from "../theme.tsx";

export interface TagProps {
  label: string;
  tone?: "accent" | "accent2";
  testID?: string;
}

export function Tag({ label, tone = "accent", testID }: TagProps) {
  const t = useTheme();
  return (
    <View testID={testID} className="rounded-full px-2.5 py-0.75" style={{ backgroundColor: tone === "accent2" ? t.accent2[100] : t.accentSoft }}>
      <Text className="text-11" style={{ color: tone === "accent2" ? t.accent2[800] : t.accent[800], fontFamily: t.fonts?.semibold }}>
        {label}
      </Text>
    </View>
  );
}
