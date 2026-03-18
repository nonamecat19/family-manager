import { Text, View } from "react-native";

import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export function SyncState({ label, failed = false }: { label: string; failed?: boolean }) {
  const t = useTheme();
  return (
    <View testID={failed ? "sync-failed" : "sync-state"} accessibilityLiveRegion="polite" className="flex-row items-center gap-1.5">
      <Icon name={failed ? "cloud-slash" : "cloud-check"} size={14} color={failed ? t.neutral[700] : t.accent[600]} />
      <Text className="text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {label}
      </Text>
    </View>
  );
}
