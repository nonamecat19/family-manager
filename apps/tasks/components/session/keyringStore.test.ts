import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { SessionManager, type Tokens } from "../../../../packages/auth/src/session.ts";
import { createKeyringTokenStore, KEYRING_COMMANDS, type Invoke } from "./keyringStore.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

interface Call {
  command: string;
  args?: Record<string, unknown>;
}

function fakeKeyring(initial: string | null = null, failing: ReadonlySet<string> = new Set()) {
  const state = { stored: initial, calls: [] as Call[] };
  const invoke: Invoke = async <T,>(command: string, args?: Record<string, unknown>): Promise<T> => {
    state.calls.push({ command, args });
    if (failing.has(command)) throw new Error("keyring unavailable");
    if (command === KEYRING_COMMANDS.get) return state.stored as T;
    if (command === KEYRING_COMMANDS.set) {
      state.stored = String(args?.refreshToken);
      return null as T;
    }
    if (command === KEYRING_COMMANDS.clear) {
      state.stored = null;
      return null as T;
    }
    throw new Error(`unexpected command ${command}`);
  };
  return { state, invoke };
}

const tokens: Tokens = { accessToken: "a", refreshToken: "r1", expiresAt: 10_000_000, generation: 0 };

test("an empty keyring reads as no session", async () => {
  const { state, invoke } = fakeKeyring();
  const store = createKeyringTokenStore(invoke);
  assert.equal(await store.read(), null);
  assert.equal(await store.read(), null);
  assert.deepEqual(state.calls.map((call) => call.command), [KEYRING_COMMANDS.get]);
});

test("a kept refresh token comes back as an expired session that must refresh first", async () => {
  const { invoke } = fakeKeyring("kept");
  const store = createKeyringTokenStore(invoke);
  const restored = await store.read();
  assert.deepEqual(restored, { accessToken: "", refreshToken: "kept", expiresAt: 0, generation: 0 });
});

test("only the refresh token crosses into the keyring, once per rotation", async () => {
  const { state, invoke } = fakeKeyring();
  const store = createKeyringTokenStore(invoke);
  await store.write(tokens);
  await store.write({ ...tokens, accessToken: "a2", generation: 3 });
  await store.write({ ...tokens, accessToken: "a3", refreshToken: "r2" });
  const sets = state.calls.filter((call) => call.command === KEYRING_COMMANDS.set);
  assert.deepEqual(sets.map((call) => call.args), [{ refreshToken: "r1" }, { refreshToken: "r2" }]);
  assert.equal(state.stored, "r2");
  assert.equal((await store.read())?.accessToken, "a3");
});

test("sign-out clears the keyring entry", async () => {
  const { state, invoke } = fakeKeyring("kept");
  const session = new SessionManager(createKeyringTokenStore(invoke), async () => tokens, () => 0);
  await session.load();
  assert.equal(session.status(), "authenticated");
  await session.end();
  assert.equal(session.status(), "anonymous");
  assert.equal(state.stored, null);
});

test("a rejected refresh clears the keyring entry", async () => {
  const { state, invoke } = fakeKeyring("revoked");
  const session = new SessionManager(
    createKeyringTokenStore(invoke),
    async () => {
      throw new Error("unauthenticated");
    },
    () => 1_000,
  );
  assert.equal(await session.ensureFresh(), null);
  assert.equal(session.status(), "anonymous");
  assert.equal(state.stored, null);
});

test("a restored session refreshes on first use and keeps the rotated token", async () => {
  const { state, invoke } = fakeKeyring("kept");
  const presented: string[] = [];
  const session = new SessionManager(
    createKeyringTokenStore(invoke),
    async (refreshToken) => {
      presented.push(refreshToken);
      return { ...tokens, accessToken: "fresh", refreshToken: "rotated" };
    },
    () => 1_000,
  );
  assert.equal((await session.ensureFresh())?.accessToken, "fresh");
  assert.deepEqual(presented, ["kept"]);
  assert.equal(state.stored, "rotated");
});

