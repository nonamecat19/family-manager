import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clients } from "./client.ts";
import {
  assigneeInitials,
  birthdaysWidgetSnapshot,
  isDueTodayOrOverdue,
  taskListGroup,
  tasksListWidgetSnapshot,
  tasksWidgetSnapshot,
  widgetCompleteTask,
} from "./widgetTasks.ts";

function fakeClients(tasks: Record<string, unknown>, family: Record<string, unknown> = {}): Clients {
  return { tasks, family } as unknown as Clients;
}

function task(over: Record<string, unknown>) {
  return {
    id: "t",
    title: "Task",
    priority: 2,
    status: 1,
    dueOn: "",
    dueTime: "",
    overdue: false,
    difficulty: 0,
    assigneeUserIds: [],
    ...over,
  };
}

const TODAY = "2026-12-06";

function pagedTasks(all: unknown[], pageSize = 100) {
  const seen: { pageToken: string; pageSize: number; filter: number }[] = [];
  const listTasks = async (req: { pageToken: string; pageSize: number; filter: number }) => {
    seen.push(req);
    const start = req.pageToken === "" ? 0 : Number(req.pageToken);
    const end = start + pageSize;
    return { tasks: all.slice(start, end), nextPageToken: end < all.length ? String(end) : "" };
  };
  return { listTasks, seen };
}

function members(...list: { userId: string; displayName: string; email?: string }[]) {
  return { listMembers: async () => ({ members: list.map((m) => ({ email: "", ...m })) }) };
}

test("isDueTodayOrOverdue accepts overdue, today and earlier, and rejects future or undated", () => {
  assert.equal(isDueTodayOrOverdue({ dueOn: "", overdue: true }, "2026-12-06"), true);
  assert.equal(isDueTodayOrOverdue({ dueOn: "2026-12-06", overdue: false }, "2026-12-06"), true);
  assert.equal(isDueTodayOrOverdue({ dueOn: "2026-12-01", overdue: false }, "2026-12-06"), true);
  assert.equal(isDueTodayOrOverdue({ dueOn: "2026-12-07", overdue: false }, "2026-12-06"), false);
  assert.equal(isDueTodayOrOverdue({ dueOn: "", overdue: false }, "2026-12-06"), false);
});

test("tasksWidgetSnapshot lists overdue first, then today, limited to five", async () => {
  const seen: unknown[] = [];
  const clients = fakeClients({
    listTasks: async (req: unknown) => {
      seen.push(req);
      return {
        tasks: [
          task({ id: "future", dueOn: "2026-12-20" }),
          task({ id: "today", dueOn: "2026-12-06" }),
          task({ id: "late", dueOn: "2026-12-01", overdue: true }),
          task({ id: "done", dueOn: "2026-12-06", status: 2 }),
          task({ id: "t4", dueOn: "2026-12-06", priority: 4 }),
          task({ id: "t5", dueOn: "2026-12-06" }),
          task({ id: "t6", dueOn: "2026-12-06" }),
          task({ id: "t7", dueOn: "2026-12-06" }),
        ],
      };
    },
  });
  const snapshot = await tasksWidgetSnapshot(clients, "2026-12-06");
  assert.equal(snapshot.tasks.length, 5);
  assert.equal(snapshot.tasks[0]?.id, "late");
  assert.equal(snapshot.tasks[1]?.id, "t4");
  assert.equal(snapshot.total, 6);
  assert.equal(snapshot.overdueCount, 1);
  assert.equal(snapshot.tasks.some((t) => t.id === "future" || t.id === "done"), false);
  assert.equal((seen[0] as { filter: number }).filter, 1);
});

test("birthdaysWidgetSnapshot sorts by days until and caps the list", async () => {
  const clients = fakeClients({
    listBirthdays: async () => ({
      birthdays: [
        { id: "b3", name: "C", nextOn: "2026-12-30", daysUntil: 24, turningAge: 5 },
        { id: "b1", name: "A", nextOn: "2026-12-07", daysUntil: 1, turningAge: 30 },
        { id: "b2", name: "B", nextOn: "2026-12-10", daysUntil: 4, turningAge: 8 },
      ],
    }),
  });
  const snapshot = await birthdaysWidgetSnapshot(clients);
  assert.deepEqual(
    snapshot.birthdays.map((b) => b.id),
    ["b1", "b2", "b3"],
  );
});

test("widgetCompleteTask calls CompleteTask with the id only", async () => {
  const calls: unknown[] = [];
  const clients = fakeClients({
    completeTask: async (req: unknown) => {
      calls.push(req);
      return { task: { id: "t1" } };
    },
  });
  const result = await widgetCompleteTask(clients, "t1");
  assert.deepEqual(calls, [{ taskId: "t1" }]);
  assert.equal(result?.id, "t1");
});

