import { Text, View } from "react-native";

import { InlineAction } from "../actions/deprecated.tsx";
import { useTheme } from "../theme.tsx";

export interface ConflictChoiceProps {
  message: string;
  keepLabel: string;
  discardLabel: string;
  bothLabel: string;
  onKeep: () => void;
  onDiscard: () => void;
  onKeepBoth: () => void;
}

export function ConflictChoice({
  message,
  keepLabel,
  discardLabel,
  bothLabel,
  onKeep,
  onDiscard,
  onKeepBoth,
}: ConflictChoiceProps) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="alert"
      className="gap-xs rounded-xl border px-3 py-sm"
      style={{ borderColor: t.accent.DEFAULT }}
    >
      <Text className="text-12" style={{ color: t.accent[700], fontFamily: t.fonts?.semibold }}>
        {message}
      </Text>
      <View className="flex-row flex-wrap items-center gap-3.5">
        <InlineAction label={keepLabel} onPress={onKeep} />
        <InlineAction label={discardLabel} onPress={onDiscard} />
        <InlineAction label={bothLabel} onPress={onKeepBoth} />
      </View>
    </View>
  );
}
