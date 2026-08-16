import { Text, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { Icon } from "../icons.tsx";
import { Sheet } from "../overlays/Sheet.tsx";
import { useTheme } from "../theme.tsx";
import { Initials } from "./parts.tsx";
import { memberInitials, toggleAssignee, type TaskMemberView } from "./types.ts";

export interface AssigneePickerProps {
  visible: boolean;
  title: string;
  doneLabel: string;
  members: readonly TaskMemberView[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  onClose: () => void;
}

export function AssigneePicker({ visible, title, doneLabel, members, selected, onChange, onClose }: AssigneePickerProps) {
  const t = useTheme();
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={title}
      scroll
      testID="assignees"
      footer={<Button testID="assignees-done" title={doneLabel} onPress={onClose} />}
    >
      <View style={{ gap: 2 }}>
        {members.map((member, index) => {
          const checked = selected.includes(member.id);
          return (
            <Touchable
              key={member.id}
              testID={`assignee-${member.id}`}
              role="checkbox"
              checked={checked}
              onPress={() => onChange(toggleAssignee(selected, member.id))}
              radius={t.radius.sm}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: 56,
                paddingHorizontal: 12,
                paddingVertical: 10,
                backgroundColor: checked ? t.accentSoft : undefined,
              }}
            >
              <Initials text={memberInitials(member.name)} index={index} size={32} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 15.5, color: t.text, fontFamily: t.fonts?.bold }}>{member.name}</Text>
                <Text style={{ fontSize: 12, color: t.muted, fontFamily: t.fonts?.body }}>{member.email}</Text>
              </View>
              {checked ? <Icon name="check" size={22} color={t.accent[700]} /> : null}
            </Touchable>
          );
        })}
      </View>
    </Sheet>
  );
}
