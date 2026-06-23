import { decodeAccessClaims, secureTokenStore } from "@fm/auth";

import { closedOwner } from "./closed.ts";
import { ownerOf, unlessClosed } from "./owned.ts";

export async function currentOwner(): Promise<string> {
  try {
    const tokens = await secureTokenStore.read();
    return tokens ? unlessClosed(ownerOf(decodeAccessClaims(tokens.accessToken)), closedOwner()) : "";
  } catch {
    return "";
  }
}
