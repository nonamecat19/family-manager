import assert from "node:assert/strict";
import { test } from "node:test";

import { Code, ConnectError } from "@connectrpc/connect";
import { ErrorReasonSchema } from "@fm/sdk/common/v1/errors_pb";

import { toDisplayError } from "./errors.ts";
import { familyGateState, familyGateView, isNoFamily, type FamilyGateInput, type FamilyGateView } from "./family.ts";

function withReason(code: Code, reason: string, params: Record<string, string> = {}) {
  return new ConnectError("raw server words", code, undefined, [{ desc: ErrorReasonSchema, value: { reason, params } }]);
}

const errors: [string, unknown][] = [
  ["no error", null],
  ["FailedPrecondition", new ConnectError("no family", Code.FailedPrecondition)],
  ["FailedPrecondition with another reason", withReason(Code.FailedPrecondition, "membership_stale")],
  ["PermissionDenied with reason no_family", withReason(Code.PermissionDenied, "no_family")],
  ["Unauthenticated with reason no_family", withReason(Code.Unauthenticated, "no_family")],
  ["Unavailable", new ConnectError("down", Code.Unavailable)],
  ["Internal with a reference", withReason(Code.Internal, "internal", { ref: "abc123" })],
  ["a plain object carrying the code", { code: Code.FailedPrecondition }],
  ["a plain Error", new Error("boom")],
];

type Branch = "loading" | "noFamily" | "error" | "ready";

function todaysLayout(view: FamilyGateView, error: unknown): Branch {
  if (view === "loading") return "loading";
  if (view === "blocked") {
    const code = (error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) return "noFamily";
    return "error";
  }
  return "ready";
}

test("familyGateState picks the branch the four (app) layouts render", () => {
  for (const view of ["navigator", "loading", "blocked"] as const) {
    for (const [name, error] of errors) {
      if (view === "blocked" && error === null) continue;
      assert.equal(familyGateState(view, error), todaysLayout(view, error), `${view} with ${name}`);
    }
  }
});

test("noFamily is decided by the code, not the reason", () => {
  assert.equal(familyGateState("blocked", new ConnectError("x", Code.FailedPrecondition)), "noFamily");
  assert.equal(familyGateState("blocked", withReason(Code.FailedPrecondition, "anything")), "noFamily");
  assert.equal(familyGateState("blocked", withReason(Code.PermissionDenied, "no_family")), "error");
  assert.equal(familyGateState("blocked", withReason(Code.NotFound, "no_family")), "error");
});

test("a blocked gate without an error object is an error, not a crash", () => {
  assert.equal(familyGateState("blocked", null), "error");
  assert.equal(familyGateState("blocked", undefined), "error");
});

test("isNoFamily matches the notes flag computed from the family error", () => {
  const notesFlag = (error: unknown) => (error as { code?: Code } | null)?.code === Code.FailedPrecondition;
  for (const [name, error] of errors) {
    assert.equal(isNoFamily(error), notesFlag(error), name);
  }
  assert.equal(isNoFamily(undefined), false);
});

test("an error state carries the display error with its reference, worded by the caller's fallback", () => {
  const error = withReason(Code.Internal, "internal", { ref: "abc123" });
  const shown = toDisplayError(error, "Could not load");
  assert.equal(shown.message, "Could not load");
  assert.equal(shown.reference, "abc123");
});

function sequence(steps: Omit<FamilyGateInput, "mountedFor">[], errorsAt: unknown[]): string[] {
  let mountedFor: string | null = null;
  return steps.map((input, index) => {
    const view = familyGateView({ ...input, mountedFor });
    mountedFor = view === "navigator" ? input.memberId : null;
    return familyGateState(view, errorsAt[index]);
  });
}

test("a fresh sign-in waits, then shows the app", () => {
  assert.deepEqual(
    sequence(
      [
        { status: "pending", isOnboarding: false, memberId: "u1" },
        { status: "success", isOnboarding: false, memberId: "u1" },
      ],
      [null, null],
    ),
    ["loading", "ready"],
  );
});

test("a user without a family is offered the household creation, but onboarding itself stays open", () => {
  const noFamily = new ConnectError("no family", Code.FailedPrecondition);
  assert.deepEqual(
    sequence(
      [
        { status: "pending", isOnboarding: false, memberId: "u1" },
        { status: "error", isOnboarding: false, memberId: "u1" },
        { status: "error", isOnboarding: true, memberId: "u1" },
      ],
      [null, noFamily, noFamily],
    ),
    ["loading", "noFamily", "ready"],
  );
});

test("a refetch after the app was shown keeps it mounted; a failure blocks it", () => {
  const down = new ConnectError("down", Code.Unavailable);
  assert.deepEqual(
    sequence(
      [
        { status: "success", isOnboarding: false, memberId: "u1" },
        { status: "pending", isOnboarding: false, memberId: "u1" },
        { status: "error", isOnboarding: false, memberId: "u1" },
      ],
      [null, null, down],
    ),
    ["ready", "ready", "error"],
  );
});

test("another member signing in does not inherit the mounted app", () => {
  assert.deepEqual(
    sequence(
      [
        { status: "success", isOnboarding: false, memberId: "u1" },
        { status: "pending", isOnboarding: false, memberId: "u2" },
      ],
      [null, null],
    ),
    ["ready", "loading"],
  );
});

test("notes' offline inputs keep the app open with a local family", () => {
  const down = new ConnectError("down", Code.Unavailable);
  assert.deepEqual(
    sequence(
      [
        { status: "pending", isOnboarding: false, memberId: "u1", hasLocalFamily: true },
        { status: "error", isOnboarding: false, memberId: "u1", hasLocalFamily: true, unreachable: true },
        { status: "error", isOnboarding: false, memberId: "u1", hasLocalFamily: false, unreachable: true },
      ],
      [null, down, down],
    ),
    ["ready", "ready", "error"],
  );
});
