import { Text, View } from "react-native";

import type { Theme } from "@fm/theme";

import type { Tint } from "../tokens.ts";
import { useTheme } from "../theme.tsx";

export interface AvatarProps {
  name?: string;
  index?: number;
  initial?: string;
  tint?: Tint;
  size?: number;
}

export const BADGE_TEXT_MAX_SCALE = 1.3;

export function Avatar({ name, index = 0, initial, tint: explicitTint, size }: AvatarProps) {
  const t = useTheme();
  const tint = explicitTint ?? avatarTint(t, name ?? "", index);
  const decorative = initial !== undefined || explicitTint !== undefined;
  const text = initial ?? (name ? (name.trim()[0]?.toUpperCase() ?? "?") : "?");
  const box = size ?? (decorative ? 52 : 34);
  return (
    <View
      style={{
        width: box,
        height: box,
        borderRadius: box / 2,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tint.bg,
      }}
    >
      <Text
        maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE}
        style={{
          color: tint.fg,
          fontSize: decorative ? box * 0.35 : 13,
          fontWeight: decorative ? undefined : "600",
          fontFamily: decorative ? t.fonts?.display : t.fonts?.semibold,
        }}
      >
        {text}
      </Text>
    </View>
  );
}

function avatarTint(t: Theme, name: string, fallbackIndex: number): { bg: string; fg: string } {
  const key = name.trim().toLowerCase();
  const slots = [
    { bg: t.accent[800], fg: t.accent[200] },
    { bg: t.accent2[700], fg: t.accent2[100] },
    { bg: t.accent[700], fg: t.accent[100] },
    { bg: t.accent2[800], fg: t.accent2[200] },
    { bg: t.neutral[800], fg: t.neutral[200] },
  ];
  const slot = key === "" ? fallbackIndex : hash(key);
  return slots[slot % slots.length]!;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
