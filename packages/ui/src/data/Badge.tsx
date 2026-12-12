import { Text, View } from "react-native";

import { useTheme } from "../theme.tsx";

export type BadgeTone = "neutral" | "accent" | "danger";

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
}

export function Badge({ label, tone = "neutral" }: BadgeProps) {
  const t = useTheme();
  const bg = tone === "accent" ? t.accent[800] : tone === "danger" ? t.danger : t.neutral[800];
  const fg = tone === "accent" ? t.accent[200] : tone === "danger" ? t.dangerFg : t.neutral[300];
  return (
    <View style={{ backgroundColor: bg, borderRadius: t.radius.sm, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: "600", fontFamily: t.fonts?.semibold }}>{label}</Text>
    </View>
  );
}
