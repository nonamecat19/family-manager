import assert from "node:assert/strict";
import { test } from "node:test";

import type { QueuedNote } from "./captures.ts";
import { deliverCapture, type CreateCapture } from "./deliver.ts";

const item = { clientId: "c1", notebookId: "", title: "Milk", blocks: [], capturedAt: 1 } as unknown as QueuedNote;
const never = () => assert.fail("not a refusal") as never;

test("an answer without the new note is a failed send that keeps the capture", async () => {
  for (const answer of [{}, { note: undefined }, { note: { id: "" } }]) {
    const created = new Map<string, string>();
    await assert.rejects(deliverCapture(item, async () => answer, () => null, created), /without the new note/);
    assert.equal(created.size, 0);
  }
});

test("a delivered capture records the id of its note", async () => {
  const created = new Map<string, string>();
  const sent: unknown[] = [];
  const create: CreateCapture = async (request) => {
    sent.push(request);
    return { note: { id: "n1" } };
  };
  assert.equal(await deliverCapture(item, create, never, created), null);
  assert.equal(created.get("c1"), "n1");
  assert.deepEqual(sent, [{ notebookId: "", title: "Milk", blocks: [], clientId: "c1" }]);
});

test("a refusal is returned and any other error is thrown", async () => {
  const created = new Map<string, string>();
  const refused = await deliverCapture(item, () => Promise.reject(new Error("denied")), () => "view_only", created);
  assert.equal(refused, "view_only");
  await assert.rejects(deliverCapture(item, () => Promise.reject(new Error("offline")), () => null, created), /offline/);
  assert.equal(created.size, 0);
});
