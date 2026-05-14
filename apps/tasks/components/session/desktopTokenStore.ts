import { secureTokenStore } from "@fm/auth";
import { invoke, isTauri } from "@tauri-apps/api/core";

import { createKeyringTokenStore } from "./keyringStore.ts";

export const desktopTokenStore = isTauri() ? createKeyringTokenStore(invoke) : secureTokenStore;
