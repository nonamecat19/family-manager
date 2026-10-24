import { Priority, TaskStatus } from "@fm/api/tasks";
import { useI18n } from "../i18n/index.tsx";

export function priorityLabel(priority: Priority): string {
  const { t } = useI18n();
  switch (priority) {
    case Priority.LOW:
      return t("tasks.priority.low");
    case Priority.MEDIUM:
      return t("tasks.priority.medium");
    case Priority.HIGH:
      return t("tasks.priority.high");
    case Priority.URGENT:
      return t("tasks.priority.urgent");
    default:
      return "";
  }
}

export function statusLabel(status: TaskStatus): string {
  const { t } = useI18n();
  switch (status) {
    case TaskStatus.OPEN:
      return t("tasks.status.open");
    case TaskStatus.DONE:
      return t("tasks.status.done");
    default:
      return "";
  }
}

export function dueLabel(dueOn: string, dueTime: string, isOverdue: boolean): string {
  const { t, format } = useI18n();
  if (!dueOn) return t("tasks.due.noDeadline");

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dueOn + "T00:00:00");
  const diffDays = Math.floor((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  let label: string;
  if (diffDays < 0 || (diffDays === 0 && isOverdue)) {
    label = t("tasks.due.overdue");
  } else if (diffDays === 0) {
    label = t("tasks.due.today");
  } else if (diffDays === 1) {
    label = t("tasks.due.tomorrow");
  } else {
    label = due.getFullYear() === today.getFullYear() ? format.shortDate(due) : format.date(due);
  }

  if (dueTime) {
    label += ` ${dueTime.slice(0, 5)}`;
  }
  return label;
}

export function taskDateForPicker(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return new Date();
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return new Date();
  return date;
}

export function taskTimeForPicker(value: string): Date {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  const date = new Date();
  if (!match) return date;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 24 && minutes < 60) date.setHours(hours, minutes, 0, 0);
  return date;
}

export function taskTimeFromPicker(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:00`;
}

export function memberInitials(userId: string): string {
  return userId.slice(0, 2).toUpperCase();
}

export function formatAge(birthday: { day: number; month: number; year: number }): number {
  const today = new Date();
  let age = today.getFullYear() - birthday.year;
  const monthDiff = today.getMonth() + 1 - birthday.month;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthday.day)) {
    age--;
  }
  return Math.max(0, age);
}

export function daysUntilBirthday(day: number, month: number): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const nextBirthday = new Date(today.getFullYear(), month - 1, day);
  if (nextBirthday < today) {
    nextBirthday.setFullYear(today.getFullYear() + 1);
  }
  return Math.ceil((nextBirthday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function isBirthdayToday(day: number, month: number): boolean {
  const today = new Date();
  return today.getDate() === day && today.getMonth() + 1 === month;
}
