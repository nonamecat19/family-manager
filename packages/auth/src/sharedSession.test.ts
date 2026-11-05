import assert from "node:assert/strict";
import { test } from "node:test";

import { SessionManager, type TokenStore, type Tokens } from "./session.ts";

function memoryStore(initial: Tokens | null) {
  let value = initial;
  const store: TokenStore = {
    async read() {
      return value;
    },
    async write(tokens) {
      value = tokens;
    },
    async clear() {
      value = null;
    },
  };
  return { store, peek: () => value, put: (tokens: Tokens | null) => (value = tokens) };
}

function server() {
  let now = 1_000_000;
  let issued = 0;
  let revoked = false;
  const spent = new Set<string>();
  const presented: string[] = [];
  return {
    now: () => now,
    advance: (ms: number) => (now += ms),
    presented,
    isRevoked: () => revoked,
    refresh: async (token: string): Promise<Tokens> => {
      presented.push(token);
      await Promise.resolve();
      if (revoked || spent.has(token)) {
        revoked = true;
        throw new Error("rejected");
      }
      spent.add(token);
      issued++;
      return {
        accessToken: `a${issued}`,
        refreshToken: `r${issued}`,
        expiresAt: now + 900_000,
        generation: 0,
      };
    },
  };
}

const expired: Tokens = { accessToken: "a0", refreshToken: "r0", expiresAt: 1_000_000, generation: 1 };

test("two managers over one store refresh once and never replay", async () => {
  const api = server();
  const { store } = memoryStore(expired);
  const first = new SessionManager(store, api.refresh, api.now);
  const second = new SessionManager(store, api.refresh, api.now);
  const [a, b] = await Promise.all([first.ensureFresh(), second.ensureFresh()]);
  assert.deepEqual(api.presented, ["r0"]);
  assert.equal(a?.accessToken, "a1");
  assert.equal(b?.accessToken, "a1");
  assert.equal(api.isRevoked(), false);
});

test("a long-lived manager adopts a rotation made by another one", async () => {
  const api = server();
  const { store, peek } = memoryStore(expired);
  const foreground = new SessionManager(store, api.refresh, api.now);
  await foreground.ensureFresh();
  api.advance(900_000);
  await new SessionManager(store, api.refresh, api.now).ensureFresh();
  const tokens = await foreground.ensureFresh();
  assert.equal(tokens?.accessToken, "a2");
  assert.deepEqual(api.presented, ["r0", "r1"]);
  assert.equal(peek()?.refreshToken, "r2");
  assert.equal(api.isRevoked(), false);
});

test("an adopted rotation that has itself expired is refreshed with its own token", async () => {
  const api = server();
  const { store } = memoryStore(expired);
  const foreground = new SessionManager(store, api.refresh, api.now);
  await foreground.ensureFresh();
  api.advance(900_000);
  await new SessionManager(store, api.refresh, api.now).ensureFresh();
  api.advance(900_000);
  const tokens = await foreground.ensureFresh();
  assert.equal(tokens?.accessToken, "a3");
  assert.deepEqual(api.presented, ["r0", "r1", "r2"]);
});

test("an older stored token is never adopted", async () => {
  const api = server();
  const { store, put } = memoryStore(expired);
  const manager = new SessionManager(store, api.refresh, api.now);
  await manager.ensureFresh();
  put(expired);
  api.advance(900_000);
  await manager.ensureFresh();
  assert.deepEqual(api.presented, ["r0", "r1"]);
});

test("a sign-out during another manager's refresh is not undone", async () => {
  const api = server();
  const { store, peek } = memoryStore(expired);
  const foreground = new SessionManager(store, api.refresh, api.now);
  await foreground.load();
  const headless = new SessionManager(
    store,
    async (token) => {
      const fresh = await api.refresh(token);
      await foreground.clear();
      return fresh;
    },
    api.now,
  );
  assert.equal(await headless.ensureFresh(), null);
  assert.equal(peek(), null);
  assert.equal(headless.status(), "anonymous");
});

