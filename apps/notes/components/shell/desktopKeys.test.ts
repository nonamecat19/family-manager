import assert from "node:assert/strict";
import { test } from "node:test";

import { bindDesktopKeys, type DesktopShortcutHandlers, type KeyEvent } from "./desktopKeys.ts";

type Listener = (event: KeyEvent) => void;

function fakeWindow() {
  const listeners: { listener: Listener; capture: boolean }[] = [];
  return {
    listeners,
    addEventListener: (_type: "keydown", listener: Listener, capture = false) => listeners.push({ listener, capture }),
    removeEventListener: (_type: "keydown", listener: Listener, capture = false) => {
      const index = listeners.findIndex((entry) => entry.listener === listener && entry.capture === capture);
      if (index >= 0) listeners.splice(index, 1);
    },
    press(code: string, options: { insideField: boolean; ctrlKey?: boolean; key?: string }) {
      let prevented = false;
      const event = {
        code,
        key: options.key ?? "",
        ctrlKey: options.ctrlKey ?? true,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        get defaultPrevented() {
          return prevented;
        },
        preventDefault: () => (prevented = true),
      };
      for (const entry of listeners.filter((item) => item.capture)) entry.listener(event);
      if (!options.insideField) for (const entry of listeners.filter((item) => !item.capture)) entry.listener(event);
      return prevented;
    },
  };
}

function recorder() {
  const calls: string[] = [];
  const handlers: DesktopShortcutHandlers = {
    onPalette: () => calls.push("palette"),
    onNewNote: () => calls.push("newNote"),
    onFocus: () => calls.push("focus"),
    onShortcuts: () => calls.push("shortcuts"),
    onLeaveFocus: () => {
      calls.push("leaveFocus");
      return true;
    },
  };
  return { calls, handlers };
}

test("Ctrl+N makes a note even from a text field that stops the key from bubbling", () => {
  const target = fakeWindow();
  const { calls, handlers } = recorder();
  bindDesktopKeys(target, () => handlers);
  assert.equal(target.press("KeyN", { insideField: true }), true);
  assert.deepEqual(calls, ["newNote"]);
});

test("Ctrl+N runs once when the key reaches the window", () => {
  const target = fakeWindow();
  const { calls, handlers } = recorder();
  bindDesktopKeys(target, () => handlers);
  target.press("KeyN", { insideField: false });
  assert.deepEqual(calls, ["newNote"]);
});

test("the other shortcuts still wait for the bubble, so a field can claim them first", () => {
  const target = fakeWindow();
  const { calls, handlers } = recorder();
  bindDesktopKeys(target, () => handlers);
  target.press("KeyK", { insideField: true });
  target.press("Period", { insideField: true });
  assert.deepEqual(calls, []);
  target.press("KeyK", { insideField: false });
  target.press("Period", { insideField: false });
  target.press("Slash", { insideField: false });
  target.press("Escape", { insideField: false, ctrlKey: false, key: "Escape" });
  assert.deepEqual(calls, ["palette", "focus", "shortcuts", "leaveFocus"]);
});

test("unbinding removes both listeners", () => {
  const target = fakeWindow();
  const { handlers } = recorder();
  const stop = bindDesktopKeys(target, () => handlers);
  assert.equal(target.listeners.length, 2);
  stop();
  assert.equal(target.listeners.length, 0);
});
