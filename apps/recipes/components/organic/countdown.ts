export interface Countdown {
  remainingMs: number;
  deadline: number | null;
}

export function remainingMilliseconds(timer: Countdown, now: number): number {
  return timer.deadline === null ? timer.remainingMs : Math.max(0, timer.deadline - now);
}

export function startCountdown(timer: Countdown, now: number): Countdown {
  return timer.deadline === null && timer.remainingMs > 0
    ? { ...timer, deadline: now + timer.remainingMs }
    : timer;
}

export function pauseCountdown(timer: Countdown, now: number): Countdown {
  return { remainingMs: remainingMilliseconds(timer, now), deadline: null };
}
