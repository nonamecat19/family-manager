import { Text, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { Card } from "../data/Card.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { DifficultyBadge, PriorityBadge } from "./badges.tsx";
import { AssigneeStack, DoneToggle } from "./parts.tsx";
import type { TaskDifficulty, TaskPriority, TaskView } from "./types.ts";

export interface TaskDetailStrings {
  edit: string;
  delete: string;
  markDone: string;
  markOpen: string;
  priority: Record<TaskPriority, string>;
  difficulty?: Record<TaskDifficulty, string>;
}

export interface TaskDetailProps {
  task: TaskView;
  strings: TaskDetailStrings;
  error?: string;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function TaskDetail({ task, strings, error, onToggle, onEdit, onDelete }: TaskDetailProps) {
  const t = useTheme();
  const toggleLabel = task.done ? strings.markOpen : strings.markDone;
  return (
    <Card padding="lg" gap="md">
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
        <DoneToggle done={task.done} label={toggleLabel} onPress={onToggle} size={32} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Text
              numberOfLines={2}
              style={{
                flexShrink: 1,
                fontSize: 19,
                color: task.done ? t.muted : t.text,
                textDecorationLine: task.done ? "line-through" : "none",
                fontFamily: t.fonts?.bold,
              }}
            >
              {task.title}
            </Text>
            <PriorityBadge priority={task.priority} label={strings.priority[task.priority]} />
            {strings.difficulty && task.difficulty ? <DifficultyBadge difficulty={task.difficulty} label={strings.difficulty[task.difficulty]} /> : null}
          </View>
          {task.notes ? <Text style={{ marginTop: 8, fontSize: 15, color: t.muted, fontFamily: t.fonts?.body }}>{task.notes}</Text> : null}
          {task.due || task.assignees.length > 0 ? (
            <View style={{ marginTop: 12, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              {task.due ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Icon name="calendar-dots" size={14} color={t.muted} />
                  <Text style={{ fontSize: 13, color: task.overdue && !task.done ? t.danger : t.muted, fontFamily: t.fonts?.body }}>{task.due}</Text>
                </View>
              ) : null}
              {task.assignees.length > 0 ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Icon name="user" size={14} color={t.muted} />
                  <AssigneeStack assignees={task.assignees} size={28} />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
      <View style={{ marginTop: 8, flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button title={strings.edit} tone="quiet" onPress={onEdit} />
        <Button title={toggleLabel} tone="quiet" onPress={onToggle} />
        <Button title={strings.delete} tone="quiet" onPress={onDelete} />
      </View>
      {error ? <ErrorText testID="task-action-error">{error}</ErrorText> : null}
    </Card>
  );
}
