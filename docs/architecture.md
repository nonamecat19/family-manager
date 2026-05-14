# Architecture & migration state

## Target layout

```
apps/                Expo apps — screens + navigation only
  family-manager/
  shopping/
  recipes/
  finance/
  notes/             Commonplace — Expo app + a Tauri desktop shell in desktop/
  tasks/             Family tasks — Expo app + a Tauri desktop shell in desktop/
packages/            shared TS, consumed via workspace:*
  ui/                design-system components
  auth/              session/token handling, hooks
  api/               typed wrappers over sdk/typescript, query keys, caching
  theme/             tokens, dark/light
  config/            eslint/tsconfig/babel/metro presets — single source of truth
services/            Go microservices, one module each
  auth/ family/ notes/ notifications/ shopping/
libs/go/             shared Go modules, one module each
  auth/ logger/ database/ events/ rpc/ storage/ service/ seal/
libs/proto/          .proto contracts, versioned: <domain>/v1/*.proto
sdk/
  typescript/        generated TS client (buf) — never hand-edited
  go/                generated Go stubs — never hand-edited
infra/               compose overrides, deploy manifests
tools/repo-graph/    knowledge-graph extractor
```

Boundaries, in one line each:

- An app imports packages and `sdk/typescript`. Never another app.
- A package imports other packages and the SDK. Never an app.
- A service imports `libs/go/*` and `sdk/go`. **Never another service's Go package** — cross
  service means a contract in `libs/proto` or an event in `libs/go/events`.
- Generated code (`sdk/*`, `services/*/db/`, `*.pb.go`) is never edited by hand.

## Current state (migration in progress)

## Naming

| thing | scheme | example |
|---|---|---|
| Go module | `github.com/nnc/family-manager/<path>` | `.../services/auth`, `.../libs/go/logger`, `.../sdk/go` |
| TS package | `@fm/<name>` | `@fm/ui`, `@fm/api` |
| proto package | `<domain>.v1` in `libs/proto/<domain>/v1/` | `auth.v1` |
| event subject | `<domain>.<entity>.<verb>` | `family.member.invited` |
| service dir | bare domain, no `-service` suffix | `services/notifications` |

One module prefix, matching the directory tree. `go_package` is never written by hand — buf
managed mode derives it (`libs/proto/buf.gen.yaml`).

## Current state (migration in progress)

| exists today | target | status |
|---|---|---|
| `services/auth/` | — | **done** — moved, module renamed to `github.com/nnc/family-manager/services/auth`, contract moved to `libs/proto/auth/v1` |
| `postgres/init/` | `infra/postgres/init/` | **done** — compose mounts `./infra/postgres/init` |
| `docker-compose.yml` (infra) + `docker-compose.services.yml` (services) | root, plus `infra/` overrides | keep both at root |
| `notes-android/` | `apps/notes/` + `services/notes/` | **done** — Commonplace on `notes.v1`; the Flutter dir is deleted. `services/notes` is a Go service serving the whole `notes.v1` contract over Connect ([ADR 0026](adr/0026-notes-in-go.md)); the Spring tree stays beside it until 0015/g48 deletes it |
| `notifications-android/` | `services/notifications/` + push registration in `apps/*` | **done** — Expo push tokens per device; domain events from JetStream fan out as push notifications |

Nothing in the table is moved automatically. Each move is its own change, and it must end with
`just graph` showing the same edges under the new paths — the graph is how you prove a move did
not silently drop a dependency.

### The move procedure (used for `auth-service`, reuse for the rest)

```sh
just graph && jq -S '[.edges[]|{from,rel,to}]' docs/graph/graph.json > /tmp/before.json
git mv <old> <new>
sed -i 's|<old module path>|<new module path>|g' <new>/go.mod $(grep -rl '<old module path>' <new>)
# go.work: update the `use` line
just graph && jq -S '[.edges[]|{from,rel,to}]' docs/graph/graph.json > /tmp/after.json
diff /tmp/before.json /tmp/after.json   # ONLY path-derived ids may differ; edge count must match
just check-go
```

The diff is the proof. Same edges under new ids = the move dropped nothing. A missing edge means
a dependency was silently severed — fix before committing.

## Notes photos and files live in a private bucket

