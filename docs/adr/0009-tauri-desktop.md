# ADR 0009 — Tauri v2 wrapping the Expo web export for the notes desktop app

- Status: accepted
- Date: 2026-09-01

## Context

Commonplace is the first app in this repo that is used at a desk more than on a phone. A
commonplace book earns its keep by making capture cheap, and capture is only cheap if the app
is one keystroke away from whatever you were doing. A browser tab cannot be summoned from
inside another window — you have to find it first, and by then you are managing windows
instead of writing down the thought.

The user asked for a real application on Arch Linux: an entry in the launcher, an icon in the
dock, a global shortcut. `apps/notes` already builds to web (`expo export --platform web`,
`output: "static"`), so the question is what to put around that export, not whether to write
the screens a second time.

## Decision

Tauri v2, in `apps/notes/desktop/`, wrapping `apps/notes/dist`.

`frontendDist` points at the Expo web export; `devUrl` points at Metro on `:8081` so
`tauri dev` is a window onto the normal dev server with fast refresh intact. The Rust side is
one file: it registers **Ctrl+Shift+Space** with the OS via `tauri-plugin-global-shortcut`,
and on press shows, unminimises and focuses the window, then navigates it to the capture
route. That shortcut is the only behaviour in the shell that the web export cannot provide
for itself, and it is the only reason the shell exists.

The webview is granted no capabilities. The bundle imports no `@tauri-apps/api` and calls no
command, so the shortcut is driven entirely from Rust and the shell navigates rather than
emitting an event the web side would have to listen for.

## Alternatives

- **Installable PWA** — zero new toolchain, and Chromium on Arch will give it a launcher entry
  and its own window. It cannot register an OS-level shortcut, which is the one thing being
  asked for. It also makes the browser a runtime dependency of a family application.
