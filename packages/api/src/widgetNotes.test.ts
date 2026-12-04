import assert from "node:assert/strict";
import { test } from "node:test";

import { checklistWidgetSnapshot, widgetSetChecked } from "./widgetNotes.ts";

type FakeClients = Parameters<typeof widgetSetChecked>[0] & Parameters<typeof checklistWidgetSnapshot>[0];

const todo = (id: string, checked = false, taskId = "") => ({ id, type: 3, text: id, checked, taskId });

function fake(options: {
  starred?: object[];
  recent?: object[];
  note?: object;
  tasks?: { id: string; status: number }[] | Error;
  noteError?: object;
}) {
  const calls: unknown[] = [];
  const clients = {
    notes: {
      listNotes: async ({ starredOnly }: { starredOnly?: boolean }) => ({
        notes: (starredOnly ? options.starred : options.recent) ?? [],
      }),
      getNote: async () => {
        if (options.noteError) throw options.noteError;
        return { note: options.note };
      },
      applyNoteOps: async (request: unknown) => {
        calls.push(request);
        return {};
      },
    },
    tasks: {
      getTasks: async ({ taskIds }: { taskIds: string[] }) => {
        if (options.tasks instanceof Error) throw options.tasks;
        return { tasks: (options.tasks ?? []).filter((task) => taskIds.includes(task.id)) };
      },
      completeTask: async ({ taskId }: { taskId: string }) => void calls.push(`complete ${taskId}`),
      reopenTask: async ({ taskId }: { taskId: string }) => void calls.push(`reopen ${taskId}`),
    },
  };
  return { clients: clients as unknown as FakeClients, calls };
}

const setChecked = (blockId: string, checked: boolean) => ({
  noteId: "n",
  ops: [{ opId: "op", op: { case: "setChecked", value: { blockId, checked } } }],
});

test("the checklist prefers a starred list that still has open items", async () => {
  const { clients } = fake({
    starred: [
      { id: "s1", title: "Done list", canEdit: true, blocks: [todo("x", true)] },
      { id: "s2", title: "Trip", canEdit: true, blocks: [todo("a", true), todo("b"), { id: "p", type: 1, text: "prose" }] },
    ],
    recent: [{ id: "r", title: "Recent", canEdit: true, blocks: [todo("y")] }],
  });
  const list = await checklistWidgetSnapshot(clients);
  assert.equal(list?.noteId, "s2");
  assert.deepEqual([list?.done, list?.total], [1, 2]);
  assert.deepEqual(list?.items.map((item) => [item.id, item.done]), [["b", false], ["a", true]]);
});

test("a linked item shows the state of its task and one whose task is gone shows its own", async () => {
  const { clients } = fake({
    recent: [
      { id: "r", title: "", canEdit: true, blocks: [todo("a", false, "t1"), todo("b", true, "t2"), todo("c", true, "gone")] },
    ],
    tasks: [{ id: "t1", status: 2 }, { id: "t2", status: 1 }],
  });
  const list = await checklistWidgetSnapshot(clients);
  assert.deepEqual(
    list?.items.map((item) => [item.id, item.done, item.canTick]),
    [["b", false, true], ["a", true, true], ["c", true, true]],
  );
});

test("items cannot be ticked while tasks are unreachable or the note is read only", async () => {
  const unreachable = fake({
    recent: [{ id: "r", title: "", canEdit: true, blocks: [todo("a", false, "t1"), todo("b")] }],
    tasks: new Error("offline"),
  });
  const items = (await checklistWidgetSnapshot(unreachable.clients))?.items;
  assert.deepEqual(items?.map((item) => item.canTick), [false, true]);
  const shared = fake({ recent: [{ id: "r", title: "", canEdit: false, blocks: [todo("a")] }] });
  assert.deepEqual((await checklistWidgetSnapshot(shared.clients))?.items.map((item) => item.canTick), [false]);
});

test("a plain item is ticked with the set-checked operation", async () => {
  const { clients, calls } = fake({ note: { canEdit: true, blocks: [todo("a")] } });
  await widgetSetChecked(clients, { noteId: "n", blockId: "a", done: true }, "op");
  assert.deepEqual(calls, [setChecked("a", true)]);
});

test("an item linked since the widget was drawn is ticked through its task", async () => {
  const { clients, calls } = fake({
    note: { canEdit: true, blocks: [todo("a", true, "t1")] },
    tasks: [{ id: "t1", status: 2 }],
  });
  await widgetSetChecked(clients, { noteId: "n", blockId: "a", done: false }, "op");
  assert.deepEqual(calls, ["reopen t1", setChecked("a", false)]);
});

test("a linked item is left alone when its task cannot be read", async () => {
  const { clients, calls } = fake({
    note: { canEdit: true, blocks: [todo("a", false, "t1")] },
    tasks: new Error("offline"),
  });
  await assert.rejects(widgetSetChecked(clients, { noteId: "n", blockId: "a", done: true }, "op"));
  assert.deepEqual(calls, []);
});

test("a tick on a note that is gone, read only or changed does nothing", async () => {
  for (const options of [
    { noteError: { code: 5 } },
    { note: { canEdit: false, blocks: [todo("a")] } },
    { note: { canEdit: true, blocks: [] } },
  ]) {
    const { clients, calls } = fake(options);
    await widgetSetChecked(clients, { noteId: "n", blockId: "a", done: true }, "op");
    assert.deepEqual(calls, []);
  }
});
