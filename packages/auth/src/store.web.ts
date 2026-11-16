import type { TokenStore, Tokens } from "./session.ts";

let session: Tokens | null = null;

export const secureTokenStore: TokenStore = {
  async read(): Promise<Tokens | null> {
    return session && { ...session };
  },
  async write(tokens: Tokens): Promise<void> {
    session = { ...tokens };
  },
  async clear(): Promise<void> {
    session = null;
  },
};

export function getInstallId(): Promise<string> {
  return Promise.resolve("");
}
