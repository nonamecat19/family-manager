import type { ReactNode } from "react";
import { Platform, Text as NativeText, View, type ViewStyle } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { Badge } from "../data/Badge.tsx";
import { Divider } from "../layout/Divider.tsx";
import { Label } from "../text/Heading.tsx";
import { TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { IconBubble } from "./IconBubble.tsx";

export interface TransactionRowProps {
  title: string;
  meta: string;
  amount: string;
  icon?: string | null;
  colorStep?: number;
  memberName: string;
  memberIndex?: number;
  income?: boolean;
  badge?: string;
  onPress?: () => void;
  onDelete?: () => void;
  deleteHint?: string;
  divider?: boolean;
  testID?: string;
}

const ROW: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, minHeight: 52 };

export function TransactionRow({
  title,
  meta,
  amount,
  icon,
  colorStep = 0,
  memberName,
  memberIndex = 0,
  income = false,
  badge,
  onPress,
  onDelete,
  deleteHint,
  divider = true,
  testID,
}: TransactionRowProps) {
  const t = useTheme();
  const body = (
    <>
      <IconBubble icon={icon} colorStep={colorStep} size={32} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <NativeText numberOfLines={1} style={{ color: t.text, fontSize: 14, fontFamily: t.fonts?.medium }}>
          {title}
        </NativeText>
        <View style={{ marginTop: 2, flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Avatar name={memberName} index={memberIndex} size={14} />
          <NativeText numberOfLines={1} style={{ flexShrink: 1, color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>
            {meta}
          </NativeText>
          {badge ? <Badge label={badge} /> : null}
        </View>
      </View>
      <NativeText style={{ color: income ? t.income : t.text, fontSize: 14, fontFamily: t.fonts?.semibold, ...TABULAR }}>{amount}</NativeText>
    </>
  );
  const remove =
    Platform.OS === "web" && onDelete
      ? (event: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
          if (event.nativeEvent.key !== "Delete" && event.nativeEvent.key !== "Backspace") return;
          event.preventDefault?.();
          onDelete();
        }
      : undefined;
  return (
    <View>
      {onPress || onDelete ? (
        <Touchable testID={testID} hint={onDelete ? deleteHint : undefined} onPress={onPress} onLongPress={onDelete} onKeyDown={remove} radius={0} style={ROW}>
          {body}
        </Touchable>
      ) : (
        <View testID={testID} style={ROW}>
          {body}
        </View>
      )}
      {divider ? <Divider /> : null}
    </View>
  );
}

export interface TransactionDayProps {
  heading: string;
  children: ReactNode;
  testID?: string;
}

export function TransactionDay({ heading, children, testID }: TransactionDayProps) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ gap: 8 }}>
      <View style={{ paddingHorizontal: 6 }}>
        <Label>{heading}</Label>
      </View>
      <View style={{ overflow: "hidden", borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface }}>{children}</View>
    </View>
  );
}
