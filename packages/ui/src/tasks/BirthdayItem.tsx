import { Text, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { Badge } from "../data/Badge.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { assigneeTint } from "./parts.tsx";

export interface BirthdayView {
  id: string;
  name: string;
  date: string;
  showsAge: boolean;
  today?: string;
  countdown?: string;
  tint: number;
}

export interface BirthdayItemProps {
  birthday: BirthdayView;
  editLabel: string;
  deleteLabel: string;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function BirthdayItem({ birthday, editLabel, deleteLabel, onPress, onEdit, onDelete }: BirthdayItemProps) {
  const t = useTheme();
  const tint = assigneeTint(t, birthday.tint);
  const small = { fontSize: 13, color: t.muted, fontFamily: t.fonts?.body };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Touchable onPress={onPress} radius={t.radius.md} layer={false} style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: tint.bg }}>
          <Icon name="heart" size={22} color={tint.fg} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 15.5, color: t.text, fontFamily: t.fonts?.semibold }}>
              {birthday.name}
            </Text>
            {birthday.today ? <Badge label={birthday.today} tone="accent" /> : null}
          </View>
          <View style={{ marginTop: 4, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name="calendar-dots" size={14} color={t.muted} />
              <Text testID={birthday.showsAge ? "birthday-date-age" : "birthday-date"} style={small}>
                {birthday.date}
              </Text>
            </View>
            {birthday.countdown ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name="clock" size={14} color={t.muted} />
                <Text style={small}>{birthday.countdown}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Touchable>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <IconButton icon="pencil" label={editLabel} onPress={onEdit} color={t.muted} />
        <IconButton icon="trash" label={deleteLabel} onPress={onDelete} color={t.muted} />
      </View>
    </View>
  );
}
