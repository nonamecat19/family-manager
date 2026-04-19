export interface Presence {
  hold: (writer: string) => Promise<() => void>;
  live: () => Promise<ReadonlySet<string>>;
}

export interface LockManagerLike {
  request: (name: string, callback: () => Promise<void>) => Promise<unknown>;
  query: () => Promise<{ held?: { name?: string }[] }>;
}

const PREFIX = "fm-notes-writer:";

export function localPresence(): Presence {
  const writers = new Set<string>();
  return {
    hold: async (writer) => {
      writers.add(writer);
      return () => {
        writers.delete(writer);
      };
    },
    live: async () => new Set(writers),
  };
}

export function lockPresence(locks: LockManagerLike): Presence {
  const own = localPresence();
  const ended = new Set<string>();
  return {
    hold: async (writer) => {
      const leave = await own.hold(writer);
      let free = () => {};
      const ending = new Promise<void>((resolve) => {
        free = resolve;
      });
      await new Promise<void>((granted) => {
        locks
          .request(PREFIX + writer, () => {
            granted();
            return ending;
          })
          .catch((error: unknown) => {
            console.warn("[notes] other tabs cannot see this one", error);
            granted();
          });
      });
      return () => {
        ended.add(writer);
        leave();
        free();
      };
    },
    live: async () => {
      const writers = new Set(await own.live());
      for (const { name } of (await locks.query()).held ?? []) {
        const writer = name?.startsWith(PREFIX) ? name.slice(PREFIX.length) : "";
        if (writer !== "" && !ended.has(writer)) writers.add(writer);
      }
      return writers;
    },
  };
}
