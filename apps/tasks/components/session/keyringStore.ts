import type { TokenStore, Tokens } from "@fm/auth";

export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export const KEYRING_COMMANDS = {
  get: "session_get",
  set: "session_set",
  clear: "session_clear",
} as const;

export function restoredTokens(refreshToken: string): Tokens {
  return { accessToken: "", refreshToken, expiresAt: 0, generation: 0 };
}

export function createKeyringTokenStore(invoke: Invoke): TokenStore {
  let session: Tokens | null = null;
  let kept: string | null = null;
  let touched = false;
  let restoring: Promise<void> | null = null;

  const restore = async (): Promise<void> => {
    const refreshToken = await invoke<string | null>(KEYRING_COMMANDS.get).catch(() => null);
    if (touched || typeof refreshToken !== "string" || refreshToken === "") return;
    session = restoredTokens(refreshToken);
    kept = refreshToken;
  };

  return {
    async read(): Promise<Tokens | null> {
      restoring ??= restore();
      await restoring;
      return session && { ...session };
    },
    async write(tokens: Tokens): Promise<void> {
      touched = true;
      session = { ...tokens };
      if (kept === tokens.refreshToken) return;
      try {
        await invoke<null>(KEYRING_COMMANDS.set, { refreshToken: tokens.refreshToken });
        kept = tokens.refreshToken;
      } catch {
        kept = null;
        await invoke<null>(KEYRING_COMMANDS.clear).catch(() => null);
      }
    },
    async clear(): Promise<void> {
      touched = true;
      session = null;
      kept = null;
      try {
        await invoke<null>(KEYRING_COMMANDS.clear);
      } catch {
        return;
      }
    },
  };
}
