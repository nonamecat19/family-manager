import { Text, View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { useTheme } from "../theme.tsx";
import { DifficultyBadge, PriorityBadge } from "./badges.tsx";
import { AssigneeStack, DoneToggle } from "./parts.tsx";
import type { TaskDifficulty, TaskPriority, TaskView } from "./types.ts";

export interface TaskItemStrings {
  markDone: string;
  reopen: string;
  priority: Record<TaskPriority, string>;
  difficulty?: Record<TaskDifficulty, string>;
}

export interface TaskItemProps {
  task: TaskView;
  strings: TaskItemStrings;
  onPress: () => void;
  onToggle: () => void;
  disabled?: boolean;
  selected?: boolean;
}

export function TaskItem({ task, strings, onPress, onToggle, disabled = false, selected = false }: TaskItemProps) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        marginHorizontal: -8,
        marginVertical: -6,
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderRadius: t.radius.md,
        backgroundColor: selected ? t.accentSoft : undefined,
      }}
    >
      <View style={{ marginTop: 6 }}>
        <DoneToggle
          testID={`task-toggle-${task.id}`}
          done={task.done}
          label={task.done ? strings.reopen : strings.markDone}
          onPress={onToggle}
          disabled={disabled}
          size={24}
        />
      </View>
      <Touchable
        testID={`task-${task.id}`}
        disabled={disabled}
        current={selected ? true : undefined}
        onPress={onPress}
        radius={t.radius.sm}
        layer={false}
        style={{ flex: 1, minWidth: 0 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontSize: 15.5,
              color: task.done ? t.muted : t.text,
              textDecorationLine: task.done ? "line-through" : "none",
              fontFamily: t.fonts?.semibold,
            }}
          >
            {task.title}
          </Text>
          <PriorityBadge priority={task.priority} label={strings.priority[task.priority]} />
          {strings.difficulty && task.difficulty ? <DifficultyBadge difficulty={task.difficulty} label={strings.difficulty[task.difficulty]} /> : null}
        </View>
        {task.notes ? (
          <Text numberOfLines={1} style={{ marginTop: 4, fontSize: 13, color: t.muted, fontFamily: t.fonts?.body }}>
            {task.notes}
          </Text>
        ) : null}
        {task.due || task.assignees.length > 0 ? (
          <View style={{ marginTop: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            {task.due ? (
              <Text style={{ fontSize: 12, color: task.overdue && !task.done ? t.danger : t.muted, fontFamily: t.fonts?.body }}>{task.due}</Text>
            ) : null}
            <AssigneeStack assignees={task.assignees} size={24} />
          </View>
        ) : null}
      </Touchable>
    </View>
  );
}
