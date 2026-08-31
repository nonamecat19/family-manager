import assert from "node:assert/strict";
import { test } from "node:test";

import { createTokenStore, type SecureStoreLike, type SecureStoreOptionsLike } from "./sharedAccess.ts";
import type { Tokens } from "./session.ts";

const KEY = "fm.session";
const GROUP = "TEAM.group.dev.familymanager.finance";
const LEGACY = "TEAM.dev.familymanager.finance";

function tokens(generation: number, access = "a"): Tokens {
  return { accessToken: access, refreshToken: "r", expiresAt: 1000, generation };
}

function fakeStore(options: { failGroupWrite?: boolean; failGroupRead?: boolean } = {}) {
  const items = new Map<string, string>();
  const calls: string[] = [];
  const slot = (key: string, o?: SecureStoreOptionsLike) => `${o?.accessGroup ?? "default"}:${key}`;
  const matching = (key: string, o?: SecureStoreOptionsLike) =>
    o?.accessGroup ? [slot(key, o)] : [...items.keys()].filter((k) => k.endsWith(`:${key}`));
  const store: SecureStoreLike = {
    async getItemAsync(key, o) {
      calls.push(`get ${slot(key, o)}`);
      if (options.failGroupRead && o?.accessGroup === GROUP) throw new Error("group read");
      const hit = matching(key, o).find((k) => items.has(k));
      return hit ? (items.get(hit) ?? null) : null;
    },
    async setItemAsync(key, value, o) {
      calls.push(`set ${slot(key, o)}`);
      if (options.failGroupWrite && o?.accessGroup === GROUP) throw new Error("group write");
      items.set(slot(key, o), value);
    },
    async deleteItemAsync(key, o) {
      calls.push(`delete ${slot(key, o)}`);
      for (const k of matching(key, o)) items.delete(k);
    },
  };
  return { store, items, calls };
}

function ungrouped(calls: string[]): string[] {
  return calls.filter((c) => c.includes(" default:"));
}

test("without an access group the calls are exactly the legacy ones", async () => {
  const { store, calls, items } = fakeStore();
  const sut = createTokenStore(store, KEY, null, null);
  await sut.write(tokens(1));
  assert.deepEqual(calls, [`set default:${KEY}`]);
  assert.deepEqual(await sut.read(), tokens(1));
  await sut.clear();
  assert.equal(items.size, 0);
  assert.deepEqual(calls.slice(1), [`get default:${KEY}`, `delete default:${KEY}`]);
});

test("a group without a legacy group stays on the legacy path", async () => {
  const { store, calls } = fakeStore();
  const sut = createTokenStore(store, KEY, GROUP, null);
  await sut.write(tokens(1));
  assert.deepEqual(calls, [`set default:${KEY}`]);
});

test("without an access group an invalid item is deleted and reads null", async () => {
  const { store, items } = fakeStore();
  items.set(`default:${KEY}`, "{bad");
  const sut = createTokenStore(store, KEY, undefined);
  assert.equal(await sut.read(), null);
  assert.equal(items.size, 0);
});

test("with a group, a write followed by reads returns the tokens and never goes ungrouped", async () => {
  const { store, items, calls } = fakeStore();
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  await sut.write(tokens(2));
  assert.deepEqual(JSON.parse(items.get(`${GROUP}:${KEY}`) ?? "null"), tokens(2));
  assert.deepEqual(await sut.read(), tokens(2));
  assert.deepEqual(await sut.read(), tokens(2));
  await sut.clear();
  assert.deepEqual(ungrouped(calls), []);
});

test("a legacy item is moved into the group and retired", async () => {
  const { store, items } = fakeStore();
  items.set(`${LEGACY}:${KEY}`, JSON.stringify(tokens(3)));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  assert.deepEqual(await sut.read(), tokens(3));
  assert.deepEqual(JSON.parse(items.get(`${GROUP}:${KEY}`) ?? "null"), tokens(3));
  assert.equal(items.has(`${LEGACY}:${KEY}`), false);
});

test("the legacy item is kept and readable when the group write fails", async () => {
  const { store, items } = fakeStore({ failGroupWrite: true });
  items.set(`${LEGACY}:${KEY}`, JSON.stringify(tokens(3)));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  assert.deepEqual(await sut.read(), tokens(3));
  assert.deepEqual(await sut.read(), tokens(3));
  assert.equal(items.has(`${LEGACY}:${KEY}`), true);
});

test("a failing group write falls back to the legacy group and drops the group copy", async () => {
  const { store, items } = fakeStore({ failGroupWrite: true });
  items.set(`${GROUP}:${KEY}`, JSON.stringify(tokens(1, "older")));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  await sut.write(tokens(2, "newer"));
  assert.equal(items.has(`${GROUP}:${KEY}`), false);
  assert.deepEqual(JSON.parse(items.get(`${LEGACY}:${KEY}`) ?? "null"), tokens(2, "newer"));
  assert.equal((await sut.read())?.accessToken, "newer");
});

test("a rotation after migration leaves no superseded copy anywhere", async () => {
  const { store, items } = fakeStore();
  items.set(`${LEGACY}:${KEY}`, JSON.stringify(tokens(1, "old")));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  await sut.read();
  await sut.write(tokens(2, "rotated"));
  assert.deepEqual([...items.keys()], [`${GROUP}:${KEY}`]);
});

test("the group copy wins and a stale legacy copy is retired on the next write", async () => {
  const { store, items } = fakeStore();
  items.set(`${LEGACY}:${KEY}`, JSON.stringify(tokens(1, "old")));
  items.set(`${GROUP}:${KEY}`, JSON.stringify(tokens(4, "new")));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  assert.equal((await sut.read())?.accessToken, "new");
  await sut.write(tokens(5, "newest"));
  assert.equal(items.has(`${LEGACY}:${KEY}`), false);
});

test("an unreadable group makes the read fail instead of reviving the legacy copy", async () => {
  const { store, items } = fakeStore({ failGroupRead: true });
  items.set(`${LEGACY}:${KEY}`, JSON.stringify(tokens(1)));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  await assert.rejects(() => sut.read());
  assert.equal(items.has(`${GROUP}:${KEY}`), false);
});

test("clear removes every copy", async () => {
  const { store, items } = fakeStore();
  items.set(`${LEGACY}:${KEY}`, JSON.stringify(tokens(1)));
  items.set(`${GROUP}:${KEY}`, JSON.stringify(tokens(2)));
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  await sut.clear();
  assert.equal(items.size, 0);
});

test("an invalid group item is dropped and reads as signed out", async () => {
  const { store, items } = fakeStore();
  items.set(`${GROUP}:${KEY}`, "nope");
  const sut = createTokenStore(store, KEY, GROUP, LEGACY);
  assert.equal(await sut.read(), null);
  assert.equal(items.size, 0);
});