`libs/go/storage`'s `EnsureBucket` creates a bucket **with an anonymous-read policy** (ADR 0007).
That suits recipe photos, which illustrate a shared recipe. It does not suit notes, where a note
is private until its owner shares it. Notes therefore uses a second, private bucket
(`NOTES_ATTACHMENTS_BUCKET`, backlog 0013/n13), created without that policy:

- **Upload:** `CreateAttachmentUpload` checks that the caller may edit the note, then returns a
  presigned PUT valid for 10 minutes, with the declared size signed into it (E47 S11). Retries reuse
  one row through `client_upload_id` (E51). `ConfirmAttachmentUpload` checks the object, and an
  image block points at it as `attachment:<id>`.
- **Download:** `GetAttachmentUrl` checks access on every call and returns a presigned GET valid for
  five minutes. Losing access to a note (unsharing, a removed member, trash) stops new links at
  once, and a link already handed out stops working when it expires, within five minutes.
- **Clean-up:** unconfirmed uploads are removed after 24 hours. A purged note takes its
  attachments with it.

The clients strip JPEG and PNG metadata before upload and cap files at 10 MB; the server caps
presigned uploads at 25 MB. `UploadNoteImage`, which the Telegram bot uses, sends an image through
the server into the same bucket. It is capped at 8 MB, and its metadata is not stripped.

The production bucket (R2) and its credentials are the owner's (0013/n14). Until it exists,
uploads wait on the device as queued or refused.

## Notes sync, offline work and retention

Notes merges edits block by block ([ADR 0023](adr/0023-notes-sync.md)):

- **Writes are operations.** `ApplyNoteOps` takes a batch: set title, insert, update, check, move
  or delete a block. Each operation has a client id, so a replayed batch changes nothing. Ticks and
  moves are last write wins. Two edits of one block keep both: the later one becomes a conflict
  copy right after the stored block, naming its author. An edit beats a delete.
- **Live view.** An open note polls every two seconds with the version it holds, which meets the
  brief's "a tick shows within about three seconds". There is no server streaming and no shared
  cursor.
- **Offline.** Each client keeps a local copy behind `NoteStore` (expo-sqlite on Android, IndexedDB
  on web and in the Tauri shell; E36) and an outbox of unsent operations, captures and uploads. It
  catches up through the `ListNoteChanges` cursor. A cursor older than the removal records is
  refused, and the client then syncs from the start. The local copy is erased when the session
  ends, when the user or family changes, and when the family service says the person is no longer
  a member. Losing access to one note erases its copy and keeps its unsent edits as refused. A
  confirmed sign-out deletes unsent edits. After a forced sign-out or a family change, typed text
  is held until its owner discards it.
- **Retention.**
  - Deleted notes stay in the owner's trash for 30 days.
  - Versions are kept for 90 days, and the newest 20 of a note are kept whatever their age.
  - Removal records for the change feed are kept for 90 days.
  - Unconfirmed uploads are removed after 24 hours.
- **History.** Only the owner and members with edit permission can read versions.

### Release order: server first, then the apps

Every `notes.v1` change in brief 0013 is additive, so old clients keep working against a new
server: `UpdateNote` still replaces a note, `DeleteNote` moves it to the trash, and conflict copies
are ordinary blocks to them. The reverse does not hold. A new app calls procedures and fields an
old server does not know, such as `ApplyNoteOps`, `ListNoteChanges`, trash, versions and
attachments. Release in this order:

1. Production's notes database must be at Flyway V17 first. The brief's schema changes exist only
   as the Java migrations V6 to V17. If production is lower, deploy the last Java-only commit
   `3c7951b1` so Flyway applies them, then smoke test.
2. Cut over to the Go image by following `docs/runbooks/notes-go-cutover.md`. Its baseline checks
   for a clean V17 and creates nothing; any other version stops the service (ADR 0026).
3. Check that `ApplyNoteOps` and `ListNoteChanges` answer on production.
4. Then publish the web export and the desktop shell, and only then the Android build. An
   installed app cannot be recalled, so it ships last.

Roll the server back only to an image that serves the 0013 procedures: the Java image at
`3c7951b1` or later. Rolling back further breaks sync for apps already installed, and an Android
build cannot be recalled, so fix forward instead.

## Tasks on every client

