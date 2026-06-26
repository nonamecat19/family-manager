import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

import { Code, ConnectError } from "@connectrpc/connect";
import { ErrorReasonSchema } from "@fm/sdk/common/v1/errors_pb";

import { setErrorTranslator } from "./errors.ts";

const authSource = (file: string) => new URL(`../../auth/src/${file}`, import.meta.url).href;
const authWithoutNative = `data:text/javascript,${encodeURIComponent(
  `export * from ${JSON.stringify(authSource("session.ts"))};
  export { decodeAccessClaims } from ${JSON.stringify(authSource("claims.ts"))};
  export function useAuth() { throw new Error("useAuth needs the native auth provider"); }
  export async function getInstallId() { throw new Error("getInstallId needs secure storage"); }`,
)}`;
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function resolve(specifier, context, next) {
      if (specifier === "@fm/auth") return { url: ${JSON.stringify(authWithoutNative)}, shortCircuit: true };
      return next(specifier, context);
    }`,
  )}`,
);

const {
  approveDeviceError,
  canCreateFamily,
  canSubmitSignIn,
  connectedAccountsStatus,
  createFamilyAndEnter,
  deviceDecisionError,
  signInFailure,
  submitSignIn,
} = await import("./accountScreens.ts");

function withReason(code: Code, reason: string, params: Record<string, string> = {}) {
  return new ConnectError("raw server words", code, undefined, [{ desc: ErrorReasonSchema, value: { reason, params } }]);
}

function fakeAuth(fail: { register?: unknown; login?: unknown } = {}) {
  const calls: string[] = [];
  const auth = {
    async register(request: { email: string; password: string; name: string }) {
      calls.push(`register ${JSON.stringify(request)}`);
      if (fail.register) throw fail.register;
      return {};
    },
    async login(request: { email: string; password: string }) {
      calls.push(`login ${JSON.stringify(request)}`);
      if (fail.login) throw fail.login;
      return { accessToken: "a", refreshToken: "r", expiresIn: 900n };
    },
  };
  return { auth, calls };
}

const fields = { email: " ola@example.com ", password: " secret ", name: "Ola" };

test("sign-in logs in with the fields as typed and hands the tokens to the session", async () => {
  const { auth, calls } = fakeAuth();
  const signedIn: unknown[] = [];
  await submitSignIn(auth, (tokens) => void signedIn.push(tokens), "login", fields, () => 2_000);
  assert.deepEqual(calls, [`login ${JSON.stringify({ email: " ola@example.com ", password: " secret " })}`]);
  assert.deepEqual(signedIn, [{ accessToken: "a", refreshToken: "r", expiresAt: 902_000, generation: 0 }]);
});

test("registering registers first, then logs in with the same credentials", async () => {
  const { auth, calls } = fakeAuth();
  let signedIn = 0;
  await submitSignIn(auth, async () => void (signedIn += 1), "register", fields, () => 0);
  assert.deepEqual(calls, [
    `register ${JSON.stringify({ email: " ola@example.com ", password: " secret ", name: "Ola" })}`,
    `login ${JSON.stringify({ email: " ola@example.com ", password: " secret " })}`,
  ]);
  assert.equal(signedIn, 1);
});

test("a failed registration does not try to log in", async () => {
  const refused = new ConnectError("taken", Code.AlreadyExists);
  const { auth, calls } = fakeAuth({ register: refused });
  let signedIn = 0;
  await assert.rejects(submitSignIn(auth, () => void (signedIn += 1), "register", fields), refused);
  assert.equal(calls.length, 1);
  assert.equal(signedIn, 0);
});

test("a sign-in that the session refuses fails the submit", async () => {
  const { auth } = fakeAuth();
  const refused = new Error("store failed");
  await assert.rejects(
    submitSignIn(auth, async () => {
      throw refused;
    }, "login", fields),
    refused,
  );
});

test("the sign-in error uses the fallback of the mode that was submitted and keeps the reference", () => {
  const fallback = { login: "Could not sign in", register: "Could not create the account" };
  assert.deepEqual(signInFailure(new Error("boom"), "login", fallback), { message: "Could not sign in", reference: null });
  assert.deepEqual(signInFailure(new Error("boom"), "register", fallback), {
    message: "Could not create the account",
    reference: null,
  });
  assert.deepEqual(signInFailure(withReason(Code.Internal, "internal", { ref: "abc123" }), "login", fallback), {
    message: "Could not sign in",
    reference: "abc123",
  });
});

