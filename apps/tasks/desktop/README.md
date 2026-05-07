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
The app then opens `/tasks/new` with client-side navigation, so nothing reloads and the
in-memory session survives. Nothing on the web side knows about the shell, so the web bundle
is byte-for-byte the one a browser gets. `components/task/desktopShortcut.test.ts` pins the
key on both sides.

When nobody is signed in, or a dialog is open, the key does nothing and the shortcut only
brings the window forward. Already on a new task, it does the same.

## Session

Exactly as the notes shell and the browser: the session is held in memory only (ADR 0005,
E39), so closing the window signs the member out. Whether the desktop app should keep its
session in the system keyring is the owner's open decision (0014/k16); this shell changes
nothing about auth.

## Prerequisites, running, building

The same as notes; see [apps/notes/desktop/README.md](../../notes/desktop/README.md).

```sh
pnpm --filter @fm/app-tasks dev    # terminal 1: Metro on :8081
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
