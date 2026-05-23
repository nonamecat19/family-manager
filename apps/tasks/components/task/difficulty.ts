import type { TaskDifficulty } from "@fm/ui/tasks";

export function changedDifficulty(before: TaskDifficulty, after: TaskDifficulty | undefined): TaskDifficulty | undefined {
  return after === undefined || after === before ? undefined : after;
}
