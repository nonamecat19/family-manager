import type { Tokens } from "./session.ts";

export interface RefreshableSession {
  load(): Promise<unknown>;
  current(): Tokens | null;
  forceRefresh(): Promise<Tokens | null>;
}

export async function refreshUnlessRotated(session: RefreshableSession, rejected: string): Promise<string | null> {
  await session.load();
  const current = session.current();
  if (current && current.accessToken !== rejected) return current.accessToken;
  const tokens = await session.forceRefresh();
  return tokens?.accessToken ?? null;
}
