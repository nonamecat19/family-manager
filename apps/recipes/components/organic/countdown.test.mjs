import assert from "node:assert/strict";
import test from "node:test";
import { pauseCountdown, remainingMilliseconds, startCountdown } from "./countdown.ts";

test("countdown catches up after a suspended app resumes", () => {
  const timer = startCountdown({ remainingMs: 60_000, deadline: null }, 1_000);
  assert.equal(remainingMilliseconds(timer, 46_000), 15_000);
  assert.equal(remainingMilliseconds(timer, 90_000), 0);
});

test("pause and resume preserve partial seconds and exclude paused time", () => {
  const started = startCountdown({ remainingMs: 60_000, deadline: null }, 1_000);
  const paused = pauseCountdown(started, 2_250);
  assert.equal(remainingMilliseconds(paused, 50_000), 58_750);
  const resumed = startCountdown(paused, 50_000);
  assert.equal(remainingMilliseconds(resumed, 50_750), 58_000);
  assert.equal(remainingMilliseconds(resumed, 108_750), 0);
});

test("starting an active or elapsed countdown does not extend it", () => {
  const timer = startCountdown({ remainingMs: 1_000, deadline: null }, 1_000);
  assert.deepEqual(startCountdown(timer, 1_500), timer);
  assert.deepEqual(startCountdown(pauseCountdown(timer, 3_000), 4_000), {
    remainingMs: 0,
    deadline: null,
  });
});
