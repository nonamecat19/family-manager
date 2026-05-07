import { Text, View } from "react-native";

import { useTheme } from "../theme.tsx";

const MAX_WIDTH = 320;

export function RailTip({ label, shown }: { label: string; shown: boolean }) {
  const t = useTheme();
  if (!shown) return null;
  return (
    <View
      aria-hidden
      pointerEvents="none"
      style={{ position: "absolute", top: 0, bottom: 0, left: "100%", width: MAX_WIDTH, flexDirection: "row", alignItems: "center", paddingLeft: 8 }}
    >
      <View
        testID="shell-rail-tip"
        style={{
          flexShrink: 1,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: t.divider,
          backgroundColor: t.surface,
          shadowColor: t.scrim,
          shadowOpacity: 0.18,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        }}
      >
        <Text style={{ color: t.text, fontSize: 13, lineHeight: 18, fontFamily: t.fonts?.medium }}>{label}</Text>
      </View>
    </View>
  );
}
