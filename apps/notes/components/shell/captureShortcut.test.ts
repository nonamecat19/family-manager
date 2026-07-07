import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { CAPTURE_EVENT, listenForCapture } from "./captureShortcut.ts";

const shell = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "desktop", "src-tauri");

function fakeTauri() {
  const handlers = new Map<string, () => void>();
  let unlistened = 0;
  let release: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => (release = resolve));
  const host = {
    __TAURI__: {
      event: {
        listen: async (event: string, handler: () => void) => {
          handlers.set(event, handler);
          await ready;
          return () => {
            unlistened += 1;
            handlers.delete(event);
          };
        },
      },
    },
  };
  return { host, fire: () => handlers.get(CAPTURE_EVENT)?.(), release, unlistened: () => unlistened };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("in a plain browser there is no Tauri global and nothing is listened to", () => {
  let opened = 0;
  const stop = listenForCapture({}, () => (opened += 1));
  stop();
  assert.equal(opened, 0);
  assert.doesNotThrow(() => listenForCapture(undefined, () => undefined)());
});

test("the shell's capture event opens capture and stopping unlistens", async () => {
  const tauri = fakeTauri();
  let opened = 0;
  const stop = listenForCapture(tauri.host, () => (opened += 1));
  tauri.release();
  await tick();
  tauri.fire();
  assert.equal(opened, 1);
  stop();
  assert.equal(tauri.unlistened(), 1);
  tauri.fire();
  assert.equal(opened, 1);
});

test("stopping before the listener is registered still unlistens and ignores the event", async () => {
  const tauri = fakeTauri();
  let opened = 0;
  const stop = listenForCapture(tauri.host, () => (opened += 1));
  stop();
  tauri.fire();
  tauri.release();
  await tick();
  assert.equal(opened, 0);
  assert.equal(tauri.unlistened(), 1);
});

test("the desktop shell emits the same event instead of reloading the page, and may only listen", () => {
  const rust = readFileSync(path.join(shell, "src", "lib.rs"), "utf8");
  assert.match(rust, new RegExp(`const CAPTURE_EVENT: &str = "${CAPTURE_EVENT}";`));
  assert.match(rust, /\.emit_to\(window\.label\(\), CAPTURE_EVENT, \(\)\)/);
  assert.doesNotMatch(rust, /\.navigate\(/);

  const config = JSON.parse(readFileSync(path.join(shell, "tauri.conf.json"), "utf8"));
  assert.equal(config.app.withGlobalTauri, true);
  assert.match(config.app.security.csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost/);

  const capability = JSON.parse(readFileSync(path.join(shell, "capabilities", "default.json"), "utf8"));
  assert.deepEqual(capability.permissions, ["core:event:allow-listen", "core:event:allow-unlisten"]);
});
