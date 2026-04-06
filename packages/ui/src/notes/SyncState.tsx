import { Text, View } from "react-native";

import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export function SyncState({ label, failed = false, testID, oneLine = false }: { label: string; failed?: boolean; testID?: string; oneLine?: boolean }) {
  const t = useTheme();
  return (
    <View testID={testID} accessibilityLiveRegion="polite" className="min-w-0 shrink flex-row items-center gap-1.5">
      <Icon name={failed ? "cloud-slash" : "cloud-check"} size={14} color={failed ? t.neutral[700] : t.accent[600]} />
      <Text numberOfLines={oneLine ? 1 : undefined} className="min-w-0 shrink text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {label}
      </Text>
    </View>
  );
}