test("the sign-in button needs an email with text, any password, and no submit in flight", () => {
  assert.equal(canSubmitSignIn({ email: "a@b", password: "x" }, false), true);
  assert.equal(canSubmitSignIn({ email: "   ", password: "x" }, false), false);
  assert.equal(canSubmitSignIn({ email: "a@b", password: "" }, false), false);
  assert.equal(canSubmitSignIn({ email: "a@b", password: " " }, false), true);
  assert.equal(canSubmitSignIn({ email: "a@b", password: "x" }, true), false);
});

test("creating a family refreshes the token, invalidates every query, then leaves onboarding", async () => {
  const steps: string[] = [];
  const created = await createFamilyAndEnter(
    {
      create: async (name) => void steps.push(`create ${name}`),
      refreshNow: async () => void steps.push("refreshNow"),
      invalidate: async () => void steps.push("invalidate"),
      onDone: () => void steps.push("done"),
    },
    "  The Testers ",
  );
  assert.equal(created, true);
  assert.deepEqual(steps, ["create The Testers", "refreshNow", "invalidate", "done"]);
});

test("a failed create stays on onboarding without refreshing", async () => {
  const steps: string[] = [];
  const created = await createFamilyAndEnter(
    {
      create: async () => {
        throw new ConnectError("no", Code.Unavailable);
      },
      refreshNow: async () => void steps.push("refreshNow"),
      invalidate: async () => void steps.push("invalidate"),
      onDone: () => void steps.push("done"),
    },
    "Name",
  );
  assert.equal(created, false);
  assert.deepEqual(steps, []);
});

test("a failed token refresh after create is not swallowed and does not leave onboarding", async () => {
  const steps: string[] = [];
  const failure = new Error("refresh failed");
  await assert.rejects(
    createFamilyAndEnter(
      {
        create: async () => undefined,
        refreshNow: async () => {
          throw failure;
        },
        invalidate: async () => void steps.push("invalidate"),
        onDone: () => void steps.push("done"),
      },
      "Name",
    ),
    failure,
  );
  assert.deepEqual(steps, []);
});

test("the create button needs a name with text and no create in flight", () => {
  assert.equal(canCreateFamily("Home", false), true);
  assert.equal(canCreateFamily("   ", false), false);
  assert.equal(canCreateFamily("Home", true), false);
});

const messages = { notFound: "No such code", tooManyAttempts: "Too many attempts", failed: "Could not approve" };

test("device approval words NotFound and ResourceExhausted itself", () => {
  assert.equal(approveDeviceError(new ConnectError("x", Code.NotFound), messages), "No such code");
  assert.equal(approveDeviceError(withReason(Code.NotFound, "anything"), messages), "No such code");
  assert.equal(approveDeviceError(new ConnectError("x", Code.ResourceExhausted), messages), "Too many attempts");
});

test("other device approval failures fall back to the error text", () => {
  setErrorTranslator(() => undefined);
  assert.equal(approveDeviceError(new Error("boom"), messages), "Could not approve");
  assert.equal(approveDeviceError({ code: Code.NotFound }, messages), "Could not approve");
  assert.equal(approveDeviceError(new ConnectError("x", Code.Internal), messages), "Could not approve");
  setErrorTranslator((key, params) => (key === "common.errorReference" ? `Ref ${String(params?.ref)}` : undefined));
  assert.equal(
    approveDeviceError(withReason(Code.Internal, "internal", { ref: "abc123" }), messages),
    "Could not approve\nRef abc123",
  );
  setErrorTranslator(() => undefined);
});

test("an approve failure is shown before a deny failure", () => {
  const approve = { isError: true, error: new ConnectError("x", Code.NotFound) };
  const deny = { isError: true, error: new ConnectError("x", Code.ResourceExhausted) };
  const fine = { isError: false, error: null };
  assert.equal(deviceDecisionError(approve, deny, messages), "No such code");
  assert.equal(deviceDecisionError(fine, deny, messages), "Too many attempts");
  assert.equal(deviceDecisionError(fine, fine, messages), null);
});

test("connected accounts show loading, then the error, the empty state or the rows", () => {
  assert.equal(connectedAccountsStatus(true, false, 0), "loading");
  assert.equal(connectedAccountsStatus(true, true, 2), "loading");
  assert.equal(connectedAccountsStatus(false, true, 0), "error");
  assert.equal(connectedAccountsStatus(false, true, 3), "error");
  assert.equal(connectedAccountsStatus(false, false, 0), "empty");
  assert.equal(connectedAccountsStatus(false, false, 1), "ready");
});
