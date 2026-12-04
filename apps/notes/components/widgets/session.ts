import { decodeAccessClaims, secureTokenStore } from "@fm/auth";

import { ownerOf } from "./owned.ts";

export async function currentOwner(): Promise<string> {
  try {
    const tokens = await secureTokenStore.read();
    return tokens ? ownerOf(decodeAccessClaims(tokens.accessToken)) : "";
  } catch {
    return "";
  }
}
