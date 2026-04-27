import assert from "node:assert/strict";
import { test } from "node:test";

import {
  REFRESH_MARGIN_MS,
  SessionManager,
  isExpired,
  msUntilRefresh,
  needsRefresh,
  tokensFromResponse,
  type TokenStore,
  type Tokens,
} from "./session.ts";

function memoryStore(initial: Tokens | null = null): TokenStore & { value: Tokens | null } {
  return {
    value: initial,
    async read() {
      return this.value;
    },
    async write(t: Tokens) {
      this.value = t;
    },
    async clear() {
      this.value = null;
    },
  };
}

const NOW = 1_800_000_000_000;
const fresh: Tokens = { accessToken: "a", refreshToken: "r", expiresAt: NOW + 15 * 60_000, generation: 0 };

test("expiry predicates", () => {
  assert.equal(isExpired(fresh, NOW), false);
  assert.equal(isExpired(fresh, fresh.expiresAt), true);
  assert.equal(needsRefresh(fresh, NOW), false);
  assert.equal(needsRefresh(fresh, fresh.expiresAt - REFRESH_MARGIN_MS), true);
  assert.equal(needsRefresh(fresh, fresh.expiresAt + 1), true);
});

test("msUntilRefresh never goes negative", () => {
  assert.equal(msUntilRefresh(fresh, NOW), 15 * 60_000 - REFRESH_MARGIN_MS);
  assert.equal(msUntilRefresh(fresh, fresh.expiresAt), 0);
});

test("tokensFromResponse turns expires_in into an absolute expiry", () => {
  const t = tokensFromResponse({ accessToken: "a", refreshToken: "r", expiresIn: 900 }, NOW);
  assert.equal(t.expiresAt, NOW + 900_000);
  const big = tokensFromResponse({ accessToken: "a", refreshToken: "r", expiresIn: 900n }, NOW);
  assert.equal(big.expiresAt, NOW + 900_000);
});

test("status reflects load and clear", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);

  assert.equal(mgr.status(), "loading");
  await mgr.load();
  assert.equal(mgr.status(), "authenticated");

  await mgr.clear();
  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null);
});

test("ensureFresh returns the token untouched when it is not due", async () => {
  let refreshes = 0;
  const mgr = new SessionManager(
    memoryStore(fresh),
    async () => {
      refreshes++;
      return fresh;
    },
    () => NOW,
  );

  assert.deepEqual(await mgr.ensureFresh(), fresh);
  assert.equal(refreshes, 0);
});

test("ensureFresh refreshes inside the margin and persists the result", async () => {
  const store = memoryStore({ ...fresh, expiresAt: NOW + 30_000 });
  const rotated: Tokens = { accessToken: "a2", refreshToken: "r2", expiresAt: NOW + 900_000, generation: 1 };

  const seen: string[] = [];
  const mgr = new SessionManager(
    store,
    async (rt) => {
      seen.push(rt);
      return rotated;
    },
    () => NOW,
  );

  assert.deepEqual(await mgr.ensureFresh(), rotated);
  assert.deepEqual(seen, ["r"]);
  assert.deepEqual(store.value, rotated);
});

test("concurrent ensureFresh calls collapse onto one refresh", async () => {
  const store = memoryStore({ ...fresh, expiresAt: NOW + 30_000 });
  const rotated: Tokens = { accessToken: "a2", refreshToken: "r2", expiresAt: NOW + 900_000, generation: 1 };

  let refreshes = 0;
  const mgr = new SessionManager(
    store,
    async () => {
      refreshes++;
      await new Promise((r) => setTimeout(r, 10));
      return rotated;
    },
    () => NOW,
  );

  const results = await Promise.all([mgr.ensureFresh(), mgr.ensureFresh(), mgr.ensureFresh()]);
  assert.equal(refreshes, 1);
  for (const r of results) assert.deepEqual(r, rotated);
});

test("a failed refresh drops the session instead of retrying a dead token", async () => {
  const store = memoryStore({ ...fresh, expiresAt: NOW + 30_000 });
  const mgr = new SessionManager(
    store,
    async () => {
      throw new Error("401 revoked");
    },
    () => NOW,
  );

  assert.equal(await mgr.ensureFresh(), null);
  assert.equal(store.value, null);
  assert.equal(mgr.status(), "anonymous");
});

test("ensureFresh on an empty store is anonymous, not an error", async () => {
  const mgr = new SessionManager(memoryStore(null), async () => fresh, () => NOW);
  assert.equal(await mgr.ensureFresh(), null);
});

