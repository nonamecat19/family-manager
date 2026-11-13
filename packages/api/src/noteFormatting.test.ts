import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { BlockSchema, FormattingSchema, MarkType, NoteOpSchema, type Block } from "@fm/sdk/notes/v1/notes_pb";

import { decodePendingEdit, encodePendingEdit } from "./noteJournal.ts";
import { applyOps, diffNote, mergeNote, sameContent, type NoteSnapshot } from "./noteOps.ts";

type Span = [MarkType, number, number, string?];

function block(id: string, text: string, spans: Span[] | null = null, revision = 1): Block {
  return create(BlockSchema, {
    id,
    type: 1,
    text,
    revision,
    formatting:
      spans === null
        ? undefined
        : create(FormattingSchema, { marks: spans.map(([type, start, end, url = ""]) => ({ type, start, end, url })) }),
  });
}

function note(...blocks: Block[]): NoteSnapshot {
  return { title: "T", titleRevision: 0, blocks };
}

function ids(): () => string {
  let next = 0;
  return () => `op${++next}`;
}

const spans = (entry: Block | undefined): Span[] =>
  (entry?.formatting?.marks ?? []).map((mark) => (mark.url ? [mark.type, mark.start, mark.end, mark.url] : [mark.type, mark.start, mark.end]));

test("a formatting-only change is an edit and the update carries the marks", () => {
  const base = note(block("a", "hello"));
  const draft = note(block("a", "hello", [[MarkType.BOLD, 0, 5]]));
  const [update] = diffNote(base, draft, ids());
  assert.equal(update?.op.case, "updateBlock");
  assert.deepEqual(spans(update?.op.case === "updateBlock" ? update.op.value.block : undefined), [[MarkType.BOLD, 0, 5]]);
});

test("removing every mark sends an explicit empty formatting so the server clears it", () => {
  const base = note(block("a", "hello", [[MarkType.BOLD, 0, 5]]));
  const [update] = diffNote(base, note(block("a", "hello", [])), ids());
  const sent = update?.op.case === "updateBlock" ? update.op.value.block : undefined;
  assert.notEqual(sent?.formatting, undefined);
  assert.deepEqual(spans(sent), []);
});

test("an old note without marks sends no formatting when its text changes", () => {
  const [update] = diffNote(note(block("a", "old")), note(block("a", "new")), ids());
  assert.equal(update?.op.case === "updateBlock" && update.op.value.block?.formatting, undefined);
});

test("no formatting and empty formatting are the same content", () => {
  assert.equal(sameContent(block("a", "x"), block("a", "x", [])), true);
  assert.deepEqual(diffNote(note(block("a", "x")), note(block("a", "x", [])), ids()), []);
});

test("applying an update keeps sent marks, inherits marks for unchanged text and drops them for changed text", () => {
  const base = note(block("a", "hello", [[MarkType.ITALIC, 0, 2]]));
  const update = (entry: Block) =>
    applyOps(base, [create(NoteOpSchema, { opId: "op", op: { case: "updateBlock", value: { block: entry, baseRevision: 1 } } })]).blocks[0];
  assert.deepEqual(spans(update(block("a", "hello!", [[MarkType.ITALIC, 0, 3]]))), [[MarkType.ITALIC, 0, 3]]);
  assert.deepEqual(spans(update(block("a", "hello", []))), []);
  assert.deepEqual(spans(update(block("a", "hello"))), [[MarkType.ITALIC, 0, 2]]);
  assert.deepEqual(spans(update(block("a", "bye"))), []);
});

test("a local formatting change survives a remote change to the same line", () => {
  const ancestor = note(block("a", "hello"));
  const local = note(block("a", "hello", [[MarkType.BOLD, 0, 5]]));
  const remote = note(create(BlockSchema, { ...block("a", "hello", null, 2), level: 2 }));
  const merged = mergeNote(ancestor, local, remote);
  assert.deepEqual(spans(merged.draft.blocks[0]), [[MarkType.BOLD, 0, 5]]);
});

test("remote marks win when the local side changed something else on the same text", () => {
  const ancestor = note(block("a", "hello"));
  const local = note(create(BlockSchema, { ...block("a", "hello"), level: 3 }));
  const remote = note(block("a", "hello", [[MarkType.ITALIC, 1, 3]], 2));
  const merged = mergeNote(ancestor, local, remote);
  assert.deepEqual(spans(merged.draft.blocks[0]), [[MarkType.ITALIC, 1, 3]]);
  assert.equal(merged.draft.blocks[0]?.level, 3);
});

test("marks and links survive the offline journal", () => {
  const draft = note(block("a", "Привіт сайт", [[MarkType.BOLD, 0, 6], [MarkType.LINK, 7, 11, "https://example.com"]]));
  const base = note(block("a", "Привіт сайт"));
  const edit = { noteId: "n1", version: 3n, base, queue: diffNote(base, draft, ids()), draft, placeholder: "" };
  const back = decodePendingEdit(encodePendingEdit(edit));
  assert.deepEqual(spans(back.draft.blocks[0]), [[MarkType.BOLD, 0, 6], [MarkType.LINK, 7, 11, "https://example.com"]]);
  const queued = back.queue[0];
  assert.deepEqual(spans(queued?.op.case === "updateBlock" ? queued.op.value.block : undefined), spans(draft.blocks[0]));
  const old = decodePendingEdit(encodePendingEdit({ ...edit, draft: base, queue: [] }));
  assert.equal(old.draft.blocks[0]?.formatting, undefined);
});
