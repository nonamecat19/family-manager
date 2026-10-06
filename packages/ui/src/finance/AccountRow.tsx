import { Text as NativeText, View } from "react-native";

import { ListRow } from "../data/ListRow.tsx";
import { TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { IconBubble } from "./IconBubble.tsx";

export type AccountRowVariant = "shared" | "private" | "hidden";

export interface AccountRowProps {
  name: string;
  icon?: string | null;
  colorStep?: number;
  balance?: string;
  negative?: boolean;
  subtitle?: string;
  variant?: AccountRowVariant;
  onPress?: () => void;
  testID?: string;
}

export function AccountRow({ name, icon, colorStep = 0, balance, negative = false, subtitle, variant = "shared", onPress, testID }: AccountRowProps) {
  const t = useTheme();
  const shared = variant === "shared";
  return (
    <View
      style={{
        overflow: "hidden",
        borderRadius: t.radius.md,
        borderWidth: 1,
        borderStyle: shared ? "solid" : "dashed",
        borderColor: shared ? t.divider : t.neutral[400],
        backgroundColor: shared ? t.surface : t.bg,
      }}
    >
      <ListRow
        testID={testID}
        title={name}
        subtitle={subtitle}
        onPress={onPress}
        leading={<IconBubble icon={variant === "hidden" ? "lock-simple" : icon} colorStep={colorStep} quiet={!shared} size={34} />}
        trailing={
          balance ? (
            <NativeText style={{ color: negative ? t.danger : t.text, fontSize: 15, fontFamily: t.fonts?.semibold, ...TABULAR }}>{balance}</NativeText>
          ) : undefined
        }
      />
    </View>
  );
}
