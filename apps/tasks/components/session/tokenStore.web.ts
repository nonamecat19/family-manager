import { secureTokenStore, type TokenStore, type Tokens } from "@fm/auth";

export const tasksTokenStore: TokenStore =
  process.env.EXPO_PUBLIC_DESKTOP_SHELL === "tauri"
    ? {
        read: async () => (await import("./desktopTokenStore.ts")).desktopTokenStore.read(),
        write: async (tokens: Tokens) => (await import("./desktopTokenStore.ts")).desktopTokenStore.write(tokens),
        clear: async () => (await import("./desktopTokenStore.ts")).desktopTokenStore.clear(),
      }
    : secureTokenStore;
