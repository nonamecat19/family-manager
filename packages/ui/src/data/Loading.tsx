import { ActivityIndicator, Text, View } from "react-native";

import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

export interface LoadingProps {
  label?: string;
}

export function Loading({ label }: LoadingProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: t.bg }}>
      <ActivityIndicator size="small" color={t.accent.DEFAULT} aria-label={label ?? tLabel("ui.loading")} />
      {label ? <Text style={{ color: t.muted, fontSize: 13, fontFamily: t.fonts?.body }}>{label}</Text> : null}
    </View>
  );
}
