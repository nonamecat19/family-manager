# Family Tasks on the desktop

A [Tauri v2](https://tauri.app) window around the Expo web export of `apps/tasks`, built the
same way as the notes shell in `apps/notes/desktop` ([ADR 0009](../../../docs/adr/0009-tauri-desktop.md)).
There is no second codebase: `src-tauri/` puts the same web bundle in a real window with an
icon and one keyboard shortcut a browser tab cannot have. The app's own behaviour, including
the side-by-side layout and the in-window keys, is in [the app README](../README.md).

## The shortcut

**Ctrl+Alt+Space**, registered with the OS, shows, unminimises and focuses the window and opens
a new task. Notes uses Ctrl+Shift+Space, so both shells can run at once.

The handler in `src-tauri/src/lib.rs` evaluates one line in the page: a `keydown` of `n` on
`window`, which is the app's own "new task" key (`apps/tasks/components/task/shortcutKeys.ts`).
The app then opens `/tasks/new` with client-side navigation, so nothing reloads. The shortcut
needs no permission. `components/task/desktopShortcut.test.ts` pins the key on both sides.

When nobody is signed in, or a dialog is open, the key does nothing and the shortcut only
brings the window forward. Already on a new task, it does the same.

## Session

The window stays signed in across launches (E66, ADR 0009 amendment of 2026-12-11). The refresh
token, and only that, lives in the system keyring under service `dev.familymanager.tasks`,
account `session`: Secret Service on Linux (GNOME Keyring, KeePassXC), Keychain on macOS,
Credential Manager on Windows. The access token stays in memory and is refreshed on the first
request after a launch. Signing out, or a refresh the auth service rejects, deletes the entry.

The page reaches the keyring through three commands, `session_get`, `session_set` and
`session_clear` (`src-tauri/src/lib.rs`, `src-tauri/src/session.rs`), and the capability in
`src-tauri/capabilities/default.json` grants the main window those three and nothing else.
`withGlobalTauri` stays false; the page calls them with `invoke` from `@tauri-apps/api/core`,
loaded only in a desktop export (`EXPO_PUBLIC_DESKTOP_SHELL=tauri`, set by `just desktop-build`
and the PKGBUILD). A browser export carries none of it and keeps the session in memory.

With no Secret Service running, or a locked keyring, the commands fail and the window falls back
to a memory-only session, as before. To forget the session by hand:
`secret-tool clear service dev.familymanager.tasks username session` on Linux.

## Prerequisites, running, building

The same as notes; see [apps/notes/desktop/README.md](../../notes/desktop/README.md).

```sh
EXPO_PUBLIC_DESKTOP_SHELL=tauri pnpm --filter @fm/app-tasks dev    # terminal 1: Metro on :8081
just desktop-dev tasks             # terminal 2: the window, pointed at Metro
just desktop-build tasks           # expo export into apps/tasks/dist, then tauri build
cd apps/tasks/desktop/packaging && makepkg -si
```

After the first install, check with `xprop WM_CLASS` that the window's class matches
`StartupWMClass` in `packaging/family-tasks.desktop`.

## What is deliberately not here

- **No webview capability.** `src-tauri/capabilities/default.json` grants nothing, and
  `app.withGlobalTauri` is false: the page cannot invoke a command, listen for or emit an
  event, or reach a plugin.
- **A CSP narrower than notes'.** `connect-src` lists only the services the tasks app calls
  (auth, family, notifications, tasks) and has no `ipc:`, since the page uses no IPC.
- **No auto-updater, tray icon, notifications, deep links, or macOS and Windows bundles.**
