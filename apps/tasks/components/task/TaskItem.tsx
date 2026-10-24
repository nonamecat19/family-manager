import { Pressable, Text, View } from "react-native";
import { Priority, TaskStatus, type Task } from "@fm/api/tasks";

import { useTheme } from "@fm/ui";

import { useI18n } from "../i18n/index.tsx";
import { priorityLabel, dueLabel, memberInitials } from "./utils.tsx";

interface TaskItemProps {
  task: Task;
  memberColors: Map<string, { bg: string; fg: string }>;
  onPress: () => void;
  onToggle: () => void;
  disabled?: boolean;
}

export function TaskItem({ task, memberColors, onPress, onToggle, disabled = false }: TaskItemProps) {
  const t = useTheme();
  const { t: tr } = useI18n();
  const isDone = task.status === TaskStatus.DONE;
  const isOverdue = task.overdue;
  const assignees = task.assigneeUserIds.slice(0, 3);

  const priorityColors: Record<Priority, string> = {
    [Priority.UNSPECIFIED]: t.neutral[600],
    [Priority.LOW]: t.accent2.DEFAULT,
    [Priority.MEDIUM]: t.accent.DEFAULT,
    [Priority.HIGH]: t.danger,
    [Priority.URGENT]: t.danger,
  };

  const priorityBgColors: Record<Priority, string> = {
    [Priority.UNSPECIFIED]: t.neutral[200],
    [Priority.LOW]: t.accent2[200],
    [Priority.MEDIUM]: t.accent[200],
    [Priority.HIGH]: t.neutral[100],
    [Priority.URGENT]: t.neutral[100],
  };

  const priorityColor = priorityColors[task.priority];
  const priorityBg = priorityBgColors[task.priority];

  return (
    <Pressable
      testID={`task-${task.id}`}
      accessibilityRole="button"
      accessibilityLabel={task.title}
      accessibilityState={{ selected: isDone }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-start gap-3"
    >
      <Pressable
        testID={`task-toggle-${task.id}`}
        accessibilityRole="button"
        accessibilityLabel={isDone ? tr("tasks.reopenTask") : tr("tasks.markDone")}
        accessibilityState={{ selected: isDone }}
        disabled={disabled}
        onPress={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        hitSlop={12}
        className={`h-6 w-6 flex-none items-center justify-center rounded-full mt-1.5 ${isDone ? "bg-accent" : "border-2 border-neutral-400"}`}
      >
        {isDone ? (
          <View className="h-3 w-3 rounded-full bg-white" />
        ) : null}
      </Pressable>

      <View className="flex-1 min-w-0">
        <View className="flex-row items-center gap-2">
          <Text
            className={`text-15.5 ${isDone ? "line-through text-neutral-500" : "text-fg"}`}
            style={{ fontFamily: t.fonts?.semibold }}
            numberOfLines={1}
          >
            {task.title}
          </Text>
          {task.priority !== Priority.UNSPECIFIED && task.priority !== Priority.MEDIUM ? (
            <View className="flex-none rounded-full px-2 py-0.5" style={{ backgroundColor: priorityBg }}>
              <Text className="text-11 font-fig-bold" style={{ color: priorityColor, fontFamily: t.fonts?.bold }}>
                {priorityLabel(task.priority)}
              </Text>
            </View>
          ) : null}
        </View>

        {task.notes ? (
          <Text className="mt-1 text-13 text-neutral-600 line-clamp-1" numberOfLines={1}>{task.notes}</Text>
        ) : null}

        <View className="mt-2 flex-row items-center gap-2.5 flex-wrap">
          {task.dueOn && (
            <View className="flex-row items-center gap-1">
              <Text className={`text-12 ${isOverdue && !isDone ? "text-error" : "text-neutral-600"}`}>
                {dueLabel(task.dueOn, task.dueTime, isOverdue)}
              </Text>
            </View>
          )}

          {assignees.length > 0 && (
            <View className="flex-row items-center gap-1 -ml-1">
              {assignees.map((userId, index) => {
                const color = memberColors.get(userId) ?? { bg: t.neutral[400], fg: t.neutral[100] };
                return (
                  <View
                    key={userId}
                    className="h-6 w-6 flex-none items-center justify-center rounded-full border-2 border-bg"
                    style={{
                      backgroundColor: color.bg,
                      marginLeft: index > 0 ? -8 : 0,
                      zIndex: assignees.length - index,
                    }}
                  >
                    <Text className="text-10 font-fig-bold" style={{ color: color.fg }}>
                      {memberInitials(userId)}
                    </Text>
                  </View>
                );
              })}
              {task.assigneeUserIds.length > 3 && (
                <View className="h-6 w-6 flex-none items-center justify-center rounded-full border-2 border-bg bg-neutral-200" style={{ marginLeft: -8 }}>
                  <Text className="text-10 font-fig-bold text-neutral-600">+{task.assigneeUserIds.length - 3}</Text>
                </View>
              )}
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}
