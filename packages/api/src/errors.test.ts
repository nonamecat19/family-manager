import assert from "node:assert/strict";
import { test } from "node:test";

import { Code, ConnectError } from "@connectrpc/connect";
import { ErrorReasonSchema } from "@fm/sdk/common/v1/errors_pb";

import {
  errorReason,
  isRefreshRejection,
  setErrorTranslator,
  toDisplayError,
  toErrorText,
} from "./errors.ts";
import { REQUEST_ID_HEADER } from "./requestId.ts";

const FALLBACK = "Something went wrong.";

const WORDS: Record<string, string> = {
  "errors.reason.name_taken": "Name taken",
  "errors.reason.text_too_long": "At most {count}",
  "errors.code.not_found": "Not found",
  "errors.code.permission_denied": "No access",
  "common.errorReference": "Reference {ref}",
};

setErrorTranslator((key, params) =>
  WORDS[key]?.replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name])),
);

function failure(code: Code, reason: string, params: Record<string, string> = {}) {
  return new ConnectError("raw server words", code, undefined, [
    { desc: ErrorReasonSchema, value: { reason, params } },
  ]);
}

test("a known reason is translated", () => {
  const err = failure(Code.AlreadyExists, "name_taken");
  assert.equal(errorReason(err), "name_taken");
  assert.equal(toDisplayError(err, FALLBACK).message, "Name taken");
});

test("the limit a reason carries reaches the message", () => {
  const err = failure(Code.InvalidArgument, "text_too_long", { field: "name", max: "80" });
  assert.equal(toDisplayError(err, FALLBACK).message, "At most 80");
});

test("an unknown reason uses the code, then the fallback", () => {
  assert.equal(toDisplayError(failure(Code.NotFound, "brand_new"), FALLBACK).message, "Not found");
  assert.equal(toDisplayError(failure(Code.InvalidArgument, "brand_new"), FALLBACK).message, FALLBACK);
});

test("an error without a reason uses the code", () => {
  const err = new ConnectError("missing role", Code.PermissionDenied);
  assert.equal(toDisplayError(err, FALLBACK).message, "No access");
});

test("server text is never shown, whatever the code", () => {
  for (const code of Object.values(Code).filter((c): c is Code => typeof c === "number")) {
    const shown = toErrorText(new ConnectError("raw server words", code), FALLBACK);
    assert.doesNotMatch(shown, /raw server words/, Code[code]);
  }
});

test("the reference sent with the request is shown with the message", () => {
  const err = failure(Code.AlreadyExists, "name_taken");
  err.metadata.set(REQUEST_ID_HEADER, "0a1b2c3d4e5f");

  assert.equal(toDisplayError(err, FALLBACK).reference, "0a1b2c3d4e5f");
  assert.equal(toErrorText(err, FALLBACK), "Name taken\nReference 0a1b2c3d4e5f");
});

test("a reference that is not an id is dropped", () => {
  const err = failure(Code.Internal, "internal", { ref: "<b>call us</b>" });
  assert.equal(toErrorText(err, FALLBACK), FALLBACK);
});

test("an internal error shows the fallback and keeps the reference", () => {
  const err = new ConnectError("internal error (ref 3f1c8a02b7d5)", Code.Internal);
  const shown = toDisplayError(err, FALLBACK);

  assert.equal(shown.message, FALLBACK);
  assert.equal(shown.reference, "3f1c8a02b7d5");
});

test("an internal error without a reference still renders", () => {
  const shown = toDisplayError(new ConnectError("internal error", Code.Internal), FALLBACK);
  assert.equal(shown.message, FALLBACK);
  assert.equal(shown.reference, undefined);
});

test("transient failures are marked retryable", () => {
  assert.equal(toDisplayError(new ConnectError("x", Code.Unavailable), FALLBACK).retryable, true);
  assert.equal(
    toDisplayError(new ConnectError("x", Code.InvalidArgument), FALLBACK).retryable,
    false,
  );
});

test("a non-Connect throw becomes the fallback", () => {
  const shown = toDisplayError(new TypeError("x.map is not a function"), FALLBACK);
  assert.equal(shown.message, FALLBACK);
  assert.equal(shown.retryable, false);
  assert.equal(shown.reference, undefined);
});

test("a rejected refresh token ends the session", () => {
  for (const code of [
    Code.Unauthenticated,
    Code.PermissionDenied,
    Code.InvalidArgument,
    Code.NotFound,
  ]) {
    assert.equal(isRefreshRejection(new ConnectError("no", code)), true, Code[code]);
  }
});

test("a transport failure does not end the session", () => {
  for (const code of [Code.Unavailable, Code.DeadlineExceeded, Code.Unknown, Code.Internal]) {
    assert.equal(isRefreshRejection(new ConnectError("no", code)), false, Code[code]);
  }
  assert.equal(isRefreshRejection(new TypeError("Network request failed")), false);
  assert.equal(isRefreshRejection(undefined), false);
});
