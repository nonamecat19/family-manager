import { Pressable, Text } from "react-native";
import type { ReactNode } from "react";

import { useTheme } from "./theme.tsx";

export function Display({
  children,
  size = 28,
  className = "",
}: {
  children: ReactNode;
  size?: number;
  className?: string;
}) {
  const t = useTheme();
  return (
    <Text
      className={className}
      style={{
        color: t.text,
        fontFamily: t.fonts?.display,
        fontSize: size,
        lineHeight: size * 1.12,
      }}
    >
      {children}
    </Text>
  );
}

export function TextLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <Text style={{ color: t.accent[700], fontSize: 13.5, fontWeight: "500", textAlign: "center", fontFamily: t.fonts?.medium }}>
        {label}
      </Text>
    </Pressable>
  );
}
