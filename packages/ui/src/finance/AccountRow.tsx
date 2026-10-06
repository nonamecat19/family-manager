import { Text as NativeText, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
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
  const frame = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: t.radius.md,
    borderWidth: 1,
    borderStyle: shared ? ("solid" as const) : ("dashed" as const),
    borderColor: shared ? t.divider : t.neutral[400],
    backgroundColor: shared ? t.surface : t.bg,
  };
  const body = (
    <>
      <IconBubble icon={variant === "hidden" ? "lock-simple" : icon} colorStep={colorStep} quiet={!shared} size={34} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <NativeText numberOfLines={1} style={{ color: t.text, fontSize: 15, fontFamily: t.fonts?.semibold }}>
          {name}
        </NativeText>
        {subtitle ? (
          <NativeText numberOfLines={1} style={{ color: t.muted, fontSize: 13, fontFamily: t.fonts?.body }}>
            {subtitle}
          </NativeText>
        ) : null}
      </View>
      {balance ? (
        <NativeText style={{ color: negative ? t.danger : t.text, fontSize: 15, fontFamily: t.fonts?.semibold, ...TABULAR }}>{balance}</NativeText>
      ) : null}
    </>
  );
  return onPress ? (
    <Touchable testID={testID} onPress={onPress} radius={t.radius.md} style={frame}>
      {body}
    </Touchable>
  ) : (
    <View testID={testID} style={frame}>
      {body}
    </View>
  );
}
