import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIN_REFRESH_INTERVAL_MINUTES,
  subscribeRefreshOnMutation,
  type MutationCacheEvent,
} from "./mutationRefresh.ts";

function fakeCache() {
  const listeners = new Set<(event: MutationCacheEvent) => void>();
  return {
    cache: {
      subscribe(listener: (event: MutationCacheEvent) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    emit(event: MutationCacheEvent) {
      for (const listener of [...listeners]) listener(event);
    },
    size: () => listeners.size,
  };
}

function fakeTimers() {
  const queue = new Map<number, () => void>();
  let next = 1;
  return {
    setTimer: (fn: () => void) => {
      const id = next++;
      queue.set(id, fn);
      return id;
    },
    clearTimer: (handle: unknown) => {
      queue.delete(handle as number);
    },
    flush() {
      const fns = [...queue.values()];
      queue.clear();
      for (const fn of fns) fn();
    },
    pending: () => queue.size,
  };
}

test("the background interval is the platform minimum of 15 minutes", () => {
  assert.equal(MIN_REFRESH_INTERVAL_MINUTES, 15);
});

test("a successful mutation triggers one debounced refresh", () => {
  const { cache, emit } = fakeCache();
  const timers = fakeTimers();
  let calls = 0;
  subscribeRefreshOnMutation(cache, () => {
    calls++;
  }, timers);
  emit({ type: "updated", action: { type: "success" } });
  emit({ type: "updated", action: { type: "success" } });
  emit({ type: "updated", action: { type: "success" } });
  assert.equal(timers.pending(), 1);
  assert.equal(calls, 0);
  timers.flush();
  assert.equal(calls, 1);
});

test("pending, error and non-update events do not refresh", () => {
  const { cache, emit } = fakeCache();
  const timers = fakeTimers();
  let calls = 0;
  subscribeRefreshOnMutation(cache, () => {
    calls++;
  }, timers);
  emit({ type: "updated", action: { type: "pending" } });
  emit({ type: "updated", action: { type: "error" } });
  emit({ type: "added" });
  timers.flush();
  assert.equal(calls, 0);
});

test("unsubscribing stops refreshes and cancels the pending one", () => {
  const { cache, emit, size } = fakeCache();
  const timers = fakeTimers();
  let calls = 0;
  const stop = subscribeRefreshOnMutation(cache, () => {
    calls++;
  }, timers);
  emit({ type: "updated", action: { type: "success" } });
  stop();
  assert.equal(size(), 0);
  assert.equal(timers.pending(), 0);
  timers.flush();
  assert.equal(calls, 0);
});

test("a refresh that rejects does not escape", async () => {
  const { cache, emit } = fakeCache();
  const timers = fakeTimers();
  subscribeRefreshOnMutation(cache, async () => {
    throw new Error("offline");
  }, timers);
  emit({ type: "updated", action: { type: "success" } });
  timers.flush();
  await new Promise((resolve) => setImmediate(resolve));
});