Brief [0014](briefs/0014-tasks-everywhere.md) puts tasks on Android, in a browser and in a
desktop window, from one Expo app. What each layer holds, in dependency order
(behaviour for members: [apps/tasks/README.md](../apps/tasks/README.md)):

- **Contract and service.** `tasks.v1` has a `Difficulty` enum (unspecified, easy, medium, hard)
  on `Task` and `CreateTaskRequest`, optional on `UpdateTaskRequest`, where present but unspecified
  clears it. Migration `000007_task_difficulty` adds a nullable, checked `tasks.difficulty` with no
  backfill. Difficulty changes neither the sort order nor reminders, and Telegram, Google Calendar
  and `fm` do not carry it. Criticality is the existing priority field.
- **`@fm/api`.** Create and update take an optional difficulty, and update, complete, reopen and
  delete patch the cached lists and detail before the call returns (`taskOptimistic.ts`).
  `tasksListWidgetSnapshot` pages through every open family task for the `TasksList` widget and
  keeps only the counts and at most twelve rows of what the widget draws.
- **`@fm/ui`.** `DifficultyPicker`, `DifficultyBadge` and `PriorityBadge` (never colour alone);
  `TasksWorkspace` and `tasksSideBySide` for the list and the open task side by side whenever
  both fit, always at 1024 px and wider; the date and time fields in `@fm/ui/pickers`, native on
  Android and our own keyboard calendar and time spinner on the web (0011/d16 under E58, covering
  0014/k11).
- **`@fm/widgets`.** Adaptive tiles that choose count, compact, single-row, list or grouped
  layouts from the widget's real size, up to 4x4. Widgets that do not opt in are unchanged.
- **`apps/tasks`.** Screens only: difficulty in the form, list and detail; the `TasksList`
  Android widget; the wide shell and the N, D, Ctrl/Cmd+Enter and Escape shortcuts on the web;
  Google sign-in kept off the web bundle, so web and desktop settings say to connect Google
  Calendar from the phone.
- **`apps/tasks/desktop`.** A second Tauri shell ([ADR 0009](adr/0009-tauri-desktop.md),
  amendment of 2026-12-11) with no webview capability. Its global Ctrl+Alt+Space sends the app's
  own N key; notes keeps Ctrl+Shift+Space. `just check-desktop` and the CI desktop job cover both
  shells.

Blast radius, from `just impact` at the close of 0014: `tasks.proto` and `service:tasks` 345 each
(every service and app shares the SDK; the change is additive and `just proto-check` holds),
`pkg:@fm/api` 6, `pkg:@fm/ui` 5, `pkg:@fm/widgets` 4, `app:tasks` 0. The other dependents of
`@fm/ui` (finance, home, notes and recipes) and of `@fm/widgets` (finance, notes and recipes)
are covered by their own checks in `just verify`.

What remains, and the brief's acceptance stays open until it is done:

- **k10, Android.** The Maestro difficulty steps and a `TasksList` flow (place, resize through
  every shape, mark done) are not written yet; an agent writes and runs them on an emulator in a
  separate session, in en and uk, light and dark (E62). Then the owner checks the widget by eye on
  a physical phone.
- **k16, desktop session.** Decided (E66): the tasks desktop shell keeps its refresh token in the
  system keyring through three narrow commands (ADR 0009 amendment); browsers stay memory-only.
- **k20, web hosting.** The address that serves the web client, its DNS and CORS origins. Nothing
  is hosted before the owner chooses and has reviewed E39.
- **k19, CI.** The desktop job's Rust cache and the Dependabot cargo entry for the tasks shell
  landed under E62. The owner reviews both hunks before any push.

## Codegen

- **buf** — `libs/proto` → `sdk/go` (protoc-gen-go + protoc-gen-connect-go) and
  `sdk/typescript/src` (protoc-gen-es v2), configured in `libs/proto/buf.yaml` and
  `buf.gen.yaml`. `just proto` generates, `just proto-check` lints and blocks breaking changes.
  Services predating the migration keep their local protoc Makefile until their contract moves
  into `libs/proto`.
- **sqlc** — per service: `internal/db/queries/*.sql` + `internal/db/migrations/*.sql` → `db/`
  (`just sqlc <service>`).
- **air** — per service hot reload via `.air.toml`.
