import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { test } from "node:test";

const source = readFileSync(`${process.cwd()}/src/tasks.ts`, "utf8");

function loadFunctions(names: string[], globals: Record<string, unknown> = {}) {
  const declarations = names.map((name) => {
    const declaration = source.match(new RegExp(`(?:export )?function ${name}\\b[\\s\\S]*?\\n}`))?.[0];
    assert.ok(declaration, `missing ${name} in tasks.ts`);
    return declaration.replace(/^export /, "");
  });
  const code = ts.transpile(`${declarations.join("\n")}\nglobalThis.loaded = { ${names.join(", ")} };`, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.None,
  });
  const context = { ...globals, loaded: undefined as unknown };
  runInNewContext(code, context);
  return context.loaded as Record<string, (...args: never[]) => unknown>;
}

test("tasks sort by due timestamp, then descending priority, with undated tasks last", () => {
  const { sortTasksByDeadlineThenPriority } = loadFunctions([
    "sortTasksByDeadlineThenPriority",
    "compareDeadline",
  ]);
  const input = [
    { id: "undated", priority: 4 },
    { id: "later", priority: 4, dueAt: { seconds: 20n, nanos: 0 } },
    { id: "early-low", priority: 1, dueAt: { seconds: 10n, nanos: 0 } },
    { id: "early-high", priority: 3, dueAt: { seconds: 10n, nanos: 0 } },
    { id: "early-nanos", priority: 4, dueAt: { seconds: 10n, nanos: 1 } },
  ];

  assert.ok(sortTasksByDeadlineThenPriority);
  const sorted = sortTasksByDeadlineThenPriority(input as never) as { id: string }[];
  assert.deepEqual(Array.from(sorted, ({ id }) => id), ["early-high", "early-low", "early-nanos", "later", "undated"]);
  assert.equal(input[0]?.id, "undated");
});

test("task list filters map mine, all, and done to their RPC enum values", () => {
  const { taskFilterValue } = loadFunctions(["taskFilterValue"], {
    TaskFilterEnum: { MINE: 2, DONE: 3, ALL: 4 },
  });

  assert.ok(taskFilterValue);
  assert.equal(taskFilterValue(), 2);
  assert.equal(taskFilterValue("mine" as never), 2);
  assert.equal(taskFilterValue("all" as never), 4);
  assert.equal(taskFilterValue("done" as never), 3);
});

test("updating without assignee changes omits the AssigneeList message", () => {
  const { makeUpdateTaskRequest } = loadFunctions(["makeUpdateTaskRequest"], {
    create: (_schema: unknown, value: unknown) => value,
    UpdateTaskRequestSchema: {},
    AssigneeListSchema: {},
  });
  assert.ok(makeUpdateTaskRequest);
  const request = makeUpdateTaskRequest({ id: "task-1", title: "Rename" } as never) as { assignees?: unknown };

  assert.equal(request.assignees, undefined);
});

test("clearing all assignees sends a present, empty AssigneeList message", () => {
  const { makeUpdateTaskRequest } = loadFunctions(["makeUpdateTaskRequest"], {
    create: (_schema: unknown, value: unknown) => value,
    UpdateTaskRequestSchema: {},
    AssigneeListSchema: {},
  });
  assert.ok(makeUpdateTaskRequest);
  const request = makeUpdateTaskRequest({ id: "task-1", assigneeUserIds: [] } as never) as {
    assignees?: { userIds: string[] };
  };

  assert.deepEqual(request.assignees?.userIds, []);
});

test("create requests send the chosen difficulty and none when it is left out", () => {
  const { makeCreateTaskRequest } = loadFunctions(["makeCreateTaskRequest"], {
    create: (_schema: unknown, value: unknown) => value,
    CreateTaskRequestSchema: {},
    Priority: { MEDIUM: 2 },
    Difficulty: { UNSPECIFIED: 0 },
  });
  assert.ok(makeCreateTaskRequest);
  const hard = makeCreateTaskRequest({ title: "Fence", difficulty: 3 } as never) as { difficulty: number; priority: number };
  const plain = makeCreateTaskRequest({ title: "Milk" } as never) as { difficulty: number; priority: number };

  assert.equal(hard.difficulty, 3);
  assert.equal(plain.difficulty, 0);
  assert.equal(plain.priority, 2);
});

test("update requests leave difficulty out unless it changes, and send unspecified to clear it", () => {
  const { makeUpdateTaskRequest } = loadFunctions(["makeUpdateTaskRequest"], {
    create: (_schema: unknown, value: unknown) => value,
    UpdateTaskRequestSchema: {},
    AssigneeListSchema: {},
  });
  assert.ok(makeUpdateTaskRequest);
  const kept = makeUpdateTaskRequest({ id: "task-1", title: "Rename" } as never) as { difficulty?: number };
  const changed = makeUpdateTaskRequest({ id: "task-1", difficulty: 1 } as never) as { difficulty?: number };
  const cleared = makeUpdateTaskRequest({ id: "task-1", difficulty: 0 } as never) as { difficulty?: number };

  assert.equal(kept.difficulty, undefined);
  assert.equal(changed.difficulty, 1);
  assert.equal(cleared.difficulty, 0);
});