test("an unavailable keyring degrades to a memory-only session", async () => {
  const failing = new Set<string>([KEYRING_COMMANDS.get, KEYRING_COMMANDS.set, KEYRING_COMMANDS.clear]);
  const { invoke } = fakeKeyring("kept", failing);
  const store = createKeyringTokenStore(invoke);
  assert.equal(await store.read(), null);
  await store.write(tokens);
  assert.equal((await store.read())?.refreshToken, "r1");
  await store.clear();
  assert.equal(await store.read(), null);
});

test("a failed write removes the older token rather than leave it behind", async () => {
  const { state, invoke } = fakeKeyring("older", new Set<string>([KEYRING_COMMANDS.set]));
  const store = createKeyringTokenStore(invoke);
  await store.write(tokens);
  assert.equal(state.stored, null);
  assert.equal((await store.read())?.refreshToken, "r1");
});

test("a sign-in during the first read is not overwritten by the kept token", async () => {
  let release: (value: string) => void = () => {};
  const pending = new Promise<string>((resolve) => {
    release = resolve;
  });
  const invoke: Invoke = async <T,>(command: string): Promise<T> => {
    if (command === KEYRING_COMMANDS.get) return (await pending) as T;
    return null as T;
  };
  const store = createKeyringTokenStore(invoke);
  const reading = store.read();
  await store.write(tokens);
  release("stale");
  assert.equal((await reading)?.refreshToken, "r1");
});

test("the store never logs", () => {
  const source = readFileSync(path.join(here, "keyringStore.ts"), "utf8");
  assert.doesNotMatch(source, /console\./);
});

test("the Tauri API reaches only the desktop export, and only inside Tauri", () => {
  const web = readFileSync(path.join(here, "tokenStore.web.ts"), "utf8");
  const desktop = readFileSync(path.join(here, "desktopTokenStore.ts"), "utf8");
  const native = readFileSync(path.join(here, "tokenStore.ts"), "utf8");
  assert.doesNotMatch(web, /@tauri-apps|keyringStore|^import .*desktopTokenStore/m);
  assert.match(web, /process\.env\.EXPO_PUBLIC_DESKTOP_SHELL === "tauri"\n\s+\? \{/);
  assert.match(web, /\n\s+: secureTokenStore;\n$/);
  assert.equal([...web.matchAll(/await import\("\.\/desktopTokenStore\.ts"\)/g)].length, 3);
  assert.match(desktop, /^import \{ invoke, isTauri \} from "@tauri-apps\/api\/core";$/m);
  assert.match(desktop, /isTauri\(\) \? createKeyringTokenStore\(invoke\) : secureTokenStore/);
  assert.doesNotMatch(native, /tauri/i);
  assert.match(native, /secureTokenStore as tasksTokenStore/);
});

test("only the desktop builds turn the keyring on", () => {
  const repo = path.join(here, "..", "..", "..", "..");
  const recipe = readFileSync(path.join(repo, "justfile"), "utf8").match(/^desktop-build .*\n((?: {4}.*\n)+)/m)?.[1] ?? "";
  assert.match(recipe, /EXPO_PUBLIC_DESKTOP_SHELL=tauri pnpm --filter @fm\/app-\{\{app\}\} exec expo export --platform web/);
  const pkgbuild = readFileSync(path.join(here, "..", "..", "desktop", "packaging", "PKGBUILD"), "utf8");
  assert.match(pkgbuild, /EXPO_PUBLIC_DESKTOP_SHELL=tauri pnpm --filter @fm\/app-tasks exec expo export --platform web/);
  assert.doesNotMatch(readFileSync(path.join(here, "..", "..", "app.config.js"), "utf8"), /EXPO_PUBLIC_DESKTOP_SHELL/);
});

test("the commands named here are the commands the shell registers", () => {
  const rust = readFileSync(path.join(here, "..", "..", "desktop", "src-tauri", "src", "lib.rs"), "utf8");
  for (const command of Object.values(KEYRING_COMMANDS)) {
    assert.match(rust, new RegExp(`fn ${command}\\(`));
  }
});
