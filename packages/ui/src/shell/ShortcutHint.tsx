import { Text, View } from "react-native";

import { useTheme } from "../theme.tsx";
import { shortcutLabel } from "./keys.ts";

export interface ShortcutHintProps {
  shortcut: string;
  apple?: boolean;
}

export function ShortcutHint({ shortcut, apple }: ShortcutHintProps) {
  const t = useTheme();
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={{
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        borderWidth: 1,
        borderColor: t.neutral[300],
        backgroundColor: t.neutral[100],
        paddingHorizontal: 6,
        paddingVertical: 2,
      }}
    >
      <Text style={{ color: t.muted, fontSize: 11, fontFamily: t.fonts?.medium }}>{shortcutLabel(shortcut, apple)}</Text>
    </View>
  );
}
