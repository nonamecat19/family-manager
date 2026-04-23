import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { ReactNode } from "react";

import type { Theme } from "@fm/theme";

import type { Tint } from "./tokens.ts";
import { Button } from "./actions/Button.tsx";
import { Body, Title } from "./text/deprecated.tsx";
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

export function Card({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View
      style={{
        backgroundColor: t.surface,
        borderRadius: t.radius.md,
        borderWidth: 1,
        borderColor: t.divider,
        overflow: "hidden",
      }}
    >
      {children}
    </View>
  );
}

export function CardHeader({ title, action }: { title: string; action?: ReactNode }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 10,
        gap: 12,
      }}
    >
      <Text
        style={{ flexShrink: 1, color: t.muted, fontSize: 12, fontFamily: t.fonts?.medium, ...labelCase(t, 0.8) }}
      >
        {title}
      </Text>
      {action}
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
      }}
    >
      {children}
    </View>
  );
}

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

export type BadgeTone = "neutral" | "accent" | "danger";

export function Badge({ label, tone = "neutral" }: { label: string; tone?: BadgeTone }) {
  const t = useTheme();
  const bg = tone === "accent" ? t.accent[800] : tone === "danger" ? t.danger : t.neutral[800];
  const fg = tone === "accent" ? t.accent[200] : tone === "danger" ? t.dangerFg : t.neutral[300];
  return (
    <View style={{ backgroundColor: bg, borderRadius: t.radius.sm, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color: fg, fontSize: 11, fontWeight: "600", fontFamily: t.fonts?.semibold }}>{label}</Text>
    </View>
  );
}

function labelCase(t: Theme, tracking: number) {
  return (t.labelCase ?? "uppercase") === "sentence"
    ? ({ textTransform: "none", letterSpacing: 0 } as const)
    : ({ textTransform: "uppercase", letterSpacing: tracking } as const);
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

export function Loading({ label }: { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: t.bg }}>
      <ActivityIndicator size="small" color={t.accent.DEFAULT} />
      {label ? <Text style={{ color: t.neutral[500], fontSize: 13, fontFamily: t.fonts?.body }}>{label}</Text> : null}
    </View>
  );
}

export interface EmptyStateProps {
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
  testID?: string;
}

export function EmptyState({ title, body, action, testID }: EmptyStateProps) {
  return (
    <View testID={testID} style={{ alignItems: "center", gap: 10, paddingVertical: 32, paddingHorizontal: 24 }}>
      <Title>{title}</Title>
      {body ? <Body>{body}</Body> : null}
      {action ? <Button title={action.label} tone="quiet" onPress={action.onPress} /> : null}
    </View>
  );
}
