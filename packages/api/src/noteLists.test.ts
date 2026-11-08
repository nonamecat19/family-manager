import assert from "node:assert/strict";
import { test } from "node:test";

import { flattenNotePages, patchNoteList } from "./noteLists.ts";

interface Row {
  id: string;
  title: string;
}

const retitle = (note: Row): Row => ({ ...note, title: "patched" });

test("patching a flat list replaces only the matching note", () => {
  const data: readonly Row[] = [
    { id: "a", title: "A" },
    { id: "b", title: "B" },
  ];
  const next = patchNoteList(data, "b", retitle) as readonly Row[];
  assert.deepEqual(next.map((n) => n.title), ["A", "patched"]);
});

test("patching a flat list without the note returns the same reference", () => {
  const data: readonly Row[] = [{ id: "a", title: "A" }];
  assert.equal(patchNoteList(data, "z", retitle), data);
});

test("patching paged data reaches notes on any page and keeps untouched pages", () => {
  const first = { notes: [{ id: "a", title: "A" }] };
  const second = { notes: [{ id: "b", title: "B" }] };
  const data = { pages: [first, second], pageParams: ["", "t"] };
  const next = patchNoteList(data, "b", retitle) as typeof data;
  assert.equal(next.pages[0], first);
  assert.equal(next.pages[1]?.notes[0]?.title, "patched");
  assert.deepEqual(next.pageParams, ["", "t"]);
});

test("patching paged data without the note returns the same reference", () => {
  const data = { pages: [{ notes: [{ id: "a", title: "A" }] }], pageParams: [""] };
  assert.equal(patchNoteList(data, "z", retitle), data);
});

test("undefined cache entries are left alone", () => {
  assert.equal(patchNoteList(undefined, "a", retitle), undefined);
});

test("flattening pages drops notes repeated across a page boundary", () => {
  const data = {
    pages: [
      { notes: [{ id: "a", title: "A" }, { id: "b", title: "B" }] },
      { notes: [{ id: "b", title: "B" }, { id: "c", title: "C" }] },
    ],
    pageParams: ["", "t"],
  };
  assert.deepEqual(flattenNotePages(data).map((n) => n.id), ["a", "b", "c"]);
});
