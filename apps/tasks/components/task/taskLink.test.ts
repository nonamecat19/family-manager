import assert from "node:assert/strict";
import { test } from "node:test";
import { Code } from "@connectrpc/connect";

import { isMissingTask, isTaskId, queryableTaskId } from "./taskLink.ts";

const id = "6f1c2a7e-3b4d-4c5e-8f90-1a2b3c4d5e6f";

test("only a uuid is a task id", () => {
  assert.equal(isTaskId(id), true);
  assert.equal(isTaskId(id.toUpperCase()), true);
  assert.equal(isTaskId("not-a-uuid"), false);
  assert.equal(isTaskId(""), false);
  assert.equal(isTaskId(undefined), false);
  assert.equal(isTaskId(`${id}x`), false);
});

test("a link that is not a uuid is never sent to the server", () => {
  assert.equal(queryableTaskId("not-a-uuid"), "");
  assert.equal(queryableTaskId(undefined), "");
  assert.equal(queryableTaskId(id), id);
});

test("a malformed link is a missing task, not a connection problem", () => {
  assert.equal(isMissingTask({ id: "not-a-uuid", errorCode: undefined }), true);
});

test("not found and invalid argument from the server mean the task is missing", () => {
  assert.equal(isMissingTask({ id, errorCode: Code.NotFound }), true);
  assert.equal(isMissingTask({ id, errorCode: Code.InvalidArgument }), true);
});

test("other failures stay retryable errors", () => {
  assert.equal(isMissingTask({ id, errorCode: Code.Unavailable }), false);
  assert.equal(isMissingTask({ id, errorCode: Code.Unauthenticated }), false);
  assert.equal(isMissingTask({ id, errorCode: undefined }), false);
});