test("a manager does not resurrect a session another one signed out of", async () => {
  const api = server();
  const { store, peek } = memoryStore(expired);
  const stale = new SessionManager(store, api.refresh, api.now);
  await stale.load();
  const other = new SessionManager(store, api.refresh, api.now);
  await other.load();
  await other.end(async () => {
    throw new Error("network down");
  });

  assert.equal(await stale.ensureFresh(), null);
  assert.deepEqual(api.presented, []);
  assert.equal(peek(), null);
  assert.equal(stale.status(), "anonymous");
});

test("a failed store read is not treated as a sign-out", async () => {
  const api = server();
  const { store, peek } = memoryStore(expired);
  const manager = new SessionManager(store, api.refresh, api.now);
  await manager.load();
  store.read = async () => {
    throw new Error("keychain locked");
  };

  assert.equal((await manager.ensureFresh())?.accessToken, "a1");
  assert.equal(peek()?.refreshToken, "r1");
  assert.equal(manager.status(), "authenticated");
});

test("a sign-out seen only after the refresh is not undone", async () => {
  const api = server();
  const { store, peek, put } = memoryStore(expired);
  const read = store.read;
  const manager = new SessionManager(
    store,
    async (token) => {
      const fresh = await api.refresh(token);
      put(null);
      store.read = read;
      return fresh;
    },
    api.now,
  );
  await manager.load();
  store.read = async () => {
    throw new Error("keychain locked");
  };

  assert.equal(await manager.ensureFresh(), null);
  assert.equal(peek(), null);
  assert.equal(manager.status(), "anonymous");
});

test("a first sign-in whose write is still pending refreshes normally", async () => {
  const api = server();
  const { store, peek } = memoryStore(null);
  const write = store.write;
  store.write = async (tokens) => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await write(tokens);
  };
  const manager = new SessionManager(store, api.refresh, api.now);
  await manager.load();
  const signingIn = manager.set(expired);

  assert.equal((await manager.ensureFresh())?.accessToken, "a1");
  await signingIn;
  assert.equal(peek()?.refreshToken, "r1");
});

test("a sign-in that could not be persisted is not mistaken for a sign-out", async () => {
  const api = server();
  const { store, peek } = memoryStore(null);
  const write = store.write;
  store.write = async () => {
    throw new Error("storage unavailable");
  };
  const manager = new SessionManager(store, api.refresh, api.now);
  await assert.rejects(manager.set(expired), /storage unavailable/);
  store.write = write;

  assert.equal((await manager.ensureFresh())?.accessToken, "a1");
  assert.equal(peek()?.refreshToken, "r1");
});

test("a hung refresh times out, keeps the session and releases the shared lock", async () => {
  const api = server();
  const { store, peek } = memoryStore(expired);
  let finishLate!: (tokens: Tokens) => void;
  const hung = new SessionManager(
    store,
    () => new Promise<Tokens>((resolve) => (finishLate = resolve)),
    api.now,
    () => true,
    20,
  );
  const waiting = new SessionManager(store, api.refresh, api.now);

  const [timedOut, next] = await Promise.all([hung.ensureFresh(), waiting.ensureFresh()]);
  assert.equal(timedOut, null);
  assert.equal(hung.status(), "authenticated");
  assert.equal(next?.accessToken, "a1");

  finishLate({ ...expired, accessToken: "late", refreshToken: "late-r", expiresAt: api.now() + 999_000 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(peek()?.refreshToken, "r1");
  assert.equal(hung.current()?.refreshToken, "r0");
  assert.equal((await hung.ensureFresh())?.accessToken, "a1");
  assert.deepEqual(api.presented, ["r0"]);
});

test("a rejection arriving after the timeout does not clear the session", async () => {
  const api = server();
  const { store, peek } = memoryStore(expired);
  let failLate!: (error: unknown) => void;
  const manager = new SessionManager(
    store,
    () => new Promise<Tokens>((_, reject) => (failLate = reject)),
    api.now,
    () => true,
    20,
  );

  assert.equal(await manager.ensureFresh(), null);
  failLate(new Error("rejected"));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(manager.status(), "authenticated");
  assert.equal(peek()?.refreshToken, "r0");
});
