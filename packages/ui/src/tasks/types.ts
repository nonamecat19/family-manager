export type TaskPriority = "none" | "low" | "medium" | "high" | "urgent";

export type TaskChoice = Exclude<TaskPriority, "none">;

export type TaskFilter = "mine" | "all" | "done";

export const TASK_FILTERS: readonly TaskFilter[] = ["mine", "all", "done"];

export const PRIORITY_CHOICES: readonly TaskChoice[] = ["low", "medium", "high", "urgent"];

export interface TaskAssigneeView {
  id: string;
  initials: string;
  tint?: number;
}

export interface TaskView {
  id: string;
  title: string;
  notes?: string;
  priority: TaskPriority;
  done: boolean;
  overdue: boolean;
  due?: string;
  assignees: readonly TaskAssigneeView[];
}

export interface TaskMemberView {
  id: string;
  name: string;
  email: string;
}

export interface TaskFormValue {
  title: string;
  notes: string;
  priority: TaskChoice;
  dueOn: string;
  dueTime: string;
  assigneeIds: readonly string[];
}

export function shownPriority(priority: TaskPriority): boolean {
  return priority === "low" || priority === "high" || priority === "urgent";
}

export function memberInitials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase();
}

export function toggleAssignee(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
}

export function visibleAssignees<T>(items: readonly T[], limit = 3): { shown: readonly T[]; more: number } {
  return { shown: items.slice(0, limit), more: Math.max(0, items.length - limit) };
}

export function clampReminder(days: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(days)));
}