function dueTokens(): Tokens {
  return { accessToken: "a", refreshToken: "r", expiresAt: NOW + REFRESH_MARGIN_MS / 2, generation: 0 };
}

test("a refresh that never reached the server keeps the session", async () => {
  const store = memoryStore(dueTokens());
  const manager = new SessionManager(
    store,
    () => Promise.reject(new Error("network request failed")),
    () => NOW,
    () => false,
  );

  assert.equal(await manager.ensureFresh(), null);
  assert.notEqual(store.value, null, "tokens were discarded for a transport failure");
  assert.equal(manager.status(), "authenticated");
});

test("a rejected refresh token ends the session", async () => {
  const store = memoryStore(dueTokens());
  const manager = new SessionManager(
    store,
    () => Promise.reject(new Error("invalid refresh token")),
    () => NOW,
    () => true,
  );

  assert.equal(await manager.ensureFresh(), null);
  assert.equal(store.value, null, "a rejected token was kept");
  assert.equal(manager.status(), "anonymous");
});

test("without a classifier every failure ends the session", async () => {
  const store = memoryStore(dueTokens());
  const manager = new SessionManager(store, () => Promise.reject(new Error("boom")), () => NOW);

  assert.equal(await manager.ensureFresh(), null);
  assert.equal(store.value, null);
});

test("a kept session refreshes again on the next call", async () => {
  const store = memoryStore(dueTokens());
  let attempts = 0;
  const manager = new SessionManager(
    store,
    () => {
      attempts++;
      if (attempts === 1) return Promise.reject(new Error("network request failed"));
      return Promise.resolve({ accessToken: "a2", refreshToken: "r2", expiresAt: NOW + 900_000, generation: 1 });
    },
    () => NOW,
    () => false,
  );

  assert.equal(await manager.ensureFresh(), null);
  const fresh = await manager.ensureFresh();
  assert.equal(fresh?.accessToken, "a2");
  assert.equal(attempts, 2);
});


test("end revokes the refresh token before forgetting it", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  const revoked: string[] = [];
  await mgr.end(async (token) => {
    assert.equal(mgr.current()?.refreshToken, "r");
    revoked.push(token);
  });

  assert.deepEqual(revoked, ["r"], "the refresh token is what gets revoked");
  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null, "and the device forgets it either way");
});

test("a revoke that fails still signs the user out on this device", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  await mgr.end(async () => {
    throw new Error("network down");
  });

  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null);
});

test("end without a revoker is the old clear-only behaviour", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  await mgr.end();

  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null);
});

test("ending an already-anonymous session revokes nothing", async () => {
  const store = memoryStore(null);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  let called = 0;
  await mgr.end(async () => {
    called += 1;
  });

  assert.equal(called, 0, "there is no chain to revoke");
  assert.equal(mgr.status(), "anonymous");
});

test("end does not refresh first — the revoked token is the one the device held", async () => {
  const rotated: Tokens = { accessToken: "a2", refreshToken: "r2", expiresAt: NOW + 900_000, generation: 2 };
  const store = memoryStore({ ...fresh, expiresAt: NOW });
  let refreshes = 0;
  const mgr = new SessionManager(
    store,
    async () => {
      refreshes += 1;
      return rotated;
    },
    () => NOW,
  );
  await mgr.load();

  const revoked: string[] = [];
  await mgr.end(async (t) => {
    revoked.push(t);
  });

  assert.equal(refreshes, 0, "sign-out must not trigger a rotation");
  assert.deepEqual(revoked, ["r"]);
});

test("before-end hooks run while the session is still valid, before the revoke", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  const order: string[] = [];
  mgr.onBeforeEnd(async () => {
    assert.equal(mgr.status(), "authenticated");
    assert.equal(mgr.current()?.accessToken, "a");
    order.push("hook");
  });
  await mgr.end(async () => {
    order.push("revoke");
  });

  assert.deepEqual(order, ["hook", "revoke"]);
  assert.equal(mgr.status(), "anonymous");
});

test("a failing before-end hook never blocks sign-out", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  mgr.onBeforeEnd(() => {
    throw new Error("sync failure");
  });
  mgr.onBeforeEnd(async () => {
    throw new Error("network down");
  });
  await mgr.end();

  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null);
});

test("a hung before-end hook is abandoned after the timeout", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  mgr.onBeforeEnd(() => new Promise<void>(() => {}));
  const started = Date.now();
  await mgr.end(undefined, 20);

  assert.ok(Date.now() - started < 1_000, "sign-out waited on a hook that never settles");
  assert.equal(mgr.status(), "anonymous");
});

