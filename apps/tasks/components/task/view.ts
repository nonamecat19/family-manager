import { Difficulty, Priority, TaskStatus, type Task } from "@fm/api/tasks";
import type { TaskChoice, TaskDetailStrings, TaskDifficulty, TaskFormStrings, TaskItemStrings, TaskMemberView, TaskPriority, TaskView } from "@fm/ui/tasks";

import { useI18n } from "../i18n/index.tsx";
import { assigneeInitials, dueWord } from "./wire.ts";

const PRIORITY_VIEW: Record<Priority, TaskPriority> = {
  [Priority.UNSPECIFIED]: "none",
  [Priority.LOW]: "low",
  [Priority.MEDIUM]: "medium",
  [Priority.HIGH]: "high",
  [Priority.URGENT]: "urgent",
};

const PRIORITY_VALUE: Record<TaskChoice, Priority> = {
  low: Priority.LOW,
  medium: Priority.MEDIUM,
  high: Priority.HIGH,
  urgent: Priority.URGENT,
};

const DIFFICULTY_VIEW: Record<Difficulty, TaskDifficulty> = {
  [Difficulty.UNSPECIFIED]: "none",
  [Difficulty.EASY]: "easy",
  [Difficulty.MEDIUM]: "medium",
  [Difficulty.HARD]: "hard",
};

const DIFFICULTY_VALUE: Record<TaskDifficulty, Difficulty> = {
  none: Difficulty.UNSPECIFIED,
  easy: Difficulty.EASY,
  medium: Difficulty.MEDIUM,
  hard: Difficulty.HARD,
};

export function difficultyView(difficulty: Difficulty | undefined): TaskDifficulty {
  return difficulty === undefined ? "none" : (DIFFICULTY_VIEW[difficulty] ?? "none");
}

export function difficultyValue(difficulty: TaskDifficulty): Difficulty {
  return DIFFICULTY_VALUE[difficulty];
}

export function priorityView(priority: Priority): TaskPriority {
  return PRIORITY_VIEW[priority] ?? "none";
}

export function priorityChoice(priority: Priority | undefined): TaskChoice {
  const view = priority === undefined ? "medium" : priorityView(priority);
  return view === "none" ? "medium" : view;
}

export function priorityValue(choice: TaskChoice): Priority {
  return PRIORITY_VALUE[choice];
}

export function tintsOf(members: readonly { userId: string }[]): (userId: string) => number | undefined {
  const order = new Map(members.map((member, index) => [member.userId, index]));
  return (userId) => order.get(userId);
}

export function memberViews(members: readonly { userId: string; displayName: string; email: string }[]): TaskMemberView[] {
  return members.map((member) => ({ id: member.userId, name: member.displayName, email: member.email }));
}

export function useTaskText() {
  const { t, format, locale } = useI18n();
  const priority: Record<TaskPriority, string> = {
    none: "",
    low: t("tasks.priority.low"),
    medium: t("tasks.priority.medium"),
    high: t("tasks.priority.high"),
    urgent: t("tasks.priority.urgent"),
  };
  const difficulty: Record<TaskDifficulty, string> = {
    none: t("tasks.difficulty.none"),
    easy: t("tasks.difficulty.easy"),
    medium: t("tasks.difficulty.medium"),
    hard: t("tasks.difficulty.hard"),
  };

  const due = (dueOn: string, dueTime: string, overdue: boolean): string | undefined => {
    if (!dueOn) return undefined;
    const when = dueWord(dueOn, overdue);
    const label = "word" in when ? t(`tasks.due.${when.word}`) : when.thisYear ? format.shortDate(when.date) : format.date(when.date);
    return dueTime ? `${label} ${dueTime.slice(0, 5)}` : label;
  };

  const view = (task: Task, members: readonly { userId: string; displayName: string }[]): TaskView => {
    const initials = assigneeInitials(members);
    const tint = tintsOf(members);
    const known = new Set(members.map((member) => member.userId));
    return {
      id: task.id,
      title: task.title,
      notes: task.notes,
      priority: priorityView(task.priority),
      difficulty: difficultyView(task.difficulty),
      done: task.status === TaskStatus.DONE,
      overdue: task.overdue,
      due: due(task.dueOn, task.dueTime, task.overdue),
      assignees: task.assigneeUserIds.filter((id) => known.has(id)).map((id) => ({ id, initials: initials(id), tint: tint(id) })),
    };
  };

  const item: TaskItemStrings = { markDone: t("tasks.markDone"), reopen: t("tasks.reopenTask"), priority, difficulty };

  const detail: TaskDetailStrings = {
    edit: t("common.edit"),
    delete: t("common.delete"),
    markDone: t("tasks.markDone"),
    markOpen: t("tasks.markOpen"),
    priority,
    difficulty,
  };

  const form: TaskFormStrings = {
    title: t("tasks.titleLabel"),
    notes: t("tasks.notesLabel"),
    priority: t("tasks.priorityLabel"),
    priorities: { low: priority.low, medium: priority.medium, high: priority.high, urgent: priority.urgent },
    difficulty: t("tasks.difficultyLabel"),
    difficulties: difficulty,
    dueDate: t("tasks.dueDateLabel"),
    dueTime: t("tasks.dueTimeLabel"),
    assignees: t("tasks.assigneesLabel"),
    none: t("common.none"),
    done: t("common.done"),
    cancel: t("common.cancel"),
    save: t("common.save"),
  };

  return { t, locale, view, item, detail, form };
}
