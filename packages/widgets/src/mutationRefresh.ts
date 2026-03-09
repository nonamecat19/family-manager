export interface MutationCacheLike {
  subscribe(listener: (event: MutationCacheEvent) => void): () => void;
}

export interface MutationCacheEvent {
  type: string;
  action?: { type: string };
}

export const MUTATION_REFRESH_DEBOUNCE_MS = 750;

export const MIN_REFRESH_INTERVAL_MINUTES = 15;

export interface MutationRefreshOptions {
  debounceMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export function subscribeRefreshOnMutation(
  cache: MutationCacheLike,
  refresh: () => Promise<void> | void,
  options: MutationRefreshOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? MUTATION_REFRESH_DEBOUNCE_MS;
  const setTimer =
    options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let pending: unknown = null;

  const unsubscribe = cache.subscribe((event) => {
    if (event.type !== "updated" || event.action?.type !== "success") return;
    if (pending !== null) clearTimer(pending);
    pending = setTimer(() => {
      pending = null;
      void Promise.resolve(refresh()).catch(() => undefined);
    }, debounceMs);
  });

  return () => {
    unsubscribe();
    if (pending !== null) {
      clearTimer(pending);
      pending = null;
    }
  };
}
