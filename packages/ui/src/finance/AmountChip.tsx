import { Text as NativeText } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";

export interface AmountChipProps {
  label: string;
  amount?: string;
  icon?: IconName;
  selected?: boolean;
  dashed?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  testID?: string;
}

export function AmountChip({ label, amount, icon, selected = false, dashed = false, onPress, onLongPress, testID }: AmountChipProps) {
  const t = useTheme();
  const filled = !dashed && selected;
  const ink = filled ? t.accentFg : t.text;
  const mark = filled ? t.accentFg : t.accent[700];
  return (
    <Touchable
      testID={testID}
      selected={dashed ? undefined : selected}
      onPress={onPress}
      onLongPress={onLongPress}
      radius={999}
      style={{
        flexShrink: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: 36,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderWidth: 1,
        borderStyle: dashed ? "dashed" : "solid",
        borderColor: dashed ? t.neutral[500] : filled ? t.accent.DEFAULT : t.divider,
        backgroundColor: dashed ? "transparent" : filled ? t.accent.DEFAULT : t.surface,
      }}
    >
      {icon ? <Icon name={icon} size={15} color={mark} /> : null}
      <NativeText style={{ color: ink, fontSize: 13, fontFamily: t.fonts?.medium }}>{label}</NativeText>
      {amount ? <NativeText style={{ color: mark, fontSize: 13, fontFamily: t.fonts?.semibold, ...TABULAR }}>{amount}</NativeText> : null}
    </Touchable>
  );
}
