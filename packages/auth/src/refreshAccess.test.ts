import assert from "node:assert/strict";
import { test } from "node:test";

import { refreshUnlessRotated } from "./refreshAccess.ts";
import type { Tokens } from "./session.ts";

function manager(current: Tokens | null, refreshed: Tokens | null) {
  const calls = { load: 0, force: 0 };
  return {
    calls,
    load: async () => {
      calls.load++;
    },
    current: () => current,
    forceRefresh: async () => {
      calls.force++;
      return refreshed;
    },
  };
}

const tokens = (accessToken: string): Tokens => ({ accessToken, refreshToken: `r-${accessToken}`, expiresAt: 0, generation: 0 });

test("a token another call already rotated is reused without a refresh", async () => {
  const m = manager(tokens("new"), tokens("newer"));
  assert.equal(await refreshUnlessRotated(m, "old"), "new");
  assert.equal(m.calls.force, 0);
  assert.equal(m.calls.load, 1);
});

test("the rejected token is force-refreshed once", async () => {
  const m = manager(tokens("old"), tokens("new"));
  assert.equal(await refreshUnlessRotated(m, "old"), "new");
  assert.equal(m.calls.force, 1);
});

test("an ended session gives no token", async () => {
  const m = manager(tokens("old"), null);
  assert.equal(await refreshUnlessRotated(m, "old"), null);
  const signedOut = manager(null, null);
  assert.equal(await refreshUnlessRotated(signedOut, "old"), null);
});
