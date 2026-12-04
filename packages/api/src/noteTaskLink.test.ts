import assert from "node:assert/strict";
import { test } from "node:test";

import { Code, ConnectError } from "@connectrpc/connect";

import {
  TASKS_PER_REQUEST,
  createNoteTask,
  linkedTaskIds,
  linkedTaskState,
  readTasks,
  taskTitleOf,
  tickNoteTask,
} from "./noteTaskLink.ts";

const draft = { noteId: "42", blockId: "b1", title: "milk", replacesTaskId: "" };

function creating(opts: { existed?: boolean; linkedTo?: string; linkError?: Code } = {}) {
  const calls: string[] = [];
  const sent: unknown[] = [];
  const clients = {
    tasks: {
      getFamilySettings: async () => void calls.push("settings"),
      createTask: async (request: unknown) => {
        calls.push("create");
        sent.push(request);
        return { task: { id: "t1", title: "first text" }, alreadyExisted: opts.existed ?? false };
      },
      updateTask: async ({ title }: { title: string }) => void calls.push(`title ${title}`),
      deleteTask: async () => void calls.push("delete"),
    },
    notes: {
      linkBlockTask: async () => {
        calls.push("link");
        if (opts.linkError) throw new ConnectError("no", opts.linkError);
        return { note: undefined, taskId: opts.linkedTo ?? "t1" };
      },
    },
  };
  return { calls, sent, clients: clients as unknown as Parameters<typeof createNoteTask>[0] };
}

test("only the item text and its ids leave the note", async () => {
  const run = creating();
  await createNoteTask(run.clients, draft, "Europe/Kyiv");
  assert.deepEqual(run.calls, ["settings", "create", "link"]);
  assert.deepEqual(run.sent, [{ title: "milk", sourceNoteId: "42", sourceBlockId: "b1" }]);
});

test("a task that lost the race or was refused is withdrawn, an older one is kept", async () => {
  const lost = creating({ linkedTo: "t2" });
  await createNoteTask(lost.clients, draft, "UTC");
  assert.equal(lost.calls.at(-1), "delete");

  const older = creating({ linkedTo: "t2", existed: true });
  await createNoteTask(older.clients, draft, "UTC");
  assert.equal(older.calls.at(-1), "link");

  const refused = creating({ linkError: Code.PermissionDenied });
  await assert.rejects(createNoteTask(refused.clients, draft, "UTC"));
  assert.equal(refused.calls.at(-1), "delete");
});

test("a retry shows the family the text confirmed last", async () => {
  const run = creating({ existed: true });
  await createNoteTask(run.clients, draft, "UTC");
  assert.deepEqual(run.calls, ["settings", "create", "link", "title milk"]);
});

test("a lost connection keeps the task so that a retry links the same one", async () => {
  const run = creating({ linkError: Code.Unavailable });
  await assert.rejects(createNoteTask(run.clients, draft, "UTC"));
  assert.equal(run.calls.at(-1), "link");
});

test("the task decides whether a linked item is done", () => {
  const tasks = [{ id: "a", status: 1 }, { id: "b", status: 2 }] as Parameters<typeof linkedTaskState>[1];
  assert.equal(linkedTaskState("", tasks), "none");
  assert.equal(linkedTaskState("a", undefined), "unknown");
  assert.equal(linkedTaskState("a", tasks), "open");
  assert.equal(linkedTaskState("b", tasks), "done");
  assert.equal(linkedTaskState("c", tasks), "gone");
});

test("linked ids come from checklist items, once each", () => {
  const blocks = [
    { type: 3, taskId: "b" },
    { type: 3, taskId: "a" },
    { type: 3, taskId: "b" },
    { type: 3, taskId: "" },
    { type: 1, taskId: "c" },
  ];
  assert.deepEqual(linkedTaskIds(blocks), ["a", "b"]);
});

test("many linked tasks are read in several requests", async () => {
  const sizes: number[] = [];
  const getTasks = async ({ taskIds }: { taskIds: string[] }) => {
    sizes.push(taskIds.length);
    return { tasks: taskIds.map((id) => ({ id })) };
  };
  const ids = Array.from({ length: TASKS_PER_REQUEST + 1 }, (_, index) => `t${index}`);
  const found = await readTasks({ getTasks } as unknown as Parameters<typeof readTasks>[0], ids);
  assert.equal(found.length, ids.length);
  assert.deepEqual(sizes, [TASKS_PER_REQUEST, 1]);
});

test("a tick reaches the note only after the task accepted it", async () => {
  const calls: string[] = [];
  let fail = false;
  const clients = {
    tasks: {
      completeTask: async () => {
        if (fail) throw new ConnectError("gone", Code.NotFound);
        calls.push("complete");
      },
      reopenTask: async () => void calls.push("reopen"),
    },
    notes: {
      applyNoteOps: async () => {
        calls.push("note");
        throw new ConnectError("offline", Code.Unavailable);
      },
    },
  } as unknown as Parameters<typeof tickNoteTask>[0];
  const input = { noteId: "42", blockId: "b1", taskId: "t1", done: true };

  await tickNoteTask(clients, input, "op1");
  await tickNoteTask(clients, { ...input, done: false }, "op2");
  assert.deepEqual(calls, ["complete", "note", "reopen", "note"]);

  fail = true;
  await assert.rejects(tickNoteTask(clients, input, "op3"));
  assert.equal(calls.length, 4);
});

test("a task title is one line of at most 200 characters", () => {
  assert.equal(taskTitleOf("  buy\n milk "), "buy milk");
  assert.equal(Array.from(taskTitleOf("🥛".repeat(300))).length, 200);
});
