export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  generation: number;
}

export interface TokenStore {
  read(): Promise<Tokens | null>;
  write(tokens: Tokens): Promise<void>;
  clear(): Promise<void>;
}

export type SessionStatus = "loading" | "authenticated" | "anonymous";

export const REFRESH_MARGIN_MS = 60_000;

export const BEFORE_END_TIMEOUT_MS = 3_000;

export type BeforeEndHook = () => Promise<void> | void;

export function isExpired(tokens: Tokens, now: number): boolean {
  return now >= tokens.expiresAt;
}

export function needsRefresh(tokens: Tokens, now: number): boolean {
  return now >= tokens.expiresAt - REFRESH_MARGIN_MS;
}

export function msUntilRefresh(tokens: Tokens, now: number): number {
  return Math.max(0, tokens.expiresAt - REFRESH_MARGIN_MS - now);
}

export function tokensFromResponse(
  res: { accessToken: string; refreshToken: string; expiresIn: number | bigint },
  now: number,
): Tokens {
  return {
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    expiresAt: now + Number(res.expiresIn) * 1000,
    generation: 0,
  };
}

export class SessionManager {
  private tokens: Tokens | null = null;
  private inFlight: Promise<Tokens | null> | null = null;
  private loaded = false;
  private generation = 0;
  private readonly beforeEnd = new Set<BeforeEndHook>();

  private readonly store: TokenStore;
  private readonly refreshFn: (refreshToken: string) => Promise<Tokens>;
  private readonly now: () => number;
  private readonly isRejection: (error: unknown) => boolean;

  constructor(
    store: TokenStore,
    refreshFn: (refreshToken: string) => Promise<Tokens>,
    now: () => number = Date.now,
    isRejection: (error: unknown) => boolean = () => true,
  ) {
    this.store = store;
    this.refreshFn = refreshFn;
    this.now = now;
    this.isRejection = isRejection;
  }

  currentGeneration(): number {
    return this.generation;
  }

  async load(): Promise<Tokens | null> {
    if (!this.loaded) {
      this.tokens = await this.store.read();
      this.generation = this.tokens?.generation ?? 0;
      this.loaded = true;
    }
    return this.tokens;
  }

  current(): Tokens | null {
    return this.tokens;
  }

  status(): SessionStatus {
    if (!this.loaded) return "loading";
    return this.tokens ? "authenticated" : "anonymous";
  }

  async set(tokens: Tokens): Promise<void> {
    this.generation++;
    const tokensWithGen = { ...tokens, generation: this.generation };
    this.tokens = tokensWithGen;
    this.loaded = true;
    await this.store.write(tokensWithGen);
  }

  async clear(): Promise<void> {
    this.generation++;
    this.tokens = null;
    this.loaded = true;
    this.inFlight = null;
    await this.store.clear();
  }

  onBeforeEnd(hook: BeforeEndHook): () => void {
    this.beforeEnd.add(hook);
    return () => {
      this.beforeEnd.delete(hook);
    };
  }

  async end(
    revoke?: (refreshToken: string) => Promise<void>,
    hookTimeoutMs: number = BEFORE_END_TIMEOUT_MS,
  ): Promise<void> {
    const tokens = this.tokens;
    const genAtStart = this.generation;
    if (tokens) {
      await this.runBeforeEnd(hookTimeoutMs);
    }
    if (this.generation !== genAtStart) {
      return;
    }
    if (revoke && tokens) {
      try {
        await revoke(tokens.refreshToken);
      } catch (error) {
        void error;
      }
    }
    if (this.generation !== genAtStart) {
      return;
    }
    await this.clear();
  }

  private async runBeforeEnd(timeoutMs: number): Promise<void> {
    const hooks = [...this.beforeEnd];
    if (hooks.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    const settled = Promise.allSettled(hooks.map(async (hook) => hook()));
    await Promise.race([settled, deadline]);
    clearTimeout(timer);
  }

  async ensureFresh(): Promise<Tokens | null> {
    await this.load();
    const tokens = this.tokens;
    const genAtStart = this.generation;
    if (!tokens) return null;
    if (!needsRefresh(tokens, this.now())) return tokens;

    this.inFlight ??= this.doRefresh(tokens.refreshToken, genAtStart).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  async forceRefresh(): Promise<Tokens | null> {
    await this.load();
    const tokens = this.tokens;
    const genAtStart = this.generation;
    if (!tokens) return null;

    this.inFlight ??= this.doRefresh(tokens.refreshToken, genAtStart).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async doRefresh(refreshToken: string, expectedGeneration: number): Promise<Tokens | null> {
    try {
      const fresh = await this.refreshFn(refreshToken);
      if (this.generation !== expectedGeneration) {
        return null;
      }
      await this.set(fresh);
      return fresh;
    } catch (error) {
      if (this.isRejection(error)) {
        await this.clear();
      }
      return null;
    }
  }
}
