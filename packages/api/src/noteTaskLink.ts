import { Code, ConnectError } from "@connectrpc/connect";
import type { Block, Note } from "@fm/sdk/notes/v1/notes_pb";
import type { Task } from "@fm/sdk/tasks/v1/tasks_pb";

import type { Clients } from "./client.ts";

export const TASK_TITLE_LIMIT = 200;
export const TASKS_PER_REQUEST = 200;

const BLOCK_TODO = 3;
const STATUS_DONE = 2;

const LINK_REFUSED = new Set<Code>([
  Code.NotFound,
  Code.PermissionDenied,
  Code.InvalidArgument,
  Code.Unimplemented,
]);

export type LinkedTaskState = "none" | "unknown" | "gone" | "open" | "done";

export interface NoteTaskDraft {
  noteId: string;
  blockId: string;
  title: string;
  replacesTaskId: string;
}

interface CreatingClients {
  tasks: Pick<Clients["tasks"], "getFamilySettings" | "createTask" | "updateTask" | "deleteTask">;
  notes: Pick<Clients["notes"], "linkBlockTask">;
}

interface TickingClients {
  tasks: Pick<Clients["tasks"], "completeTask" | "reopenTask">;
  notes: Pick<Clients["notes"], "applyNoteOps">;
}

export function taskTitleOf(text: string): string {
  return Array.from(text.replace(/\s+/g, " ").trim()).slice(0, TASK_TITLE_LIMIT).join("").trim();
}

export function linkedTaskIds(blocks: readonly Pick<Block, "type" | "taskId">[]): string[] {
  const ids = blocks.filter((block) => Number(block.type) === BLOCK_TODO && block.taskId).map((block) => block.taskId);
  return [...new Set(ids)].sort();
}

export function linkedTaskState(
  taskId: string | undefined,
  tasks: readonly Pick<Task, "id" | "status">[] | undefined,
): LinkedTaskState {
  if (!taskId) return "none";
  if (!tasks) return "unknown";
  const task = tasks.find((candidate) => candidate.id === taskId);
  if (!task) return "gone";
  return Number(task.status) === STATUS_DONE ? "done" : "open";
}

export async function readTasks(tasks: Pick<Clients["tasks"], "getTasks">, ids: readonly string[]): Promise<Task[]> {
  const found: Task[] = [];
  for (let from = 0; from < ids.length; from += TASKS_PER_REQUEST) {
    const response = await tasks.getTasks({ taskIds: ids.slice(from, from + TASKS_PER_REQUEST) });
    found.push(...response.tasks);
  }
  return found;
}

export async function createNoteTask(
  { tasks, notes }: CreatingClients,
  draft: NoteTaskDraft,
  deviceTimezone: string,
): Promise<Note | undefined> {
  await tasks.getFamilySettings({ deviceTimezone });
  const created = await tasks.createTask({
    title: draft.title,
    sourceNoteId: draft.noteId,
    sourceBlockId: draft.blockId,
  });
  const taskId = created.task?.id ?? "";
  const withdraw = async () => {
    if (!created.alreadyExisted) await tasks.deleteTask({ taskId }).catch(() => undefined);
  };
  try {
    const linked = await notes.linkBlockTask({
      noteId: draft.noteId,
      blockId: draft.blockId,
      taskId,
      replacesTaskId: draft.replacesTaskId,
    });
    if (linked.taskId !== taskId) await withdraw();
    else if (created.alreadyExisted && created.task?.title !== draft.title) {
      await tasks.updateTask({ taskId, title: draft.title });
    }
    return linked.note;
  } catch (error) {
    if (LINK_REFUSED.has(ConnectError.from(error).code)) await withdraw();
    throw error;
  }
}

export async function tickNoteTask(
  { tasks, notes }: TickingClients,
  input: { noteId: string; blockId: string; taskId: string; done: boolean },
  opId: string,
): Promise<void> {
  const { noteId, blockId, taskId, done } = input;
  await (done ? tasks.completeTask({ taskId }) : tasks.reopenTask({ taskId }));
  await notes
    .applyNoteOps({ noteId, ops: [{ opId, op: { case: "setChecked", value: { blockId, checked: done } } }] })
    .catch(() => undefined);
}
