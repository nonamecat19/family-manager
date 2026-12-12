import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Icon } from "../icons.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { FitText } from "./FitText.tsx";

export interface ListRowProps {
  title: string;
  subtitle?: string;
  meta?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  chevron?: boolean;
  label?: string;
  divider?: boolean;
  testID?: string;
}

const TEXT_BASIS = 104;

const ROW: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 10 };

export function ListRow({
  title,
  subtitle,
  meta,
  leading,
  trailing,
  onPress,
  onLongPress,
  selected,
  disabled = false,
  chevron = false,
  label,
  divider = false,
  testID,
}: ListRowProps) {
  const t = useTheme();
  const body = (
    <>
      {leading ? <View style={{ flexShrink: 0 }}>{leading}</View> : null}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 2 }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: TEXT_BASIS, minWidth: 0, gap: 2 }}>
          <Text variant="title">{title}</Text>
          {subtitle ? (
            <Text variant="small" tone="muted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {meta ? (
          <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: "100%" }}>
            <FitText size={13} align="right" font={{ color: t.muted, fontFamily: t.fonts?.body }}>
              {meta}
            </FitText>
          </View>
        ) : null}
      </View>
      {chevron ? <Icon name="forward" size={16} color={t.muted} /> : null}
    </>
  );
  const edge: ViewStyle | null = divider ? { borderBottomWidth: 1, borderColor: t.divider } : null;
  const tint: ViewStyle | null = selected ? { backgroundColor: t.accentSoft } : null;
  if (!onPress && !onLongPress) {
    return (
      <View testID={testID} style={[ROW, edge, tint]}>
        {body}
        {trailing}
      </View>
    );
  }
  return (
    <View style={[{ flexDirection: "row", alignItems: "center" }, edge, tint]}>
      <Touchable
        testID={testID}
        label={label}
        onPress={onPress}
        onLongPress={onLongPress}
        selected={selected}
        disabled={disabled}
        radius={0}
        style={[ROW, { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }, disabled ? { opacity: 0.5 } : null]}
      >
        {body}
      </Touchable>
      {trailing ? <View style={{ flexShrink: 0, paddingRight: 16 }}>{trailing}</View> : null}
    </View>
  );
}