test("taskListGroup puts overdue, today, later and undated tasks in their groups", () => {
  assert.equal(taskListGroup({ dueOn: TODAY, overdue: true }, TODAY), "overdue");
  assert.equal(taskListGroup({ dueOn: "2026-12-01", overdue: false }, TODAY), "overdue");
  assert.equal(taskListGroup({ dueOn: TODAY, overdue: false }, TODAY), "today");
  assert.equal(taskListGroup({ dueOn: "2026-12-07", overdue: false }, TODAY), "later");
  assert.equal(taskListGroup({ dueOn: "", overdue: false }, TODAY), "none");
});

test("tasksListWidgetSnapshot orders overdue, today, upcoming, undated, then by deadline and priority", async () => {
  const { listTasks } = pagedTasks([
    task({ id: "none-low", priority: 1 }),
    task({ id: "later", dueOn: "2026-12-09" }),
    task({ id: "today-untimed", dueOn: TODAY, priority: 4 }),
    task({ id: "none-urgent", priority: 4 }),
    task({ id: "today-9-low", dueOn: TODAY, dueTime: "09:00", priority: 1 }),
    task({ id: "late", dueOn: "2026-12-02", overdue: true }),
    task({ id: "today-9-high", dueOn: TODAY, dueTime: "09:00", priority: 3 }),
    task({ id: "sooner", dueOn: "2026-12-08" }),
    task({ id: "done", dueOn: TODAY, status: 2 }),
  ]);
  const snapshot = await tasksListWidgetSnapshot(fakeClients({ listTasks }, members()), TODAY);

  assert.deepEqual(snapshot.rows.map((row) => row.id), [
    "late",
    "today-9-high",
    "today-9-low",
    "today-untimed",
    "sooner",
    "later",
    "none-urgent",
    "none-low",
  ]);
  assert.deepEqual(snapshot.rows.map((row) => row.group), [
    "overdue", "today", "today", "today", "later", "later", "none", "none",
  ]);
  assert.deepEqual(snapshot.counts, { open: 8, overdue: 1, today: 3, later: 2, none: 2 });
  assert.equal(snapshot.today, TODAY);
});

test("tasksListWidgetSnapshot counts every open task, not only the first page of 100", async () => {
  const all = Array.from({ length: 250 }, (_, i) =>
    task({ id: `t${String(i).padStart(3, "0")}`, dueOn: i < 120 ? "2026-12-01" : "", overdue: i < 120 }),
  );
  const { listTasks, seen } = pagedTasks(all);
  const snapshot = await tasksListWidgetSnapshot(fakeClients({ listTasks }, members()), TODAY);

  assert.equal(seen.length, 3);
  assert.deepEqual(seen.map((req) => req.pageToken), ["", "100", "200"]);
  assert.ok(seen.every((req) => req.filter === 1 && req.pageSize === 100));
  assert.deepEqual(snapshot.counts, { open: 250, overdue: 120, today: 0, later: 0, none: 130 });
  assert.equal(snapshot.rows.length, 12);
});

test("tasksListWidgetSnapshot keeps only what a row shows: difficulty, deadline and assignee initials", async () => {
  const { listTasks } = pagedTasks([
    task({
      id: "t1",
      title: "x".repeat(80),
      notes: "never shown",
      priority: 3,
      difficulty: 3,
      dueOn: TODAY,
      dueTime: "18:30",
      assigneeUserIds: ["u1", "u2", "gone", "u3", "u4"],
    }),
  ]);
  const family = members(
    { userId: "u1", displayName: "Олена" },
    { userId: "u2", displayName: " sergiy " },
    { userId: "u3", displayName: "", email: "ann@example.com" },
    { userId: "u4", displayName: "Bo" },
  );
  const snapshot = await tasksListWidgetSnapshot(fakeClients({ listTasks }, family), TODAY);

  assert.deepEqual(snapshot.rows[0], {
    id: "t1",
    title: `${"x".repeat(59)}…`,
    priority: 3,
    difficulty: 3,
    dueOn: TODAY,
    dueTime: "18:30",
    group: "today",
    assignees: ["ОЛ", "SE", "AN"],
    moreAssignees: 1,
  });
});

test("tasksListWidgetSnapshot still lists tasks when members cannot be read", async () => {
  const { listTasks } = pagedTasks([task({ id: "t1", assigneeUserIds: ["u1"] })]);
  const family = { listMembers: async () => { throw new Error("family is down"); } };
  const snapshot = await tasksListWidgetSnapshot(fakeClients({ listTasks }, family), TODAY);

  assert.deepEqual(snapshot.rows.map((row) => [row.id, row.assignees, row.moreAssignees]), [["t1", [], 0]]);
});

test("assigneeInitials uses the first two letters in upper case", () => {
  assert.equal(assigneeInitials("олена"), "ОЛ");
  assert.equal(assigneeInitials("  bo "), "BO");
  assert.equal(assigneeInitials("A"), "A");
  assert.equal(assigneeInitials(""), "");
});
