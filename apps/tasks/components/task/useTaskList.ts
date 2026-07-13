import { useFamily, useMembers } from "@fm/api";
import { TaskStatus, useCompleteTask, useReopenTask, useTasks, type Task, type TaskListFilters } from "@fm/api/tasks";
import { useState } from "react";

import { tintsOf } from "./view.ts";

export type TaskListFilter = NonNullable<TaskListFilters["filter"]>;

export function useTaskList() {
  const family = useFamily();
  const members = useMembers(family.data?.family?.id ?? "");
  const completeTask = useCompleteTask();
  const reopenTask = useReopenTask();
  const [filter, setFilter] = useState<TaskListFilter>("mine");

  const tasksQuery = useTasks({ filter });
  const pending = tasksQuery.isPending || family.isPending || members.isPending;
  const failed = tasksQuery.isError ? tasksQuery : family.isError ? family : members.isError ? members : null;
  const toggleError = completeTask.isError ? completeTask.error : reopenTask.isError ? reopenTask.error : null;
  const tasks = tasksQuery.data?.pages.flatMap((page) => page.tasks) ?? [];
  const busy = completeTask.isPending || reopenTask.isPending;
  const tint = tintsOf(members.data?.members ?? []);

  const toggle = (task: Task) => {
    completeTask.reset();
    reopenTask.reset();
    if (task.status === TaskStatus.OPEN) completeTask.mutate(task.id);
    else reopenTask.mutate(task.id);
  };

  const loadMore = () => {
    if (tasksQuery.hasNextPage && !tasksQuery.isFetchingNextPage) void tasksQuery.fetchNextPage();
  };

  return { tasksQuery, filter, setFilter, pending, failed, toggleError, tasks, busy, tint, toggle, loadMore };
}
