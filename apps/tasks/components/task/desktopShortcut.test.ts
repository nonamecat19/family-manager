import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { taskShortcut } from "./shortcutKeys.ts";

const shell = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "desktop", "src-tauri");
const notesShell = path.resolve(shell, "..", "..", "..", "notes", "desktop", "src-tauri");

const read = (...parts: string[]) => readFileSync(path.join(...parts), "utf8");

test("the shell's script presses the app's own new-task key, with nothing that would suppress it", () => {
  const rust = read(shell, "src", "lib.rs");
  const script = rust.match(/const NEW_TASK_SCRIPT: &str = r#"(.*)"#;/)?.[1];
  assert.ok(script, "NEW_TASK_SCRIPT not found in lib.rs");
  assert.match(script, /^window\.dispatchEvent\(new KeyboardEvent\("keydown", \{ key: "([^"]+)", bubbles: true, cancelable: true \}\)\);$/);
  const key = script.match(/key: "([^"]+)"/)?.[1] ?? "";
  assert.equal(
    taskShortcut({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, typing: false, modal: false }),
    "new",
  );
  assert.match(rust, /window\.eval\(NEW_TASK_SCRIPT\)/);
  assert.doesNotMatch(rust, /\.navigate\(|\.emit|\.emit_to\(/);
});

test("Ctrl+Alt+Space does not clash with the notes shell's Ctrl+Shift+Space", () => {
  const rust = read(shell, "src", "lib.rs");
  assert.match(rust, /Shortcut::new\(Some\(Modifiers::CONTROL \| Modifiers::ALT\), Code::Space\)/);
  assert.match(read(notesShell, "src", "lib.rs"), /Shortcut::new\(Some\(Modifiers::CONTROL \| Modifiers::SHIFT\), Code::Space\)/);
});

test("the webview gets no Tauri global and only the three keyring commands", () => {
  const config = JSON.parse(read(shell, "tauri.conf.json"));
  assert.equal(config.app.withGlobalTauri, false);
  assert.equal(config.app.windows[0].minWidth, 1024);
  assert.deepEqual(config.plugins, {});
  assert.doesNotMatch(config.app.security.csp, /unsafe-eval|\*/);
  assert.match(config.app.security.csp, /^default-src 'self';/);
  assert.match(config.app.security.csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost /);

  const capability = JSON.parse(read(shell, "capabilities", "default.json"));
  assert.deepEqual(capability.windows, ["main"]);
  assert.equal(capability.remote, undefined);
  assert.deepEqual(capability.permissions, ["allow-session-get", "allow-session-set", "allow-session-clear"]);

  const commands = ["session_get", "session_set", "session_clear"];
  const build = read(shell, "build.rs");
  assert.deepEqual(
    [...(build.match(/\.commands\(&\[([^\]]*)\]\)/)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((match) => match[1]),
    commands,
  );
  const rust = read(shell, "src", "lib.rs");
  assert.deepEqual(
    [...(rust.match(/generate_handler!\[([^\]]*)\]/)?.[1] ?? "").matchAll(/\w+/g)].map((match) => match[0]),
    commands,
  );
  assert.match(read(shell, "Cargo.toml"), /^\[dependencies\]\ntauri = .*\ntauri-plugin-global-shortcut = .*\nkeyring = .*\n\n/m);
});
