import assert from "node:assert/strict";
import { test } from "node:test";

import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import { Difficulty, Priority, TaskStatus, type ListTasksResponse, type Task } from "@fm/sdk/tasks/v1/tasks_pb";

import { queryKeys } from "./queryKeys.ts";
import {
  changeTaskInPages,
  changeTaskOptimistically,
  patchTask,
  restoreTaskCaches,
} from "./taskOptimistic.ts";

function task(over: Partial<Task>): Task {
  return {
    $typeName: "tasks.v1.Task",
    id: "t",
    familyId: "f",
    title: "Task",
    notes: "",
    priority: Priority.MEDIUM,
    status: TaskStatus.OPEN,
    dueOn: "",
    dueTime: "",
    assigneeUserIds: [],
    createdByUserId: "u",
    completedByUserId: "",
    overdue: false,
    sourceNoteId: "",
    sourceBlockId: "",
    difficulty: Difficulty.UNSPECIFIED,
    ...over,
  } as Task;
}

function pages(...lists: Task[][]): InfiniteData<ListTasksResponse> {
  return {
    pages: lists.map((tasks) => ({ $typeName: "tasks.v1.ListTasksResponse", tasks, nextPageToken: "" }) as ListTasksResponse),
    pageParams: lists.map((_, i) => String(i)),
  };
}

test("patchTask sets, changes and clears difficulty and leaves untouched fields alone", () => {
  const base = task({ title: "Fence", difficulty: Difficulty.HARD, priority: Priority.HIGH });

  assert.equal(patchTask(base, {}).difficulty, Difficulty.HARD);
  assert.equal(patchTask(base, { difficulty: Difficulty.EASY }).difficulty, Difficulty.EASY);
  const cleared = patchTask(base, { difficulty: Difficulty.UNSPECIFIED });
  assert.equal(cleared.difficulty, Difficulty.UNSPECIFIED);
  assert.equal(cleared.title, "Fence");
  assert.equal(cleared.priority, Priority.HIGH);
  assert.equal(base.difficulty, Difficulty.HARD);
});

test("patchTask clearing the date also clears the time and the overdue flag", () => {
  const base = task({ dueOn: "2026-12-01", dueTime: "10:00", overdue: true, dueAt: { seconds: 1n, nanos: 0 } as Task["dueAt"] });
  const cleared = patchTask(base, { dueOn: "" });

  assert.equal(cleared.dueOn, "");
  assert.equal(cleared.dueTime, "");
  assert.equal(cleared.dueAt, undefined);
  assert.equal(cleared.overdue, false);
});

test("changeTaskInPages touches only the page holding the task and keeps identity otherwise", () => {
  const data = pages([task({ id: "a" })], [task({ id: "b" })]);
  const next = changeTaskInPages(data, "b", (t) => patchTask(t, { difficulty: Difficulty.MEDIUM }));

  assert.notEqual(next, data);
  assert.equal(next?.pages[0], data.pages[0]);
  assert.equal(next?.pages[1]?.tasks[0]?.difficulty, Difficulty.MEDIUM);
  assert.equal(changeTaskInPages(data, "missing", () => null), data);
  assert.deepEqual(changeTaskInPages(data, "a", () => null)?.pages[0]?.tasks, []);
});

test("an optimistic change reaches lists, linked tasks and the detail, and a failure restores them", async () => {
  const qc = new QueryClient();
  const listKey = queryKeys.tasksList({ filter: "mine" });
  const byIdKey = queryKeys.tasksById(["a"]);
  const detailKey = queryKeys.task("a");
  const birthdaysKey = queryKeys.birthdaysList();
  const list = pages([task({ id: "a" }), task({ id: "b" })]);
  const linked = [task({ id: "a" })];
  const detail = task({ id: "a" });
  const birthdays = [{ id: "a" }];
  qc.setQueryData(listKey, list);
  qc.setQueryData(byIdKey, linked);
  qc.setQueryData(detailKey, detail);
  qc.setQueryData(birthdaysKey, birthdays);

  const snapshot = await changeTaskOptimistically(qc, "a", (t) => patchTask(t, { difficulty: Difficulty.HARD }));

  const listed = qc.getQueryData<InfiniteData<ListTasksResponse>>(listKey);
  assert.equal(listed?.pages[0]?.tasks[0]?.difficulty, Difficulty.HARD);
  assert.equal(listed?.pages[0]?.tasks[1]?.difficulty, Difficulty.UNSPECIFIED);
  assert.equal(qc.getQueryData<Task[]>(byIdKey)?.[0]?.difficulty, Difficulty.HARD);
  assert.equal(qc.getQueryData<Task>(detailKey)?.difficulty, Difficulty.HARD);
  assert.equal(qc.getQueryData(birthdaysKey), birthdays);

  restoreTaskCaches(qc, snapshot);
  assert.deepEqual(qc.getQueryData(listKey), list);
  assert.deepEqual(qc.getQueryData(byIdKey), linked);
  assert.deepEqual(qc.getQueryData(detailKey), detail);
  qc.clear();
});

test("an optimistic removal drops the task from lists and keeps the detail for the open screen", async () => {
  const qc = new QueryClient();
  const listKey = queryKeys.tasksList({ filter: "all" });
  const detailKey = queryKeys.task("a");
  qc.setQueryData(listKey, pages([task({ id: "a" }), task({ id: "b" })]));
  qc.setQueryData(detailKey, task({ id: "a" }));

  await changeTaskOptimistically(qc, "a", () => null);

  const listed = qc.getQueryData<InfiniteData<ListTasksResponse>>(listKey);
  assert.deepEqual(listed?.pages[0]?.tasks.map((t) => t.id), ["b"]);
  assert.equal(qc.getQueryData<Task>(detailKey)?.id, "a");
  qc.clear();
});
