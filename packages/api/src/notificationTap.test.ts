import assert from "node:assert/strict";
import { test } from "node:test";

import { noteTapTarget, watchNotificationTaps, type TapResponse, type TapSource } from "./notificationTap.ts";

test("a shared note or a comment opens the note", () => {
  assert.deepEqual(noteTapTarget({ family_id: "f", note_id: "42" }, "f"), { kind: "note", id: "42" });
  assert.deepEqual(noteTapTarget({ note_id: "42", comment_id: "7" }, "f"), { kind: "note", id: "42" });
});

test("a shared notebook has no note id and opens the notebook", () => {
  const target = { kind: "notebook", id: "9" };
  assert.deepEqual(noteTapTarget({ notebook_id: "9" }, "f"), target);
  assert.deepEqual(noteTapTarget({ note_id: "", notebook_id: "9" }, "f"), target);
});

test("malformed or foreign data opens nothing", () => {
  for (const data of [
    undefined,
    null,
    "42",
    {},
    { note_id: 42 },
    { note_id: "../settings", notebook_id: "9" },
    { note_id: "a?b=c" },
    { notebook_id: "x".repeat(65) },
    { family_id: "other", note_id: "42" },
  ]) {
    assert.equal(noteTapTarget(data, "f"), null, JSON.stringify(data));
  }
});

function response(identifier: string, data: unknown): TapResponse {
  return { notification: { request: { identifier, content: { data } } } };
}

test("the launching tap and later taps are each handled once", () => {
  let last: TapResponse | null = response("a", 1);
  let listener: (value: TapResponse) => void = () => {};
  let removed = false;
  const source: TapSource = {
    getLastNotificationResponse: () => last,
    clearLastNotificationResponse: () => {
      last = null;
    },
    addNotificationResponseReceivedListener: (next) => {
      listener = next;
      return {
        remove: () => {
          removed = true;
        },
      };
    },
  };
  const taps: unknown[] = [];
  const stop = watchNotificationTaps(source, (data) => taps.push(data));
  listener(response("a", 1));
  listener(response("b", 2));
  stop();
  assert.deepEqual(taps, [1, 2]);
  assert.equal(last, null);
  assert.equal(removed, true);
});

test("a platform without a last response still listens", () => {
  let listener: (value: TapResponse) => void = () => {};
  const unavailable = () => {
    throw new Error("unavailable");
  };
  const taps: unknown[] = [];
  watchNotificationTaps(
    {
      getLastNotificationResponse: unavailable,
      clearLastNotificationResponse: unavailable,
      addNotificationResponseReceivedListener: (next) => {
        listener = next;
        return { remove: () => {} };
      },
    },
    (data) => taps.push(data),
  );
  listener(response("a", 1));
  assert.deepEqual(taps, [1]);
});
