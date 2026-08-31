import { getRandomBytes } from "expo-crypto";
import { requireOptionalNativeModule } from "expo-modules-core";
import * as SecureStore from "expo-secure-store";

import { readOrCreateInstallId } from "./installId.ts";
import { createTokenStore } from "./sharedAccess.ts";
import type { TokenStore, Tokens } from "./session.ts";

const KEY = "fm.session";

interface SharedKeychainModule {
  keychainAccessGroup?: () => string | null | undefined;
  legacyKeychainGroup?: () => string | null | undefined;
}

function currentStore(): TokenStore {
  const native = requireOptionalNativeModule<SharedKeychainModule>("FmWidgetStore");
  return createTokenStore(
    SecureStore,
    KEY,
    native?.keychainAccessGroup?.() || null,
    native?.legacyKeychainGroup?.() || null,
  );
}

export const secureTokenStore: TokenStore = {
  read: () => currentStore().read(),
  write: (tokens: Tokens) => currentStore().write(tokens),
  clear: () => currentStore().clear(),
};

let installId: Promise<string> | null = null;

export function getInstallId(): Promise<string> {
  installId ??= readOrCreateInstallId(SecureStore, getRandomBytes).catch((error: unknown) => {
    installId = null;
    throw error;
  });
  return installId;
}