test("an unsubscribed hook does not run, and nothing runs for an anonymous session", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  let calls = 0;
  const off = mgr.onBeforeEnd(() => {
    calls++;
  });
  off();
  await mgr.end();
  assert.equal(calls, 0);

  mgr.onBeforeEnd(() => {
    calls++;
  });
  await mgr.end();
  assert.equal(calls, 0, "no session, nothing to tear down");
});

test("refresh that completes after sign-out does not restore session", async () => {
  const store = memoryStore(dueTokens());
  let resolveRefresh: (t: Tokens) => void;
  const refreshPromise = new Promise<Tokens>((resolve) => {
    resolveRefresh = resolve;
  });
  let refreshStarted = false;

  const mgr = new SessionManager(
    store,
    async () => {
      refreshStarted = true;
      return refreshPromise;
    },
    () => NOW,
    () => true,
  );

  const refreshResult = mgr.ensureFresh();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(refreshStarted, true);

  await mgr.end();
  assert.equal(mgr.status(), "anonymous");

  resolveRefresh!({ accessToken: "a2", refreshToken: "r2", expiresAt: NOW + 900_000, generation: 2 });
  assert.equal(await refreshResult, null, "refresh after sign-out should not restore session");
  assert.equal(store.value, null, "store should remain cleared");
});

test("refresh that completes after newer sign-in does not overwrite new session", async () => {
  const store = memoryStore(dueTokens());
  let resolveRefresh: (t: Tokens) => void;
  const refreshPromise = new Promise<Tokens>((resolve) => {
    resolveRefresh = resolve;
  });
  let refreshStarted = false;

  const mgr = new SessionManager(
    store,
    async () => {
      refreshStarted = true;
      return refreshPromise;
    },
    () => NOW,
    () => true,
  );

  const refreshResult = mgr.ensureFresh();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(refreshStarted, true);

  const newTokens: Tokens = { accessToken: "new", refreshToken: "new-r", expiresAt: NOW + 900_000, generation: 0 };
  await mgr.set(newTokens);
  assert.equal(mgr.current()?.accessToken, "new");

  resolveRefresh!({ accessToken: "old", refreshToken: "old-r", expiresAt: NOW + 900_000, generation: 2 });
  assert.equal(await refreshResult, null, "stale refresh should not overwrite newer session");
  assert.equal(mgr.current()?.accessToken, "new", "newer session should be preserved");
});

test("sign-in after concurrent sign-out wins if it happens last", async () => {
  const store = memoryStore(fresh);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);
  await mgr.load();

  await mgr.end();
  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null);

  const newTokens: Tokens = { accessToken: "new", refreshToken: "new-r", expiresAt: NOW + 900_000, generation: 0 };
  await mgr.set(newTokens);
  assert.equal(mgr.status(), "authenticated");
  assert.equal(mgr.current()?.accessToken, "new");
  assert.equal((store.value as Tokens | null)?.accessToken, "new");
});

test("rejected refresh increments generation and clears session", async () => {
  const store = memoryStore(dueTokens());
  const mgr = new SessionManager(
    store,
    async () => {
      throw new Error("invalid refresh token");
    },
    () => NOW,
    () => true,
  );

  const genBefore = mgr.currentGeneration();
  await mgr.ensureFresh();
  const genAfter = mgr.currentGeneration();

  assert.equal(mgr.status(), "anonymous");
  assert.equal(store.value, null);
  assert.equal(genAfter, genBefore + 1, "generation should increment on rejected refresh");
});

test("generation increments on set, clear, and end", async () => {
  const store = memoryStore(null);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);

  assert.equal(mgr.currentGeneration(), 0);

  await mgr.set(fresh);
  assert.equal(mgr.currentGeneration(), 1);

  await mgr.clear();
  assert.equal(mgr.currentGeneration(), 2);

  await mgr.set(fresh);
  assert.equal(mgr.currentGeneration(), 3);

  await mgr.end();
  assert.equal(mgr.currentGeneration(), 4);
});

test("load reads generation from stored tokens", async () => {
  const storedTokens: Tokens = { ...fresh, generation: 42 };
  const store = memoryStore(storedTokens);
  const mgr = new SessionManager(store, async () => fresh, () => NOW);

  await mgr.load();
  assert.equal(mgr.currentGeneration(), 42);
  assert.equal(mgr.current()?.generation, 42);
});

test("tokensFromResponse returns generation 0 for new server tokens", () => {
  const tokens = tokensFromResponse({ accessToken: "a", refreshToken: "r", expiresIn: 900 }, NOW);
  assert.equal(tokens.generation, 0);
});
