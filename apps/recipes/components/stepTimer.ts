import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { pauseCountdown, remainingMilliseconds, startCountdown, type Countdown } from "./organic/countdown.ts";

export function mmss(total: number): string {
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${`${secs}`.padStart(2, "0")}`;
}

function fresh(seconds: number): Countdown {
  return { remainingMs: seconds * 1000, deadline: null };
}

export function useStepTimer(seconds: number, resetKey: string) {
  const [held, setHeld] = useState(() => ({ key: resetKey, timer: fresh(seconds) }));
  const current = held.key === resetKey ? held : { key: resetKey, timer: fresh(seconds) };
  if (held.key !== resetKey) setHeld(current);
  const [now, setNow] = useState(Date.now);
  const remaining = Math.ceil(remainingMilliseconds(current.timer, now) / 1000);
  const done = remaining === 0;
  const running = current.timer.deadline !== null && !done;

  useEffect(() => {
    if (!running) return;
    const update = () => setNow(Date.now());
    const interval = setInterval(update, 1000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") update();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [running]);

  const toggle = () => {
    const currentTime = Date.now();
    setNow(currentTime);
    setHeld((h) => {
      const timer = h.key === resetKey ? h.timer : fresh(seconds);
      if (remainingMilliseconds(timer, currentTime) === 0) return { key: resetKey, timer: fresh(seconds) };
      return {
        key: resetKey,
        timer: timer.deadline === null ? startCountdown(timer, currentTime) : pauseCountdown(timer, currentTime),
      };
    });
  };

  return { remaining, done, running, toggle };
}
