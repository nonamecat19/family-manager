import type { InfiniteData, QueryClient, QueryKey } from "@tanstack/react-query";
import type { Difficulty, ListTasksResponse, Priority, Task, TaskStatus } from "@fm/sdk/tasks/v1/tasks_pb";

import { queryKeys } from "./queryKeys.ts";

export interface TaskPatch {
  title?: string;
  notes?: string;
  priority?: Priority;
  difficulty?: Difficulty;
  dueOn?: string;
  dueTime?: string;
  assigneeUserIds?: string[];
  status?: TaskStatus;
}

export type TaskChange = (task: Task) => Task | null;

export interface TaskCacheSnapshot {
  entries: [QueryKey, unknown][];
}

export function patchTask(task: Task, patch: TaskPatch): Task {
  const next: Task = { ...task };
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.priority !== undefined) next.priority = patch.priority;
  if (patch.difficulty !== undefined) next.difficulty = patch.difficulty;
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.assigneeUserIds !== undefined) next.assigneeUserIds = [...patch.assigneeUserIds];
  if (patch.dueOn !== undefined) {
    next.dueOn = patch.dueOn;
    if (patch.dueOn === "") {
      next.dueTime = "";
      next.dueAt = undefined;
      next.overdue = false;
    }
  }
  if (patch.dueTime !== undefined) next.dueTime = patch.dueTime;
  return next;
}

export function changeTaskInList(
  list: readonly Task[] | undefined,
  id: string,
  change: TaskChange,
): readonly Task[] | undefined {
  if (!list) return list;
  let touched = false;
  const next: Task[] = [];
  for (const task of list) {
    if (task.id !== id) {
      next.push(task);
      continue;
    }
    touched = true;
    const changed = change(task);
    if (changed) next.push(changed);
  }
  return touched ? next : list;
}

export function changeTaskInPages(
  data: InfiniteData<ListTasksResponse> | undefined,
  id: string,
  change: TaskChange,
): InfiniteData<ListTasksResponse> | undefined {
  if (!data) return data;
  let touched = false;
  const pages = data.pages.map((page) => {
    const tasks = changeTaskInList(page.tasks, id, change);
    if (tasks === page.tasks || !tasks) return page;
    touched = true;
    return { ...page, tasks: [...tasks] };
  });
  return touched ? { ...data, pages } : data;
}

const listKey = [...queryKeys.tasks, "list"] as const;
const byIdKey = [...queryKeys.tasks, "byId"] as const;

export async function changeTaskOptimistically(
  qc: QueryClient,
  id: string,
  change: TaskChange,
): Promise<TaskCacheSnapshot> {
  const detailKey = queryKeys.task(id);
  await Promise.all([
    qc.cancelQueries({ queryKey: listKey }),
    qc.cancelQueries({ queryKey: byIdKey }),
    qc.cancelQueries({ queryKey: detailKey, exact: true }),
  ]);
  const entries: [QueryKey, unknown][] = [
    ...qc.getQueriesData({ queryKey: listKey }),
    ...qc.getQueriesData({ queryKey: byIdKey }),
    ...qc.getQueriesData({ queryKey: detailKey, exact: true }),
  ];
  qc.setQueriesData<InfiniteData<ListTasksResponse>>({ queryKey: listKey }, (data) =>
    changeTaskInPages(data, id, change),
  );
  qc.setQueriesData<readonly Task[]>({ queryKey: byIdKey }, (list) => changeTaskInList(list, id, change));
  qc.setQueryData<Task | null | undefined>(detailKey, (task) => (task ? change(task) ?? undefined : task));
  return { entries };
}

export function restoreTaskCaches(qc: QueryClient, snapshot: TaskCacheSnapshot | undefined): void {
  for (const [key, data] of snapshot?.entries ?? []) qc.setQueryData(key, data);
}
