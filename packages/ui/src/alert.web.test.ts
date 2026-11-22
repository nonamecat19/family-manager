import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { showAlert } from "./alert.web.ts";

const host = globalThis as unknown as { window?: { alert: (text: string) => void; confirm: (text: string) => boolean } };

let confirmAnswer = true;
const alerts: string[] = [];
const confirms: string[] = [];

beforeEach(() => {
  confirmAnswer = true;
  alerts.length = 0;
  confirms.length = 0;
  host.window = {
    alert: (text) => {
      alerts.push(text);
    },
    confirm: (text) => {
      confirms.push(text);
      return confirmAnswer;
    },
  };
});

afterEach(() => {
  delete host.window;
});

describe("showAlert on the web", () => {
  it("asks before a destructive action and runs it when confirmed", () => {
    const remove = vi.fn();
    const cancel = vi.fn();
    showAlert("Delete this recipe?", "It cannot be undone.", [
      { text: "Cancel", style: "cancel", onPress: cancel },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);
    expect(confirms).toEqual(["Delete this recipe?\n\nIt cannot be undone."]);
    expect(remove).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
  });

  it("runs the cancel handler and not the action when the person declines", () => {
    confirmAnswer = false;
    const remove = vi.fn();
    const cancel = vi.fn();
    showAlert("Delete this transaction?", undefined, [
      { text: "Cancel", style: "cancel", onPress: cancel },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);
    expect(confirms).toEqual(["Delete this transaction?"]);
    expect(remove).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("shows a plain message when there is nothing to choose", () => {
    showAlert("Could not save", "Try again.");
    expect(alerts).toEqual(["Could not save\n\nTry again."]);
    expect(confirms).toEqual([]);
  });

  it("calls a lone button after the message is acknowledged", () => {
    const ok = vi.fn();
    showAlert("Saved", undefined, [{ text: "OK", onPress: ok }]);
    expect(alerts).toEqual(["Saved"]);
    expect(ok).toHaveBeenCalledOnce();
  });

  it("does nothing without a browser window", () => {
    delete host.window;
    const remove = vi.fn();
    expect(() => showAlert("Delete?", undefined, [{ text: "Delete", style: "destructive", onPress: remove }])).not.toThrow();
    expect(remove).not.toHaveBeenCalled();
  });
});
