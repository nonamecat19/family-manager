import type { Block, Note } from "@fm/sdk/notes/v1/notes_pb";

import type { Clients } from "./client.ts";
import { linkedTaskIds, linkedTaskState, readTasks, tickNoteTask } from "./noteTaskLink.ts";
import { newRequestId } from "./requestId.ts";

const BLOCK_TODO = 3;
const CANDIDATES = 20;
const MAX_ITEMS = 5;
const MAX_TEXT_LENGTH = 60;
const NOT_FOUND = 5;
const PERMISSION_DENIED = 7;

export type ChecklistItemSnapshot = {
  id: string;
  text: string;
  done: boolean;
  canTick: boolean;
};

export type ChecklistWidgetSnapshot = {
  noteId: string;
  title: string;
  done: number;
  total: number;
  items: ChecklistItemSnapshot[];
};

interface ReadingClients {
  notes: Pick<Clients["notes"], "listNotes">;
  tasks: Pick<Clients["tasks"], "getTasks">;
}

interface TickingClients {
  notes: Pick<Clients["notes"], "getNote" | "applyNoteOps">;
  tasks: Pick<Clients["tasks"], "getTasks" | "completeTask" | "reopenTask">;
}

function truncate(value: string): string {
  const chars = Array.from(value.trim());
  return chars.length > MAX_TEXT_LENGTH ? `${chars.slice(0, MAX_TEXT_LENGTH - 1).join("")}…` : chars.join("");
}

function isItem(block: Pick<Block, "type" | "text">): boolean {
  return Number(block.type) === BLOCK_TODO && block.text.trim() !== "";
}

export async function checklistWidgetSnapshot({
  notes,
  tasks,
}: ReadingClients): Promise<ChecklistWidgetSnapshot | null> {
  const [starred, recent] = await Promise.all([
    notes.listNotes({ starredOnly: true, pageSize: CANDIDATES }),
    notes.listNotes({ pageSize: CANDIDATES }),
  ]);
  const lists = [...starred.notes, ...recent.notes]
    .map((note) => ({ note, blocks: note.blocks.filter(isItem) }))
    .filter(({ blocks }) => blocks.length > 0);
  const ids = linkedTaskIds(lists.flatMap(({ blocks }) => blocks));
  const linked = await readTasks(tasks, ids).catch(() => undefined);

  const shown = lists.map(({ note, blocks }) => snapshotOf(note, blocks, linked));
  return shown.find((list) => list.done < list.total) ?? shown[0] ?? null;
}

function snapshotOf(
  note: Pick<Note, "id" | "title" | "canEdit">,
  blocks: readonly Block[],
  linked: Parameters<typeof linkedTaskState>[1],
): ChecklistWidgetSnapshot {
  const items = blocks.map((block) => {
    const state = linkedTaskState(block.taskId, linked);
    return {
      id: block.id,
      text: truncate(block.text),
      done: state === "open" || state === "done" ? state === "done" : block.checked,
      canTick: note.canEdit && state !== "unknown",
    };
  });
  const open = items.filter((item) => !item.done);
  const done = items.filter((item) => item.done);
  return {
    noteId: note.id,
    title: truncate(note.title),
    done: done.length,
    total: items.length,
    items: [...open, ...done].slice(0, MAX_ITEMS),
  };
}

export async function widgetSetChecked(
  { notes, tasks }: TickingClients,
  { noteId, blockId, done }: { noteId: string; blockId: string; done: boolean },
  opId: string = newRequestId(),
): Promise<void> {
  try {
    const { note } = await notes.getNote({ noteId });
    const block = note?.blocks.find((candidate) => candidate.id === blockId && Number(candidate.type) === BLOCK_TODO);
    if (!note?.canEdit || !block) return;
    const linked = block.taskId ? await readTasks(tasks, [block.taskId]) : [];
    const state = linkedTaskState(block.taskId, linked);
    if (state === "open" || state === "done") {
      await tickNoteTask({ notes, tasks }, { noteId, blockId, taskId: block.taskId, done }, opId);
      return;
    }
    await notes.applyNoteOps({
      noteId,
      ops: [{ opId, op: { case: "setChecked", value: { blockId, checked: done } } }],
    });
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code !== NOT_FOUND && code !== PERMISSION_DENIED) throw error;
  }
}