- **Electron** — the best-understood option and the one with the fewest surprises, but it ships
  a Chromium per app (~150 MB against Tauri's single-digit MB against the system webview) and
  brings a second Node runtime into a repo that already pins one for Metro. Nothing in this app
  needs a browser engine we control the version of.
- **React Native for Windows/macOS, or Expo on desktop** — no Linux target, which is the only
  target that matters here.
- **No desktop app; keep the browser tab** — the status quo, and the honest baseline. Rejected
  only because of the shortcut.

## Consequences

- **This adds a Rust toolchain to the stack table, which is a human-gated change.** `rustc`,
  `cargo` and `webkit2gtk-4.1` become build prerequisites for one directory. Nothing else in
  the repo compiles Rust, `just verify` does not build it, and CI does not either — the desktop
  bundle is built by hand on the machine that installs it (`apps/notes/desktop/packaging/PKGBUILD`).
  A contributor who never touches `apps/notes/desktop/` never installs any of it.
- **The shell is gated by `just check-desktop`, not by `just verify`.** That target runs
  `cargo fmt --check` and `cargo clippy -D warnings` over `src-tauri`, and it *skips* — exit 0
  with a message — when `cargo` is absent, so a Rust-less checkout is not punished for code it
  cannot compile. Under `CI=true` a missing toolchain is a failure instead, and the `desktop`
  job in `.github/workflows/verify.yml` installs the toolchain and webkit2gtk-4.1 and runs it.
  So the Rust side does have a gate that turns red, and it stays out of the repo-wide one for
  the same reason `lint-go` and `vuln` do: a check that passes because its tool is missing is
  worse than no check. The gate gets no further than `cargo check`/`clippy` — it does not
  bundle, so it needs neither `apps/notes/dist` nor a pnpm install.
- **The escape hatch is that the web export still runs standalone.** `apps/notes/dist` is a
  plain static bundle; serving it from any web server gives the whole app minus the global
  shortcut. If Tauri becomes a burden, deleting `apps/notes/desktop/` costs nothing that is
  not recoverable by opening a browser.
- Keeping that escape hatch open is a rule, not an aspiration: the moment the app imports
  `@tauri-apps/api`, the web build stops being a complete product. Any future native surface —
  tray, notifications, file drops — has to be weighed against that, which is why the capability
  file grants nothing today.
- One more artifact to build and release by hand, on a repo whose other clients ship as an APK
  built by hand as well. Consistent with `just build-apk`, not worse than it.
- **v1 ships no image blocks, on the desktop shell as much as on the phone**, so the desktop
  app needs no file-drop or clipboard-image surface — which is convenient, because either
  would be the first native capability granted to the webview and would cost the escape hatch
  above. The reason images are out is not a desktop one: `libs/go/storage` sets an
  anonymous-read policy on every bucket it creates, so a photo in a never-shared note would be
  fetchable by anyone holding the URL and unsharing would not revoke it. See
  docs/architecture.md and the `UploadNoteImage` comment in `libs/proto/notes/v1/notes.proto`.
- The design canvas is 1240×790 and the window opens at exactly that. The minimum is
  **1024×600**, and the width is not a taste judgement: `DESKTOP_MIN_WIDTH` in
  `apps/notes/app/(app)/_layout.tsx` is 1024, and below it the shell drops to the phone
  tab-bar layout. A 900px minimum let a user drag the window into a 900–1023px band where a
  decorated desktop window rendered the mobile navigation — so the window's floor is the
  layout's breakpoint, and the two are one number by construction rather than by coincidence.
  Changing `DESKTOP_MIN_WIDTH` means changing this too.

## Amendment, 2026-12-10: the shortcut emits an event

Navigating the window to `/capture.html` was a full page load. Web sessions are held in memory
only (E39), so every Ctrl+Shift+Space signed the user out and left them on the sign-in screen.

The shortcut now emits a `quick-capture` event to the `main` window and the web app opens
`/capture` with client-side navigation, so nothing reloads. To receive it the shell sets
`app.withGlobalTauri` and the capability grants exactly `core:event:allow-listen` and
`core:event:allow-unlisten`: no emit, no command, no plugin. The CSP is unchanged, since
`ipc:` and `http://ipc.localhost` were already in `connect-src`.

The escape hatch holds. The app still imports no `@tauri-apps/api`; it reads `window.__TAURI__`
when present (`apps/notes/components/shell/captureShortcut.ts`), and in a plain browser that
global is absent and nothing listens. `captureShortcut.test.ts` pins the event name on both
sides, the absence of `navigate`, the global and the two permissions.

## Amendment, 2026-12-11: a second shell, for tasks

`apps/tasks/desktop/` wraps the tasks web export the same way (0014/k18): same Tauri crates and
lockfile, same window floor of 1024×600, which is `tasksSideBySide`'s breakpoint, same PKGBUILD
shape. Its shortcut is **Ctrl+Alt+Space** so it does not clash with notes' Ctrl+Shift+Space.

It goes back to this ADR's original rule rather than the notes amendment: the webview gets no
capability and `app.withGlobalTauri` stays false. The app already opens a new task on the `n`
key, so the Rust handler evaluates a synthetic `keydown` of `n` in the page instead of emitting
an event. The page cannot reach IPC at all, its `connect-src` drops `ipc:` and lists only the
services tasks calls, and the web bundle carries no shell-specific code.
`apps/tasks/components/task/desktopShortcut.test.ts` pins the key on both sides, the empty
capability and the false global.

Sessions are unchanged: memory only, as on the web and in the notes shell. Keeping the desktop
session in the system keyring is the owner's open question (0014/k16).

## Amendment, 2026-12-11: the tasks shell keeps its session in the system keyring

The owner chose the system keyring for the tasks desktop app (E66, 0014/k16). Signing in on
every launch was the price of the memory-only rule, and a desk app that is opened many times a day
paid it most. This is the first capability granted to a webview in this repo that reaches beyond
the page, so its bounds are written down here.

**What the page can do.** `apps/tasks/desktop/src-tauri/capabilities/default.json` grants the
`main` window exactly `allow-session-get`, `allow-session-set` and `allow-session-clear`. These
are the app's own commands, made permission-gated by `AppManifest::commands` in `build.rs`, so a
window or a remote origin without the capability cannot call them. The capability has no `remote`
entry and so applies to the bundled page only. There is no `core:` permission, no event, window,
filesystem, shell, HTTP or plugin permission, and no new plugin. `app.withGlobalTauri` stays
false.

**What the commands do.** All three work on one fixed entry, service `dev.familymanager.tasks`,
account `session`, through the `keyring` crate: Secret Service over D-Bus on Linux (libsecret,
GNOME Keyring or KeePassXC), Keychain on macOS, Credential Manager on Windows. The page chooses
neither the service nor the account. `session_set` takes only a refresh token: it accepts 1 to
512 bytes of base64url and refuses anything else, so the entry cannot be used to store arbitrary
data. `session_get` returns the token or nothing, and drops a stored value that is not a token.
`session_clear` deletes the entry and succeeds when there is none. Errors are two fixed strings
("session token rejected", "system keyring unavailable"); no error and no log line carries the
token. Each call runs on a blocking thread, not the main one.

**Only the refresh token is kept.** The access token stays in memory. On launch the page gets a
session with an empty, already expired access token, and the first request refreshes it as usual,
which also rotates the stored token. Sign-out clears the entry, and so does a refresh the auth
service rejects (`SessionManager.clear`). If the keyring is missing or locked, every command
fails, the page keeps the session in memory as before and the member signs in at the next launch;
a failed write also clears the entry so an older token is not left behind.

**The CSP.** `connect-src` gains `ipc:` and `http://ipc.localhost`, the two IPC transports Tauri
uses. Nothing else in the CSP changes; there is still no `unsafe-eval` and no wildcard.

**The web bundle.** The page imports `@tauri-apps/api/core` (`invoke`, `isTauri`) in one module,
`apps/tasks/components/session/desktopTokenStore.ts`, and reaches it only through a dynamic import
behind `process.env.EXPO_PUBLIC_DESKTOP_SHELL === "tauri"`. `just desktop-build` and the PKGBUILD
set that variable; a plain web export does not, so the branch folds away and the browser bundle
carries no Tauri code and stays memory-only (+237 bytes of JS for the switch, measured with
`just perf-check app-tasks`). Native builds resolve `tokenStore.ts`, which is `@fm/auth`'s secure
store. Inside a desktop export the store still checks `isTauri()`, so the same files served in a
browser fall back to memory. This narrows the escape hatch above: the desktop export is no longer
byte-for-byte the browser one, but the browser one still is a complete product.

**What it costs.** ADR 0005 kept tokens out of browser storage because an injected script could
read a stored refresh token and keep using it. In this window an injected script could call
`session_get` and read it, though it could already read the token from memory while the page is
open. The difference is time: the token now outlives the window, for up to its 30-day lifetime or
until it is rotated or rejected. On Linux any process of the same user can read an unlocked
Secret Service collection, and on Windows the same holds for Credential Manager; on macOS the
item's access list names the shell, so another app normally has to ask. The defences are the ones that already guard the
page: only bundled files load (`default-src 'self'`, no remote capability), and the
`connect-src` list names only the family's services.

The notes shell is unchanged and still keeps its session in memory. Tests pin the bounds: the
Rust unit tests in `src/session.rs` (keyring mock), `components/task/desktopShortcut.test.ts`
(capability, command list, CSP, global) and `components/session/keyringStore.test.ts` (adapter,
sign-out and rejected refresh clear the entry, the bundle split).
