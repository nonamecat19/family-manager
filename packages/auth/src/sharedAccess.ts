import type { TokenStore, Tokens } from "./session.ts";

export interface SecureStoreOptionsLike {
  accessGroup?: string;
}

export interface SecureStoreLike {
  getItemAsync(key: string, options?: SecureStoreOptionsLike): Promise<string | null>;
  setItemAsync(key: string, value: string, options?: SecureStoreOptionsLike): Promise<void>;
  deleteItemAsync(key: string, options?: SecureStoreOptionsLike): Promise<void>;
}

export function parseTokens(raw: string): Tokens | null {
  try {
    const parsed = JSON.parse(raw) as Partial<Tokens>;
    if (
      typeof parsed.accessToken !== "string" ||
      typeof parsed.refreshToken !== "string" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null;
    }
    return parsed as Tokens;
  } catch {
    return null;
  }
}

function createDefaultStore(secureStore: SecureStoreLike, key: string): TokenStore {
  return {
    async read(): Promise<Tokens | null> {
      const raw = await secureStore.getItemAsync(key);
      if (!raw) return null;
      const tokens = parseTokens(raw);
      if (!tokens) {
        await secureStore.deleteItemAsync(key);
        return null;
      }
      return tokens;
    },

    async write(tokens: Tokens): Promise<void> {
      await secureStore.setItemAsync(key, JSON.stringify(tokens));
    },

    async clear(): Promise<void> {
      await secureStore.deleteItemAsync(key);
    },
  };
}

async function attempt(operation: () => Promise<unknown>): Promise<boolean> {
  try {
    await operation();
    return true;
  } catch {
    return false;
  }
}

function createSharedStore(
  secureStore: SecureStoreLike,
  key: string,
  accessGroup: string,
  legacyGroup: string,
): TokenStore {
  const shared: SecureStoreOptionsLike = { accessGroup };
  const legacy: SecureStoreOptionsLike = { accessGroup: legacyGroup };

  async function readParsed(options: SecureStoreOptionsLike): Promise<Tokens | null> {
    const raw = await secureStore.getItemAsync(key, options);
    if (!raw) return null;
    const tokens = parseTokens(raw);
    if (!tokens) {
      await attempt(() => secureStore.deleteItemAsync(key, options));
      return null;
    }
    return tokens;
  }

  return {
    async read(): Promise<Tokens | null> {
      const inGroup = await readParsed(shared);
      if (inGroup) return inGroup;
      const old = await readParsed(legacy);
      if (!old) return null;
      const moved = await attempt(() =>
        secureStore.setItemAsync(key, JSON.stringify(old), shared),
      );
      if (moved) await attempt(() => secureStore.deleteItemAsync(key, legacy));
      return old;
    },

    async write(tokens: Tokens): Promise<void> {
      const value = JSON.stringify(tokens);
      const stored = await attempt(() => secureStore.setItemAsync(key, value, shared));
      if (stored) {
        await attempt(() => secureStore.deleteItemAsync(key, legacy));
        return;
      }
      await attempt(() => secureStore.deleteItemAsync(key, shared));
      await secureStore.setItemAsync(key, value, legacy);
    },

    async clear(): Promise<void> {
      const groupCleared = await attempt(() => secureStore.deleteItemAsync(key, shared));
      const legacyCleared = await attempt(() => secureStore.deleteItemAsync(key, legacy));
      if (!groupCleared || !legacyCleared) {
        await secureStore.deleteItemAsync(key, groupCleared ? legacy : shared);
      }
    },
  };
}

export function createTokenStore(
  secureStore: SecureStoreLike,
  key: string,
  accessGroup?: string | null,
  legacyGroup?: string | null,
): TokenStore {
  if (!accessGroup || !legacyGroup) return createDefaultStore(secureStore, key);
  return createSharedStore(secureStore, key, accessGroup, legacyGroup);
}
