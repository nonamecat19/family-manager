import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../theme.tsx";

export function SettingsGroup({ children, className = "" }: { children: ReactNode; className?: string }) {
  const t = useTheme();
  return (
    <View className={`rounded-2xl px-lg ${className}`} style={{ backgroundColor: t.neutral[100] }}>
      {children}
    </View>
  );
}
