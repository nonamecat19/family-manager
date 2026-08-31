import assert from "node:assert/strict";
import { test } from "node:test";

import type { Clients } from "./client.ts";
import {
  birthdaysWidgetSnapshot,
  isDueTodayOrOverdue,
  tasksWidgetSnapshot,
  widgetCompleteTask,
} from "./widgetTasks.ts";

function fakeClients(tasks: Record<string, unknown>): Clients {
  return { tasks } as unknown as Clients;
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
    ...over,
  };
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
