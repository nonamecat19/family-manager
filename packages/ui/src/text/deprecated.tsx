import type { ReactNode } from "react";
import { Text as NativeText } from "react-native";

import { useTheme } from "../theme.tsx";
import { Text, textStyle } from "./Text.tsx";

interface AliasProps {
  children: ReactNode;
}

export function Body({ children }: AliasProps) {
  return <Text variant="small" tone="muted">{children}</Text>;
}

export function Muted({ children }: AliasProps) {
  return <Text variant="note" tone="muted">{children}</Text>;
}

export function Title({ children }: AliasProps) {
  return <Text variant="title">{children}</Text>;
}

export function Caption({ children }: AliasProps) {
  const t = useTheme();
  return <NativeText style={textStyle(t, "caption", t.neutral[600])}>{children}</NativeText>;
}

export function Kicker({ children, className = "" }: AliasProps & { className?: string }) {
  const t = useTheme();
  return (
    <NativeText
      className={`text-12 uppercase tracking-[1.2px] ${className}`}
      style={{ color: t.neutral[600], fontFamily: t.fonts?.bold }}
    >
      {children}
    </NativeText>
  );
}
