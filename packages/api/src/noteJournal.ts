import { fromJson, toJson, type JsonValue } from "@bufbuild/protobuf";
import { BlockSchema, NoteOpSchema, type NoteOp } from "@fm/sdk/notes/v1/notes_pb";

import { blocksToPlainText } from "./noteBlocks.ts";
import type { NoteSnapshot } from "./noteOps.ts";

export interface PendingEdit {
  noteId: string;
  version: bigint;
  base: NoteSnapshot;
  queue: NoteOp[];
  draft: NoteSnapshot;
  placeholder: string;
  rejected?: string;
}

export interface JournalEntry {
  key: string;
  edit: PendingEdit;
}

export interface NoteJournal {
  restore: (key: string) => PendingEdit | undefined;
  entries: () => JournalEntry[];
  save: (key: string, edit: PendingEdit | null) => Promise<void>;
  adopt?: () => Promise<void>;
}

export function ownText(edit: PendingEdit): { title: string; blocks: PendingEdit["draft"]["blocks"] } {
  const before = new Map(edit.base.blocks.map((block) => [block.id, block.text]));
  return {
    title: edit.draft.title === edit.base.title ? "" : edit.draft.title,
    blocks: edit.draft.blocks.filter(
      (block) => block.text !== (before.get(block.id) ?? "") || (block.imageUrl && !before.has(block.id)),
    ),
  };
}

export function ownPlainText(edit: PendingEdit): string {
  const { title, blocks } = ownText(edit);
  return [title.trim(), blocksToPlainText(blocks)].filter(Boolean).join("\n");
}

interface EncodedSnapshot {
  title: string;
  titleRevision: number;
  blocks: JsonValue[];
}

function encodeSnapshot(snapshot: NoteSnapshot): EncodedSnapshot {
  return {
    title: snapshot.title,
    titleRevision: snapshot.titleRevision,
    blocks: snapshot.blocks.map((block) => toJson(BlockSchema, block)),
  };
}

function decodeSnapshot(snapshot: EncodedSnapshot): NoteSnapshot {
  return {
    title: snapshot.title,
    titleRevision: snapshot.titleRevision,
    blocks: snapshot.blocks.map((block) => fromJson(BlockSchema, block, { ignoreUnknownFields: true })),
  };
}

export function encodePendingEdit(edit: PendingEdit): string {
  return JSON.stringify({
    noteId: edit.noteId,
    version: String(edit.version),
    base: encodeSnapshot(edit.base),
    queue: edit.queue.map((op) => toJson(NoteOpSchema, op)),
    draft: encodeSnapshot(edit.draft),
    placeholder: edit.placeholder,
    rejected: edit.rejected,
  });
}

export function decodePendingEdit(data: string): PendingEdit {
  const raw = JSON.parse(data);
  if (typeof raw?.noteId !== "string" || raw.noteId === "") throw new Error("not a pending edit");
  return {
    noteId: raw.noteId,
    version: BigInt(raw.version),
    base: decodeSnapshot(raw.base),
    queue: (raw.queue as JsonValue[]).map((op) => fromJson(NoteOpSchema, op)),
    draft: decodeSnapshot(raw.draft),
    placeholder: typeof raw.placeholder === "string" ? raw.placeholder : "",
    rejected: typeof raw.rejected === "string" ? raw.rejected : undefined,
  };
}
