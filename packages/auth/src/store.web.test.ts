import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { SessionManager, type Tokens } from "./session.ts";
import { getInstallId, secureTokenStore } from "./store.web.ts";

const tokens: Tokens = { accessToken: "a", refreshToken: "r", expiresAt: 10_000_000, generation: 0 };

const refresh = async (): Promise<Tokens> => ({ ...tokens, accessToken: "a2", refreshToken: "r2" });

function forbidPersistence(): () => void {
  const names = ["localStorage", "sessionStorage", "indexedDB", "document"] as const;
  const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get: () => {
        throw new Error(`the web token store touched ${name}`);
      },
    });
  }
  return () => {
    for (const [name, original] of originals) {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  };
}

test("a web session lives in memory only and ends with sign-out", async () => {
  const restore = forbidPersistence();
  try {
    const session = new SessionManager(secureTokenStore, refresh, () => 0);
    await session.load();
    assert.equal(session.status(), "anonymous");

    await session.set(tokens);
    assert.equal(session.status(), "authenticated");
    assert.equal((await secureTokenStore.read())?.refreshToken, "r");

    await session.forceRefresh();
    assert.equal((await secureTokenStore.read())?.refreshToken, "r2");

    await session.end();
    assert.equal(session.status(), "anonymous");
    assert.equal(await secureTokenStore.read(), null);
  } finally {
    restore();
  }
});

test("a caller cannot change the stored session through what it wrote or read", async () => {
  const written = { ...tokens };
  await secureTokenStore.write(written);
  written.refreshToken = "changed";
  const read = await secureTokenStore.read();
  assert.ok(read);
  read.refreshToken = "changed";
  assert.equal((await secureTokenStore.read())?.refreshToken, "r");
  await secureTokenStore.clear();
});

test("a browser has no install id", async () => {
  assert.equal(await getInstallId(), "");
});

test("the package entry leaves the store extension off so the bundler can pick the web one", async () => {
  const entry = await readFile(new URL("./index.ts", import.meta.url), "utf8");
  assert.match(entry, /from "\.\/store";/);
});
