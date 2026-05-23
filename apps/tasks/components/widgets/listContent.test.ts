import assert from "node:assert/strict";
import { test } from "node:test";

import type { TasksListWidgetSnapshot } from "@fm/api/tasks";

import { listContent, type ListText } from "./listContent.ts";

const text: ListText = {
  t: (key) => `[${key}]`,
  format: { shortDate: (d) => `short:${new Date(d).getDate()}`, date: (d) => `long:${new Date(d).getFullYear()}` },
  link: (id) => `fmtasks://tasks/${id}`,
  action: "FM_COMPLETE_TASK",
  now: new Date(2026, 11, 11, 9, 0),
};

function snapshot(rows: TasksListWidgetSnapshot["rows"], open = rows.length, overdue = 0): TasksListWidgetSnapshot {
  return { today: "2026-12-11", counts: { open, overdue, today: 0, later: 0, none: 0 }, rows };
}

const row = {
  id: "t1",
  title: "Pay rent",
  priority: 4,
  difficulty: 3,
  dueOn: "2026-12-10",
  dueTime: "18:30:00",
  group: "overdue",
  assignees: ["OL", "AN", "MA"],
  moreAssignees: 2,
} as TasksListWidgetSnapshot["rows"][number];

test("a row carries priority and difficulty as words, never only as a colour", () => {
  const [first] = listContent(snapshot([row]), text).rows;
  assert.deepEqual(first?.badges, ["[widgets.list.priority.urgent]", "[widgets.list.difficulty.hard]"]);
});

test("a row without priority or difficulty has no badges", () => {
  const [first] = listContent(snapshot([{ ...row, priority: 0, difficulty: 0 }]), text).rows;
  assert.deepEqual(first?.badges, []);
});

test("a row opens its task, completes through the shared action and names its group", () => {
  const [first] = listContent(snapshot([row]), text).rows;
  assert.equal(first?.uri, "fmtasks://tasks/t1");
  assert.deepEqual(first?.button, { label: "[widgets.markDone]", action: "FM_COMPLETE_TASK", data: { taskId: "t1" } });
  assert.equal(first?.group, "[widgets.list.group.overdue]");
});

test("the deadline reads as a word or a date, with the time cut to minutes", () => {
  const rows = listContent(
    snapshot([
      row,
      { ...row, id: "t2", dueOn: "2026-12-11", dueTime: "", group: "today" },
      { ...row, id: "t3", dueOn: "2026-12-20", dueTime: "07:00", group: "later" },
      { ...row, id: "t4", dueOn: "2027-02-01", dueTime: "", group: "later" },
      { ...row, id: "t5", dueOn: "", dueTime: "", group: "none" },
    ]),
    text,
  ).rows;
  assert.deepEqual(
    rows.map((r) => r.detail),
    ["[tasks.due.overdue] 18:30", "[tasks.due.today]", "short:20 07:00", "long:2027", undefined],
  );
});

test("assignees beyond the shown initials are counted", () => {
  const [first] = listContent(snapshot([row]), text).rows;
  assert.deepEqual(first?.assignees, ["OL", "AN", "MA", "+2"]);
  const [plain] = listContent(snapshot([{ ...row, moreAssignees: 0 }]), text).rows;
  assert.deepEqual(plain?.assignees, ["OL", "AN", "MA"]);
});

test("counts give open and overdue totals", () => {
  const content = listContent(snapshot([row], 140, 7), text);
  assert.deepEqual(content.counts, [
    { key: "open", label: "[widgets.list.open]", value: 140 },
    { key: "overdue", label: "[widgets.list.overdue]", value: 7 },
  ]);
});

test("no open tasks leaves the widget to its empty state", () => {
  assert.deepEqual(listContent(snapshot([], 0), text), { rows: [] });
});
