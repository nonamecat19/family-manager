# Escalations

Decisions an autonomous run could not make. Written by `/autopilot`, answered by a human,
applied by `/escalations`. Resolved entries stay — they are the record of what was authorized.

Answer inline under the entry, then run `/escalations` to apply and resume.

---

## E1 — Public RedeemLinkToken lets anyone squat a Telegram id (open, blocker, predates brief 0001)

`services/auth/cmd/server/main.go:174` serves `RedeemLinkToken` on the public listener and Caddy
proxies every path on `AUTH_HOST`; `external_id` comes from the caller (`link.go:96-103`). Anyone
can Register → Login → CreateLinkToken → RedeemLinkToken with a victim's Telegram id; the victim's
own link later fails `AlreadyExists` (`identity.go:31`) and they are shut out of linking, the bots
and Telegram login.

Proposed fix: serve `RedeemLinkToken` only on an internal listener Caddy does not proxy (the
`family:9090` pattern) and have `services/telegram` call it there.

Decision (2026-10-04): ship brief 0001 now, fix in a follow-up.

## E2 — Device-login limiter memory and shared-network budget (open, risk, from brief 0001)

- `services/auth/internal/handler/devicelogin.go:58-61` — the per-client entry is created before
  the network limit refuses, and old entries are swept once per window: ~1M distinct /64s across
  a few /48s cost ~107 MiB against a 140 MiB GOMEMLIMIT. Check the network window first and
  hard-cap entries per map.
- `devicelogin.go:60` — the /24 network budget applies always, so one caller on a CGNAT or cloud
  /24 can deny device and Telegram login to that whole /24. Apply it only under pressure.
- `devicelogin.go:379` — the network window count is a loose proxy for pending grants; pin the
  window to the grant TTL or count pending grants per network in SQL.
- `login_grants.sql:53` — drop the unreachable `approver_chain_id IS NULL` consume branch.

Decision (2026-10-04): ship brief 0001 now, fix in a follow-up.

## E3 — 0003/p1: scaffold apps/tasks (resolved)

Unit p1 creates `apps/tasks` and adds its native dependencies
(`@react-native-community/datetimepicker`, `expo-auth-session`, `expo-web-browser`, `expo-crypto`,
`expo-notifications`) in one change to `pnpm-lock.yaml`, which gate-check treats as a
workspace-wide dependency change (STOP). Every app unit (p2-p9) depends on it.

To unblock: approve here ("p1: approved") and run `/escalations`; the run then scaffolds the app
from `apps/finance` as described in the unit notes. Or scaffold it yourself and mark p1 done.

RESOLVED: 2026-10-06 — approved by the human ("use recommended options"). p1 unblocked with gate auto. The STOP on `pnpm-lock.yaml` is authorized for p1 only. It also adds `@react-native-google-signin/google-signin` (E4).

## E4 — 0003/h1: Google OAuth client for the tasks service (decided; credential still open)

Create an OAuth client in Google Cloud (type: Web application; redirect URI: the tasks app's
custom scheme `fmtasks:/oauthredirect` and, for production, `https://tasks.<domain>/oauth/google`),
enable the Google Calendar API, then put the values in the repo-root `.env` (never committed):

    TASKS_GOOGLE_CLIENT_ID=...
    TASKS_GOOGLE_CLIENT_SECRET=...

Nothing depends on this unit: every test uses a fake Google API. Without it the service starts
and "Connect Google Calendar" answers FailedPrecondition.

**Decision needed — OAuth client type.** A Google "Web application" client rejects custom-scheme
redirect URIs (`fmtasks:/oauthredirect`), and new Android clients have custom schemes disabled, so
the brief's default will fail at Google's authorize step. Options:
1. Android client for the app + Web client for the server: the app signs in with Google
   (`serverAuthCode`) and the service exchanges that code with the Web client id/secret
   (redirect URI empty). Needs the app's SHA-1 signing fingerprint in Google Cloud.
2. Web client with an HTTPS redirect on the tasks host (`https://tasks.<domain>/oauth/google`)
   that hands the code back to the app via a deep link. Needs the public host (unit h3).
The service supports both (it sends `client_secret` only when configured, and checks that the
calendar and email scopes were actually granted). The app must request
`access_type=offline&prompt=consent` with scopes `openid email https://www.googleapis.com/auth/calendar`.

DECIDED: 2026-10-06 — option 1, Android client for the app plus a Web client for the server. No option was marked recommended; the run chose 1 because it needs no public host and Android is the verified target. Recorded in the notes of u20, p7 and h1. Still open: the human creates both clients and fills `.env` (h1).

## E5 — 0003/h2: BotFather token for the tasks bot (open, credential)

Create the bot with @BotFather and add `TELEGRAM_TASKS_TOKEN=<id>:<secret>` to the repo-root
`.env` (never committed). Nothing depends on it: the e2e suite uses the tgemu fake token.

## E6 — 0003/u25: register services/tasks in go.work (resolved)

`services/tasks` builds and tests with `GOWORK=off` (its go.mod carries the same replace block as
finance). Adding `use ./services/tasks` to `go.work` makes `just check-go`, `just lint-go` and the
knowledge graph pick it up; gate-check treats any go.work edit as a workspace-wide change.

To unblock: approve here ("u25: approved") and run `/escalations`, or add the line yourself and
run `go work sync`. Units u06 (Dockerfile) and the final g1 verify depend on it.

RESOLVED: 2026-10-06 — approved by the human ("use recommended options"). u25 unblocked with gate auto. The STOP on `go.work` / `go.work.sum` is authorized for u25 only.

## E7 — 0003/u07: tasks schema ships without a down migration (resolved)

gate-check stops any `DROP`, including a `.down.sql` that only drops the tables the same unit
creates. The migration runner never executes down files (`libs/go/database/migrate.go`
`LoadMigrations` skips them), so u07 ships `000001_init.up.sql` alone; rolling back a fresh
`tasks` database is `DROP DATABASE tasks`. If you want down files kept for parity with finance,
answer "u07: add down" and the drop list will be added as a human-approved commit.

RESOLVED: 2026-10-06 — no answer requested a down file, so u07 stays as shipped (`000001_init.up.sql` only).

## E8 — 0003/u12, u13: `master` does not build, and handler acceptance commands cannot pass (resolved)

**What is broken.** Commit `344d108` (u12, recorded in the backlog as commit `HEAD`) adds
`services/tasks/internal/handler/birthdays.go`, which is in u13's file list, and that file does not
compile (`birthdays.go:111:63: undefined: loc` plus unused imports). So
`cd services/tasks && GOWORK=off go test ./internal/handler/...` fails on `master`. u12 was marked
done while its acceptance command failed.

**Why the acceptance commands cannot pass.** u12, u13, u14 and u17 all use
`go test -race ./internal/handler/... ./internal/grpc/...`. `services/tasks/internal/grpc` does not
exist, so the command always ends `FAIL ./internal/grpc/... [setup failed]`. AGENTS.md lists an
`internal/grpc` layer, but no service in the repo has one: finance, recipes and family register
their `internal/handler` types directly with `New<X>ServiceHandler`, and tasks does the same
(`cmd/server/main.go`).

**u13 is done, but not committed.** The rewritten `birthdays.go` and a new `birthdays_test.go`
(scoping, validation, 29 February, timezone, reminder fan-out, known-members refresh) pass
`GOWORK=off go test -race ./internal/handler/...`. They are saved in
`git stash` as "autopilot 0003/u13: birthday handlers". Fixes in that work:
- `ListMembers` got the caller's user id as the bearer token. It now gets the request's token.
- The early and day-of birthday reminders shared one `occurrence`, so the UNIQUE key folded them
  into one row. Day-of is now `YYYY-MM-DD` and the early one `YYYY-MM-DD-<N>d`.
- Age comes from `Occurrence.HasAge`, and the next occurrence uses the family's timezone.

**u12 does not meet its own notes** (read in passing, not fixed because u12 is marked done):
`CreateTask` never sets `due_at`, so no task reminders are ever created; assignees are not checked
for membership; there is no `ListMembers` refresh; `tasks.task.assigned` is published inside the
transaction (that belongs to u15); and `touchKnownMember` overwrites `display_name` with the email.

**Decision needed:**
1. *(recommended)* Change the acceptance for u12, u13, u14 and u17 to `./internal/handler/...` only,
   which matches every existing service, and reopen u12 so it meets its notes. Then
   `git stash pop` and commit u13.
2. Keep `internal/grpc` as AGENTS.md describes: reopen u12 to add `internal/grpc/server.go` as a
   Connect adapter, and the later units add their own `grpc/*.go`.

Until this is answered, nothing under `services/tasks/internal/handler` can pass acceptance:
u13, u14, u15, u17, u20, u22 and u24 are stuck.

RESOLVED: 2026-10-06 — option 1 (recommended). `./internal/grpc/...` is removed from the acceptance of u12, u13, u14, u17 and u20, and `internal/grpc/*` from their file lists. u12's recorded commit is corrected to `344d108`. The u12 shortfalls go to a new unit, u12b (depends on u13), and u14, u15, u17, u20, u22 and u24 now depend on u12b. u13, u14, u15, u17 and u20 are unblocked. u13 starts from its stash.

## E9 — 0003/u21: calendar push failed verification twice (resolved)

The run stopped here because two verifiers each found a blocker in u21. The work is saved in
`git stash` as "autopilot 0003/u21: calsync push"
(`services/tasks/internal/calsync/{mapping,push,push_test}.go`, `go test -race` green).

**Review 1 blocker (fixed in the stash):** when a member switched calendars, the old event was
left live with no link, and on a shared calendar a second copy appeared. The stash also contains
fixes for review 1's other findings: an event is deleted when its link cannot be saved, pushes
for one item hold a per-item mutex, timezone errors are no longer hidden, and a lost scope asks
the user to reconnect.

**Review 2 blocker (open):** the fix deletes the old calendar's event before inserting into the
new calendar. If the old calendar has lost write access (`ErrForbidden`), that delete never
succeeds, so every item linked there stops syncing for good. Review 2's other open findings:
- The shared-calendar switch depends on member order (`ORDER BY user_id`) and can leave the shared
  calendar with no event.
- The per-item lock is taken after the item is read, so a stale push can re-create an event for a
  deleted task.
- The delete that undoes an insert reuses a possibly cancelled `ctx`.
- `SweepOrphans` runs without the item lock.

**This needs a design decision:**
1. **u20 and u21 contradict each other.** u20's notes say `SetGoogleCalendar` deletes the user's
   old `calendar_links`, which orphans the old events before calsync ever sees the switch. Pick one
   owner for the calendar switch. Recommended: u20 calls a calsync `SwitchCalendar` that deletes the
   old events, treating `ErrForbidden` and `ErrNotFound` as gone, then drops the links. The push path
   then never has to handle a link whose calendar differs from the connection's.
2. **Duplicate inserts after a timed-out insert.** A request that times out after Google created
   the event can only be made safe with event IDs we choose ourselves (a `gcal` change, u18) or a
   database-level guard such as a pg advisory lock, or an insert-only link that loses the race and
   deletes its own event. Also confirm the push runs in a single tasks replica.
3. **Retrying a delete after the deadline is removed.** If deleting the event fails after a deadline
   is removed, the event stays live. Only a sweep that also matches tasks with `due_on IS NULL`
   (a `google.sql` change) can clean it up.

Once you decide, `git stash pop` the u21 entry and run `/autopilot` again. u22 and u23 wait on
u21.

RESOLVED: 2026-10-06 — recommendations applied. (1) calsync owns the calendar switch through `Pusher.SwitchCalendar` (ErrForbidden and ErrNotFound count as gone), u20 calls it, and u20 now depends on u21. (2) Inserts use deterministic client-supplied event IDs from a new unit, u18b, which u21 depends on, and ErrConflict leads to an update. The item lock is taken before the item is read, and the sweep locks per link. A single tasks replica is recorded in u24. (3) `ListOrphanCalendarLinks` also matches tasks without a deadline (`google.sql` added to u21's files). u21 is unblocked with its attempts reset, and starts from its stash.


## E10 — 0004 (home-screen widgets): human gates (open)

The run continues with the units that are not gated (shared kit reads/writes, strings, justfile
recipes, ADR). These seven units wait for you:

- **u01: scaffold `packages/widgets` and add the native dependencies.** The packages are
  react-native-android-widget, @bacons/apple-targets, expo-background-task and expo-task-manager,
  for finance, notes and recipes. This is one `pnpm-lock.yaml` change (STOP). Answer "u01:
  approved". Everything in the widget kit (u02-u06) and every app's renderers wait on it.
- **u08: let the iOS widget extension read the session.** This moves the session in `@fm/auth`
  into an App Group keychain access group. It is security-sensitive, so it gets your review.
  Widgets never refresh tokens: after the 15-minute access token expires, iOS widget actions say
  "Open app to sign in". Answer "u08: approved" or name changes. f07, n07 and t09 (the iOS App
  Intents) wait on it.
- **r07: the recipes basket has no server state.** It lives in `useState` in
  `apps/recipes/components/basket.tsx`, and `recipes.v1` has no basket rpc. Pick one:
  - (a) *(recommended)* store the basket on the device (AsyncStorage plus the widget snapshot) and
    let the widget tick items on the device;
  - (b) a server-side basket, which needs a new brief;
  - (c) drop the basket widget and keep only "today's meal plan".
- **t00 and t01: tasks widgets.** They wait until brief 0003 has `apps/tasks` (p1-p3, a5).
  Mark t00 done afterwards. t01 is a second `pnpm-lock.yaml` change, unless the widget dependencies
  are folded into 0003/p1.
- **c01: a CI macOS job that compiles the Swift widget targets** (`.github/workflows/verify.yml`,
  STOP). Locally, `check-ios-widgets` only proves that prebuild works.
- **h01: Apple Developer team id and App Group ids.** These are credentials, needed only for
  signed iOS builds.

Not blocked, but assumed: neither platform lets a widget take typed input. So finance "quick add"
logs a template from the widget, and a custom amount opens the app's add screen.

R07 DECIDED: 2026-10-10 — use option (a): persist the recipes basket on the device and let the
Android widget tick items locally; iOS opens the app. This approves the design choice only.
Basket persistence and widget actions still need implementation and verification before r07 is
marked done.

## E11 — 0005 (bank notification capture): human gates (open)

- **gw: `go.work`.** Registers `services/capture` (STOP). Until then, every capture unit tests
  with `GOWORK=off`. Answer "gw: approved".
- **hk: `CAPTURE_SEAL_KEY`.** Add a base64 32-byte key to the repo-root `.env`, which is never
  committed: `openssl rand -base64 32`.
- **rt: local runtime wiring.** Compose service on host :8089, the capture DB in postgres init,
  and `.env.example` (STOP, deploy surface). Run it after 0003's u26, which edits the same files.
- **hr: review data at rest before the first deploy.** Read ADR 0018 (written by unit d1) and
  accept it: AES-GCM sealing of the raw text, owner-only visibility, raw text purged 90 days after
  a confirm or dismiss.
- **hp: prod deploy surface.** Caddy host `capture.<domain>` and the prod compose (`infra/**`).
- **hr2: real bank samples.** The parser fixtures are synthesised from known formats. Replace them
  with real notifications (redact the card digits) and confirm the package ids for PUMB, Sense,
  A-Bank and Raiffeisen.

GW RESOLVED: 2026-10-10 — `services/capture` was already registered in `go.work` by
`dcf833ef`, and the Go verification stage passed. The human authorized this workspace change;
unit gw is marked done. The other E11 gates remain open.

## E12 — `just lint-go` panics on go1.27 everywhere (open, informational, predates these runs)

golangci-lint 2.12.2 with staticcheck v0.7.0 panics on go1.27
(`fact_purity: package "poll" ... not *buildir.IR`, rc=3). It panics on a clean export of HEAD as
well, so no unit caused it. `just verify` does not run `lint-go`, so the runs are not blocked. With
`--disable staticcheck,unused`, every service lints clean except tasks: its findings are queued as
0003/u27 (gcal) and u12b (handler gofmt).

To fix: upgrade golangci-lint to a release built against go1.27, wherever CI and local installs
pin it. That is a toolchain change outside any unit.

## E13 — 0005/d1: ADR 0018 (capture data at rest) failed verification twice (decided, follow-up in progress)

The run stopped because two verifiers each found a blocker in d1. Units that were already
running finish their own verification; no new unit starts. The ADR draft is saved in `git stash`
as "autopilot 0005/d1: ADR 0018 attempt 2". After review 1, the plan gained the deletion
tombstone (s2, s3, h2, h4), a purge of unparsed notifications (s3, h5), a phone queue encrypted
with an Android Keystore key (n1), and a no-logging rule in the service (h2). Those notes are
committed.

**Decisions needed (recommendations first):**
1. **Members can't clear learned prefill rules.** `prefill_rules` keep merchant and counterparty
   names with no expiry, and no rpc removes them. *Recommended:* add an additive contract unit
   (`ListPrefillRules` / `DeletePrefillRule` / `ClearPrefillRules`), a handler unit and a section
   in the capture settings screen. Alternative: never learn from transfers (counterparty names)
   and disclose "kept until the member disables capture".
2. **No-logging rule on the device.** *Recommended:* add it to n1, n2, a4 and f2, plus a JS test
   for a4/f2 that no console output contains the fixture text. This is mechanical; say "ok".
3. **A member leaves or is removed from the family.** Their capture rows stay under the old
   family id, out of reach, with clear fields kept forever. *Recommended:* add a consumer of
   `family.member.removed` that deletes all of that member's capture rows. This is the same
   pattern 0003/u24 uses.
4. **The purge rules contradict each other.** h5 says pending suggestions are never purged; the
   ADR says pending text is purged after 365 days. *Recommended:* the ADR rule — 365 days for
   pending, and 90 days after receipt for unparsed — with tests for both.
5. **Backups.** The database dumps hold every clear field (merchant and counterparty names,
   balances, card hints) unencrypted. `CAPTURE_SEAL_KEY` will sit in both `.env` and
   `infra/secrets`, and both are archived next to the dumps. *Decide:* accept this and disclose
   it in the ADR, or encrypt backups / keep the key out of the archive (an infra change, a human
   gate).
6. **Minor (recommended yes):**
   - bind the row id and field name into the AES-GCM additional data (s4);
   - list `allowed_packages`, `parser_id` and the tombstone key as stored in clear and kept
     indefinitely;
   - prune tombstones after a year.

Answer each point (or "use recommended"), then `/escalations`. The d1 stash is reapplied and
the ADR rewritten against the updated plan.

DECIDED 2026-10-08: use the recommended changes in points 1–4 and 6. Encrypt backups and
store the seal key separately from the backup archive for point 5. Update the backlog and ADR
to reflect these decisions before resuming the stopped capture run. The infrastructure change
remains at its human gate before it is applied.

## E14 — 0003/n2: notifications tasks push-token constraint (resolved)

Unit n2 widens `push_tokens_app_check` to allow `tasks`. Its down migration refuses to restore
the old constraint while any tasks push token remains. Removing or migrating those tokens is
required before a rollback. No production migration was applied during this review.

RESOLVED: 2026-10-10 — the human authorized proceeding through the gates after independent
testing. Approval covers only the `000003_tasks_app` up and down migrations in
`services/notifications/internal/db/migrations/` for unit 0003/n2. The notifications handler
tests and Go verification passed, and an isolated PostgreSQL 18 test confirmed that the up
migration accepts a tasks token, the down migration refuses while that token exists, and the
down migration succeeds after it is removed. This approval does not cover deployment or
application to a non-local database. `gate-check` now reports STOP for the `DROP CONSTRAINT`
statements in both migration files; that STOP is authorized for unit 0003/n2 only.

## E15 — 0003/u26 and h3: tasks local runtime and production surface (open, human gate)

The tasks continuation has validated local runtime wiring and prepared a production deployment
surface. Review these concrete STOP-surface edits before either unit is marked done:

- u26: root `docker-compose.services.yml`, `.env.example`, `.dockerignore`, and the capture
  Dockerfile build-context fix. Local Tasks and auth health checks passed at `:8088/healthz`
  and `:8081/healthz`. The local compose stack remains running; no deploy or remote database
  action occurred.
- h3: `infra/docker-compose.prod.yml`, `infra/Caddyfile`, `infra/deploy.sh`,
  `.github/workflows/deploy.yml`, `infra/.env.example`, and `infra/README.md`. Validation passed
  with `docker compose --env-file infra/.env.example -f infra/docker-compose.prod.yml config -q`;
  independent review returned `VERDICT: pass`. No production deploy occurred.

Decision needed: approve these exact local and production configuration changes for the 0003
brief, or provide corrections. Approval does not authorize pushing, deployment, or applying
migrations to a non-local database. Units u26, t7, p9, and h3 are marked blocked pending this
review; t7's isolated E2E passed and its test commit is present, and p9's release APK plus all four
Maestro flows passed on a headless emulator.

E4 still needs Google OAuth client credentials in the untracked local `.env`; E5 still needs the
Tasks bot's BotFather token. Provide these directly in the local environment, never in this file
or a commit. These credentials are independent of the configuration review.

## E16 — backlog run gate-check range contains earlier STOP surfaces (open, review required)

`just gate-check-range ae5c7a24b17ef4b307fde9d1c1fe6a26752628b8..HEAD` returns exit 3 with
17 STOP findings across the larger pre-existing run range. This is wider than the new t7 commit.
Known approvals already documented include p1's lockfile change (E3), tasks module registration
(E6), capture module registration (E11), and the notifications n2 migration (E14). The check
also reports deploy/verify workflow edits, local compose topology, infra files, the capture backup
script, and destructive finance migration statements. E15 covers the new u26/h3 surface only.

The required full Telegram acceptance was rerun: `TestTasksBot` passes, but `TestBotsEndToEnd`
fails because `fm-e2e-finance-1` exits while applying
`services/finance/internal/db/migrations/000004_idempotency_keys.up.sql`:
PostgreSQL rejects `NOW()` in the partial-index predicate as non-immutable (SQLSTATE 42P17), so
`localhost:8083` refuses connections. Do not edit or apply this finance migration without a
separate scoped review; the task-only E2E remains green.

Review the range against its originating brief decisions and record any missing scoped approvals
before treating the autonomous run as complete. Do not apply migrations or deploy as part of this
review. The task-only Telegram commit itself contains no STOP surface.

## E17 — 0006/a12: Notes edit-version wire compatibility (resolved)

The human chose to preserve the implicit `int64 expected_version` scalar. Omission therefore remains version zero for old clients, while the service still requires equality with the current version; stale writes after version zero fail compare-and-set. The Notes editor supplies the current version, `@fm/api` now requires it, and Java success-path tests send the current value. The regression test confirms omission works at version zero and is rejected after the note advances.

RESOLVED: 2026-10-11 — `just proto` regenerated stubs without changing the wire descriptor, `just proto-check` passed, and the 303-node Notes proto impact was walked: Notes service validation/tests, API typing, and the Notes editor caller were updated; other downstream nodes had no direct caller edits required. The three legacy Connect tests now pass current versions after their REST update. The offline queue cold-start mutation now hydrates before enforcing ownership; all 18 Notes app tests and `just check-ts` passed. `cd services/notes && ./gradlew --no-daemon test` passed. No breaking contract change was made.

2026-10-11 continuation recheck: `node tools/autonomy/gate-check.mjs --range 73f3ce181b9ad9c48db061eaef75204b8c34a6b3..HEAD` returns the same 17 STOP surfaces recorded in E16. The newer 0007 range `7dca87d..HEAD` passes. No new approval is inferred from this check; E15 remains open and E14 remains limited to the notifications tasks-token migration. Capture e1/g1 remain blocked on rt and the full-range review.

## E18 — 0006/a05: Family event outbox migration approval (resolved, scoped human gate)

`just gate-check` stopped the Family outbox slice at `services/family/internal/db/migrations/000003_event_outbox.down.sql` because the down migration drops the outbox table. The unit is blocked pending review of the migration pair and approval for this scoped schema change. No migration was applied to any database. Family implementation is retained as an unstaged local change; it passed `just sqlc family`, focused Family tests, workspace `just check-go`, `git diff --check`, and graph extraction/check in its isolated worktree. This approval does not cover any other migration or deployment surface.

RESOLVED: 2026-10-11 — the human approved the scoped Family outbox migration pair in `services/family/internal/db/migrations/000003_event_outbox.{up,down}.sql`. This authorizes the pair for 0006/a05 only; `gate-check` still reports the DROP STOP and this entry records its scoped authorization. It does not authorize applying migrations to any database, production deployment, or any additional migrations needed for membership-generation protection.

## E19 — 0006/a05: auth and shared claim changes require hand review (resolved, scoped)

`just gate-check` treats all `services/auth/**` and `libs/go/auth/**` edits as hand-reviewed surfaces. The A05 Family generation change adds a `membership_generation` claim to newly issued access tokens and extracts it in the shared auth library. Independent read-only review found no concrete blocking risk: the value is sourced from `GetUserMembership`, included with `family_id`, signed into access tokens, and parsed into shared claims; legacy tokens default to generation 0 and failed Family lookup omits `family_id`. No token or auth configuration has been deployed. RESOLVED: 2026-10-11 — the human approved committing the reviewed Auth/shared-auth claim changes. They were committed in `f3521c3`; approval does not authorize deployment or applying migrations to any database.

## E20 — 0006/a05: Capture and Tasks membership-generation schema review (resolved, scoped)

The approved Family outbox pair (E18) and the reviewed Auth claim changes establish the membership revision/generation contract. To prevent delayed removal from deleting rows created after rejoin, Capture and Tasks now persist a generation on member-owned rows, serialize writes against a local membership projection, and restrict cleanup to the removed generation. The forward-only migration files are:

- `services/capture/internal/db/migrations/000002_membership_generation.up.sql`
- `services/tasks/internal/db/migrations/000004_membership_generations.up.sql`

Independent review confirmed legacy rows remain generation 0 and cleanup is generation-scoped. The Tasks down migration was removed because dropping generation metadata would discard the safety invariant. `just sqlc capture`, `just sqlc tasks`, focused tests, both service race suites, and workspace `just check-go` passed. No migrations were applied. RESOLVED: 2026-10-11 — the human approved committing the forward-only Capture and Tasks membership-generation migrations. They were committed in `f3521c3`; approval does not authorize applying them to any database or deploying.

## E21 — 0006/a05: Finance outbox and membership revision migrations (approved, implementation commit pending)

The Finance transactional outbox and revision projection add two forward-only migrations:

- `services/finance/internal/db/migrations/000005_event_outbox.up.sql`
- `services/finance/internal/db/migrations/000006_member_revisions.up.sql`

The Finance outbox and revision projection passed `just check-go`, the Finance race suite, focused handler/outbox/projection tests, graph check, and independent reviews. A fresh scope review found the clean Finance files and the mixed handler/SQLC files that must be committed from the working tree without including the separately staged A06 delta. RESOLVED: 2026-10-11 — the human approved the scoped Finance outbox and revision migration commit for 0006/a05 only. No migration was applied. Commit remains pending because the current environment makes `.git/index` read-only; `git write-tree` failed to create `.git/index.lock`, so the real index was left untouched. This does not authorize applying migrations to any database or deploying.

2026-10-15 follow-up — after explicit production approval and successful application recorded in E26, the human approved committing the two migration files. They are committed as `54e9b0d`; their graph generated from the committed tree is `702c9c5`. Existing unrelated staged changes were preserved byte-for-byte. The associated Finance implementation remains in the working tree for its separately scoped commit; these two commits do not include or deploy it.

## E22 — 0006/a05: Notifications membership revision migration (resolved, scoped)

The Notifications revision projection adds the forward-only migration `services/notifications/internal/db/migrations/000004_user_family_revisions.up.sql`. SQLC generation, `go test ./...` for Notifications, workspace `just check-go`, graph check, and independent review passed. RESOLVED: 2026-10-11 — the human approved committing this Notifications migration and its reviewed A05 implementation for 0006/a05 only. It was committed in the Notifications A05 slice. No migration was applied; approval does not authorize applying it to any database or deploying.

## E23 — October project audit: JWKS refresh protection (review pending)

The audit prepared `libs/go/auth/verifier.go` and `verifier_test.go` to coalesce simultaneous JWKS fetches and throttle unknown-key/failed fetch attempts to at most one per five seconds (or the shorter configured cache TTL). Cached valid keys remain usable; a newly rotated key can wait up to that cooldown. This prevents unauthenticated cache misses from causing one outbound auth request per token. Race tests cover concurrent fetches, unknown keys, failures, cancellation, and rotation; independent review passed. `docs/autonomy.md` and the gate checker require shared auth changes to be hand-reviewed before committing. No commit or deployment was performed. The full working-tree gate check also reports deployment, auth Dockerfile, and dependency edits that predate this audit; this entry does not approve them.

## E24 — October project audit: dependency patches and unresolved advisories (review pending)

Prepared six compatible published transitive updates in `pnpm-workspace.yaml` and `pnpm-lock.yaml`: shell-quote 1.11.0, xmldom 0.9.12 (>=0.9 branch), js-yaml 4.3.2, brace-expansion 5.0.12 (>=4 branches), source-map-js 1.2.2, compression 1.8.2. Frozen install passed and production audit decreased from 31 to 11 advisories, with zero critical remaining. The workspace lockfile is a gated dependency surface, so these changes remain uncommitted for review.

Eleven advisories remain: LangSmith, UUID, URI decoding, image-size, selector parsing, braces, and node-forge. Fixed versions for the first five require compatibility work in their parents; advertised patched braces/node-forge versions were not published in the registry when checked. The exact advisories, affected versions, and proposed next steps are recorded in `docs/audits/2026-10-project-audit.md`. This audit does not declare the remaining dependencies safe. No deployment was performed.

## E25 — October project audit: patched Go release baseline (review pending)

The vulnerability scan using Go 1.25.6 found 26 distinct reachable advisories in the standard library and `golang.org/x/net` 0.58.0. Prepared Go 1.26.9 in `go.work`, all nine Go Docker builder stages, and the deployment workflow's release-manifest builder. Storage and recipes now resolve `x/net` 0.60.0 and its required dependencies. Full `just verify`, `just lint-go`, and `just vuln` passed with Go 1.26.9; the final scan reports zero reachable vulnerabilities. These CI, auth Dockerfile, and dependency changes require the repository's human review before committing. Validation details and remaining findings are recorded in `docs/audits/2026-10-project-audit.md`. No images were deployed and no commits were made.

## E26 — Finance migrations 000005/000006: production application (resolved, scoped)

2026-10-15 — the human approved applying the two Finance migrations, then explicitly selected the production database. This authorization covers only `000005_event_outbox.up.sql` and `000006_member_revisions.up.sql`; it does not approve an application deployment, other migrations, or the outstanding E23–E25 review surfaces.

Read-only preflight on `79.108.160.103`, database `finance`, found clean versions 1 and 2 with checksums matching the repository; versions 3 and 4 were absent. The three new tables were absent. The running Finance service connects as `admin`, matching existing table ownership. Independent review confirmed migrations 5/6 create standalone tables and do not depend on 3/4; the existing migration runner tolerates newer recorded versions. General service startup was not used because it would also attempt the unapproved missing migrations.

A protected custom-format Finance dump was created at `/var/backups/family-manager/manual-finance-20261015T090536Z/finance.dump`, read back with `pg_restore --list`, and SHA-256 checked before application. The exact approved SQL and checksum ledger inserts committed in one transaction, with bounded lock/statement timeouts, an exclusive migration-ledger lock, and assertions of the preflight history and object absence. Recorded versions are now 1, 2, 5, and 6, all clean; existing checksums were preserved.

Version 5 checksum: `e6fa4e32f60e1a347ca578ccd48f982d1a79d5c1037fe131db587f56e09c521c`. Version 6 checksum: `8cbbc72d5513cc2bb93deaaf6e50e7da89a20107b74d47f0b7fdbbe8f9bae503`. Execution evidence is retained in `tmp/project-audit/finance-production-apply.log`. Postflight verified table ownership, all 18 columns, five indexes, and clean ledger checksums; Finance and PostgreSQL remain healthy with their original start times, recorded in `finance-production-postflight.log`. No application image was deployed or restarted. Versions 3/4 remain unapplied; version 4's existing non-immutable partial-index predicate remains a blocker to a future deployment that runs all pending migrations. The migration files were subsequently committed with explicit approval as `54e9b0d`; the accompanying graph commit is `702c9c5`. Neither commit was pushed.

## E15 decision — 0003/u26 and h3 (resolved by delegated decision agents)

DECIDED: 2026-12-06 — the human delegated gate decisions to separate decision agents for this
continuation. Two fresh-context reviewers examined the E15 surfaces.

- u26 (local compose wiring): VERDICT approve. No secrets committed, tasks published only on
  host :8088, tasks:9090 not published, TASKS_GOOGLE_* empty by default, no remote action.
- h3 (prod surface): VERDICT reject with corrections. Fixed in 57248ff: init-services.sh looked
  up the password value instead of a variable name (aborted on fresh volumes), created databases
  before their owner roles, rotated live role passwords on re-run, and did not escape quotes; the
  prod postgres container received no `*_DB_PASSWORD` variables; telegram required tasks
  `service_healthy` so one tasks failure could take every bot down. The script was verified on
  fresh postgres:18-alpine volumes with and without per-service passwords and re-run clean.
  Remaining h3 corrections are covered by that commit; the h3 surface is otherwise approved.
- 443ae8d committed the h3 files before this review; nothing has been pushed or deployed.

Approval does not authorize pushing, deployment, or applying migrations to a non-local database.
E4/E5 credentials (h1, h2) remain human-only. E16's finance migration failure is unchanged.

E16 follow-up (2026-12-06): the finance migration 000004 failure is fixed by removing the
non-immutable `WHERE created_at < NOW() - ...` predicate. The migration had never applied
successfully on any Postgres, so it was edited in place; the index is now plain on `created_at`.
No migration was applied to a non-local database.

## E19 — family GetUserMembership/ListMembers read member row and event revision non-atomically (open, follow-up)

Found while reviewing the tasks membership catch-up (0003 e2e fix). `services/family` reads the
member row and its event revision as two statements outside a transaction
(`handler.go` GetUserMembership, `convert.go` protoMembers). Tasks now preserves the stored
revision when catching up, so a pending removal still applies, but a removal plus join to another
family between the two reads could make family report a generation that tasks then records as
active for the old family; exploiting it also needs an old-family token minted through the same
race. Fix in family: read row and revision from one snapshot, or carry the per-family join
revision in the responses. Not done in this run; no contract or migration change was made.

## E20 — delegated gate decisions for 0004, 0005, 0006, 0007 (2026-12-06)

The owner delegated human-gate decisions to a separate decision agent. These are that agent's
rulings, recorded as the scoped authorization for the named units only. Every approval means
"implement and commit to local master"; none permits a push, a deploy, applying anything to a
non-local database, committing a secret, or inventing a credential or real-data fixture. Where
`gate-check` still reports a STOP on an approved file, this entry is the scoped authorization.

0004: u01 approve (react-native-android-widget, @bacons/apple-targets dev, expo-background-task,
expo-task-manager, @fm/widgets in finance/notes/recipes/tasks; folds in t01; no packages/config
change). u08 approve (iOS App Group keychain, opt-in via expo.extra.widgets.appGroup, migrate
read-new-then-old, keep default-group item on write failure; security verifier must pass).
r07 design: recipes basket lives in the @fm/widgets native shared store keyed
`recipes.basket.v1.<userId>.<familyId>`, last-write-wins, cleared on sign-out/family change, iOS
tap-to-open. t00 approve once `pnpm turbo run lint typecheck test --filter=@fm/app-tasks` passes.
c01 approve (macos job in verify.yml only). h01 cannot-automate (Apple Team ID).

0005: hk cannot-automate (owner runs `openssl rand -base64 32` into .env); rt/e1 use an
ephemeral process-env key. rt approve (capture DB role in init-services.sh, SEAL_KEY required in
compose, port 8089, local DB only). e1, g1 auto. bk approve code+test only (mandatory
encryption, fake keys, no plaintext secrets in archives; real restore test is the owner's).
hr approve once a fresh verifier maps the checklist to code and tests. hp file edits only after
bk and hr. hr2 cannot-automate (real bank notifications).

0006: a04, a06, a07, a13 approved (additive only; workflow edits local; migration 000004
untouched thereafter, further schema in 000007+; prod versions 3 and 4 remain a human gate).

0007: p02 approve (prometheus/client_golang already present, bounded labels, no version bump).
p08 auto. p09-p11: add a perf-harness prerequisite (`check app-<name>`, deterministic export
size blocks, emulator cold start reported only). p12 approve (continuation fields only, fresh
field numbers). p13 approve (.dockerignore and Dockerfiles only). p14 approve (after a04, a13).
p15 last, deterministic checks only.

The E16 range review remains a completion condition for the whole run.

## E27 — 0006/a05: residual legacy revision-0 ordering in Notifications projection (open, decision needed)

a05 outbox durability passed fresh review in family, finance and recipes. Verifier rounds found and fixed two Notifications projection holes (14ee24a cross-family older join, 88b12fc legacy revision-0 handling). A third round (retry cap reached) found one remaining ordering, only with legacy revision-0 events (emitted before the outbox, not by current producers): join A, join B, remove A leaves push_tokens.family_id NULL instead of B. Not a possible real sequence for a one-family-per-user model, but redelivery of pre-outbox events could trigger it. Candidate fix: on a removal, reassign tokens to another active row for the same user instead of clearing (tokens.sql ApplyUserFamilyRevision plus dbtest/fake.go), with a test. Also noted, not fixed: finance/recipes/family outbox workers do not start or reconnect if NATS is down at boot; JetStream Duplicates window (2 min default) is shorter than relay backoff (5 min to 1 h); poison outbox rows retry forever. a05 is left blocked; a07 (family last-admin lock, committed as 3bf25be with tests) waits on a05 closure.

E27 RESOLVED: 2026-12-06 — decided by the delegated decision agent: accept the legacy revision-0
"join A, join B, remove A" residual and close 0006/a05. Basis: the family one-family-per-user
unique index (000001_init.up.sql) and AlreadyExists guards make the sequence impossible for any
real history; AllocateMemberEventRevision starts at 1 so current producers never emit revision 0;
the failure is safe (NULL family_id, never a misroute); and reassigning tokens on removal can
misroute pushes on the revisioned path. The outbox liveness, JetStream dedup-window and poison-row
risks became follow-up unit a15. a07 is unblocked.

## E28 — widget session refresh changes (resolved by delegated agents, residuals open)

The widgets lane added an unplanned `packages/auth` change (serialize refreshes across session
managers, never replay a rotated token). A delegated decision agent ruled KEEP; its two
follow-ups (honour a sign-out seen in the store; 20s bound on the locked refresh) landed in
42128d7 and passed a fresh-context review. Hand review by the owner is still advisable.
Residuals: a timed-out refresh the server did process can later be replayed and revoke the
session; a transient null during the iOS shared-keychain migration, or a lost Android keystore
key, now signs the running session out; a failed keychain read can still replay an old token.
The lock works within one JS runtime only.

## E29 — what needs the owner or other hardware (open)

- 0004: iOS widget units and App Intents need macOS (never compiled); m01/m02 need an emulator;
  h01 needs the Apple Team ID.
- 0005: hk (seal key), hr2 (real bank notifications). Capture is not in the deploy workflow
  matrix or `infra/deploy.sh`, and the VPS keeps its own compose copy (infra/README first-deploy
  steps). Pushing master deploys the other services.
- 0006: deploying finance would also run the unapplied prod migrations 3 and 4 (E26).
- 0003: p9 needs an emulator; h1, h2 need real credentials.
- Local tooling: no JDK 26 on the host (Notes tests passed in a JDK 26 container); the default
  node 26 rejects `--experimental-transform-types`, use node 22 for `just check-ts`.

## E30 — 0007/p08 calendar retry queue cap (open, owner may change)

p08 bounds the tasks calendar retry queue at 10000; pushes beyond it are dropped, logged and
counted as `worker_items_total{result="dropped"}`. A dropped edit reaches Google only when the
item changes again. The post-review p08 fixes were not re-reviewed by a fresh verifier.

## E31 — delegated gate decisions for 0008-0013 (2026-12-07)

The owner added epics 0008-0013 and delegates gates to a separate decision agent. Each approval
means "implement and commit to local master" for the named unit only; this entry is the scoped
authorization where `gate-check` reports a STOP. Nothing here permits push, deploy, closing or
commenting on GitHub PRs, non-local databases, creating accounts or credentials, committing a
secret, or relaxing a gate-check rule (k10 may only add rules). Auth units (o01, o02, l17,
v05/v06 auth module, k02/k03 auth wiring) need a security verifier. Two consecutive failures in
the Go or JS toolchain lanes stop all lanes.

Release: upgrades proceed locally. v01 records RELEASE_SHA; the owner's later
`git push origin <sha>:master` stays a fast-forward. v01 must note the unpushed range, the open
E16 review, capture missing from the deploy matrix (E29) and prod finance migrations 3/4 (E26).

0008: v02 workflows only (pin actions by sha, no wider permissions or triggers). v03 Go 1.27.4,
golangci 2.15.0 clean before code changes, lint fixes separate. v04 buf and Go/Java plugins only,
es plugins move to v11, `buf breaking` clean. v05/v06 go.mod/go.sum (any libs/go/auth source edit
STOPS). v09/v10 no new overrides. v12 only TS6-deprecated options in packages/config. v13 single
revertable commit; requires expo-doctor, prebuild --clean, release assemble for five apps,
check-ts and 0007 export budgets. v14 skip any major needing sign-in or BLE code changes. v16 pin
digests, no env/port/volume change. v17 local copied volume only, README requires a snapshot.
v20 upgrade the orchestrator (coordinator override: do not delete the package). v22 no
unexplained high/critical ignore. v23, v24 yes (PR closing is the owner's). v15 needs a device;
v19 waits for NativeWind 5 GA and 0011/d40. v18: SeaweedFS for dev/tests (fallback Garage, then
final MinIO pinned, recorded unmaintained); ADR amends 0007.

0009: o01-o07, o09-o13, o15, o17, o22 approved locally. o01 private auth :9090, never published.
o05 default pool equals today's; prod sum <= max_connections-10 with arithmetic in the commit.
o06 stable OTel only, no endpoint means no exporter, non-blocking, sample 100%. o07 no SQL text
or args in spans; additive migrations. o09 Grafana on 127.0.0.1, generated gitignored password.
o17 secret-scan hits go to the owner only. o18/o19 behind switches defaulting to current
behaviour. o16: self-hosted only (GlitchTip-style), no PII, off without DSN. o20: second small
self-hosted VPS (owner provisions). o14, o20 provisioning, o21, o13 bot creation: owner.

0010: k01-k16, k18 approved, local k3d only, pinned tools in a gitignored dir. k02 keeps
/healthz. k03 advisory lock with timeout, default behaviour unchanged. k16 workflow_dispatch
only. k17 (4 vCPU/8 GiB, owner) and k19 cannot be automated.

0011: d02 organic look everywhere, one shared accent, follow-system dark mode, per-device
preference. d04 no visible change. d07/d09 after v13, stable Storybook. d10 screenshots <= 25 MB
total, 300 KB each. d11 artifacts only. deletions only when all inbound edges go with them.
d39 needs a device.

0012: l17 one invalid_credentials reason, no counts or timing. l25 yes. l23, l24 owner.
0013: n11 NoteStore interface, expo-sqlite on Android, IndexedDB on web/Tauri, wipe on sign-out.
n17 plain TextInput by default; a library only if it passes where that fails (released within 6
months, MIT/Apache, no native WebView). n18 flagged off on Android until tested. n15, n20
(additive, boots without NATS), n28 yes. n14, n31 owner. n08/n09/n12 need property tests.

Waves: W1 Go toolchain (v02-v06) | JS toolchain (v09-v14, v20, v22) | JVM/Rust/storage (v07,
v08, v18, v21) | docs and tools (ADRs, d03, l03, o02, l02, l10). W2 Go libs and probes | infra |
notes service | UI foundation. W3 Go services | infra and k8s | notes client | UI components.
W4 one lane per app. W5 cross-cutting. justfile hunks append-only; one writer per shared file.

## E32 — 0007 closing notes (open)

- p09-p11 are closed on export size only, per E20. Cold start, scroll/FPS, interaction latency and
  mounted rows were never measured.
- p15 (70b38ab): `deploy` runs only after `verify`, so an export budget failure on master now stops
  deploys. The perf job has never run on GitHub and sizes are not reproduced on ubuntu-latest.
- Reminder delivery: the push poster and the Telegram scheduler share `acked_at`; since p08 the
  poster can drain up to 10000 reminders per tick, so Telegram users may receive none of a
  backlog. Needs a fix (separate delivery marks per channel).
- Older, unfixed: 100+ permanently failing reminders starve later ones; consumer handlers get a
  cancelled context at shutdown; the tasks member-removed subscriber stays off if NATS is down at
  boot.

## E33 — 0011: light theme fails WCAG AA (open, owner approval needed for d42)

AGENT DECISION, 2026-12-08. Made by a delegated decision agent, not by the owner. It is not an
owner approval and authorizes no gate-check STOP.

Failures: muted on bg 3.61, on surface 3.92; accent text on bg 3.03, surface 3.30; white on the
accent button 3.61; TextLink (accent[400]) 1.74 on bg, 1.89 on surface, and 3.19 / 3.14 in dark.
Not accepted as permanent: brief 0011 and docs/design/principles.md require AA.

d41 (agent decided, no STOP): in packages/ui/src/primitives.tsx, TextLink and the two places that
draw text in accent.DEFAULT use accent[700] (light 5.72 / 6.22, dark 9.46 / 9.32). Blast radius:
finance, home, notes, recipes, tasks.

d42 (blocked, owner): regenerates packages/config presets (STOP, repo-wide blast radius). E31 does
not cover it. Proposed:
- colors.muted neutral[600] -> neutral[700] (#645c50): 5.53 on bg, 6.02 on surface.
- colors.primary and the light accent.DEFAULT -> accent[700] (#8c491a): white on it 6.81, as text
  5.72 / 6.22. Palette ramps, chart series and dark theme unchanged.
- Closer to today's look instead: muted #6f675a (4.69 / 5.10), primary #9d592d (4.52 / 4.92,
  white 5.38).
- Same unit: DateStrip selected text (text-accent-700 on bg-accent) becomes text-white, every
  other bg-accent use is checked, `just theme-presets`, contrast test expects no failures.
- Not fixed by d42: hardcoded text-neutral-600 (same #82796a) stays below AA until the app
  migrations move it to the muted role.
- Should land before d10 records screenshots.

To unblock: the owner writes "d42: approved" (or "approved, closer values") here and runs
/escalations. The approval would cover the two generated presets in packages/config for d42 only,
with no push or deploy.

## E34 — auth disclosures found during 0012 localization (open)

Present before 0012; none were changed.
- Login: the busy password-hash gate returns "busy" only for existing accounts, so under load it
  can reveal that an account exists.
- Register discloses a taken email through its code and message.
- Login lockout and device rate-limit messages state the remaining wait.
- callerChain passes signer error text to the client.

0012 also left these open: errors raised by the libs/go/auth interceptor carry no reason (editing
that package is a STOP), and the l19 catalog lives in services/notifications because a new libs/go
module needs a go.work edit (STOP), so locale and date logic is duplicated with telegram.

## E35 — 0009/0010 infrastructure follow-ups (open, owner)

- A live restore (before the fix in 76c54767) left every restored table owned by
  `postgres`, so later migrations fail. If a live restore was ever run in production, check table
  ownership there.
- Do not turn on `CONFIG_SYNC=1` yet: the compose file comes from a mutable `config:<sha>` tag, so
  anyone who can push to the registry can get root on the host. Pin it by digest first. The `docker`
  group also makes the `deploy` user root-equivalent.
- gate-check's secret rule reads only the end of a range, and does not detect secrets outside a
  Secret manifest (`--from-literal`, base64 PEM in values files).
- `capture` is missing from the image build matrix; a Kubernetes release would stop at its image
  check.
- All new deploy behaviour is off by default. Before enabling: create the `production-migrations`
  and `production-k8s` environments with required reviewers, supply the age key, `ACME_EMAIL` and a
  cluster.
- The second round of k8s secret-handling fixes was not re-reviewed.

## E36 — 0013/n11: local note storage (open, owner may change)

Agent decision, not an owner decision. 2026-12-08. Within E31; authorizes no push, deploy or
gate-check STOP.

- Storage: `expo-sqlite` on Android, IndexedDB on web and Tauri, behind `NoteStore`. `expo-sqlite`
  is not installed; the adapter is written against an injected driver. To add: `expo-sqlite` in
  `apps/notes`.
- No app-level encryption. Web/Tauri: a key kept beside the data adds little. Android relies on the
  app sandbox and device encryption. Notes are not for bank or password secrets (brief 0013).
- Android backup: the `expo-secure-store` plugin rules include only SharedPreferences, so the
  database and files stay out of cloud backup and transfer (read from source, not checked on an APK).
- Cached notes are erased on session end, user change or family change, and at startup if they do not
  match the session. Never on offline or a failed refresh.
- Unsent edits: chosen sign-out tries to send and asks before deleting; a forced session end holds
  them under their owner; a family change deletes old-family edits with a notice; lost access keeps
  them as rejected.
- **Owner to confirm:** holding unsent edits after a forced session end reads E31's "wipe on
  sign-out" as covering the cached copy, not the only copy of typed text. Held text stays unencrypted.
- Update 2026-12-09, n11 and n12 landed as `3e49e57c..35a65cea`: `expo-sqlite` is installed; the
  startup check, sign-out confirmation and held edits are built. After joining another family, text
  typed for the old one is kept and readable in Settings until discarded; only edits without typed
  text are deleted with a notice. The lockfile STOP was ruled covered by E31 (agent decision).
- Unmeasured: 5,000 notes, browsers, WebKitGTK, Android.

## E37 — 0009/o22 and 0010/k14: delegated gate decision (open, owner follow-ups)

AGENT DECISION, 2026-12-08. Made by a delegated decision agent, not by the owner. It is not an
owner approval. It permits commits to local `master` only: no push, deploy, non-local database,
account or credential creation, or change to a gate-check rule.

Commits approved where `gate-check` reports STOP: notes JSON logs and `NOTES_DB_MAX_CONNS=10`
(production notes logs become JSON once deployed); the backup test signalling only its own
processes; the o22 drill fixes outside the unit's listed files. Other o22 and k14 commits fall under
E31. No secret finding, no new published port and no gate-check change was seen.

o22 is recorded done only after `just verify` (check-java in a JDK 26 container), `just infra-check`,
`just obs-smoke`, `bash infra/test-backup-encryption.sh`, `just k8s-backup-drill` and a fresh-context
verifier all pass on the landed commit. k14 only after `just k8s-check`, `just k8s-smoke`,
`just verify` and a verifier pass.

Not proven even then:
- The failure drill ran on k3d, not on Compose, which production uses.
- No alert has been delivered to Telegram (no bot).
- No restore from a real off-site bucket; the off-site fetch test uses a stand-in dump.
- `PostgresDown` and `PostgresConnectionsHigh` are unverified in the cluster: creating the monitoring
  login was denied by a permission check and was not worked around.

Owner to do: create the monitoring login (infra/README.md, "Collecting from the cluster") and check
both alerts; create the bot and off-site bucket and test delivery and one real restore; before
applying cluster monitoring, review that Alloy may reach the `:9090` listeners and several ports on
any address (`policy.yaml`).

E37 outcome (2026-12-08): every listed command passed on the landed commit (check-java 233 tests).
The verifier passed k14 and failed o22: the drill ran on k3d rather than Compose, and no real
off-site restore was done. o22 stays blocked until the owner runs those or accepts the gap. Also
open: without `monitoring-secret` the cluster Postgres alerts can never fire and nothing says so,
and a cluster backup CronJob that never succeeds raises no alert.

## E38 — 0008 v13/v14/v22: delegated gate decision (landed, owner follow-ups)

AGENT DECISION, 2026-12-08. Made by a delegated decision agent, not by the owner. Local `master`
only: no push, deploy, credential creation or change to a gate-check rule or budget threshold.

Landed through `818db213`: the Expo 57 preparation and navigation commits, google-signin 17.0.0 and
ble-manager 13.0.3 ahead of v13, the v22 advisory work, five web bundle commits (including
`ascii_only: false` in `packages/config/metro.config.cjs`), and three fixes from the landing review.
On that head: verify parts, release APKs of five apps (debug-signed, not launched), export budgets
and a fresh verifier passed. Re-recording the baseline is not approved. Notes web JS has 0.62 points
of budget left.

Ignored high advisories: GHSA-qr28-fpjm-wq7f (decode-uri-component) and GHSA-mrhx-c7xc-m3w5 (zod,
build machine only). Re-check at v13.

v14 and v22 stay open until v13. v13 is preserved as tag `keep/0008-v13-expo58`; its message wrongly
says the export budgets were verified.

Follow-ups: no device check of Google sign-in or BLE; Ukrainian text in the Tauri build and iOS not
checked; home no longer includes the expo-notifications native module; 13 high dev-only advisories in
`@xmldom/xmldom` via `@bacons/apple-targets`.

## E39 — CORS allowlist for web and Tauri: delegated gate decision (landed locally, owner review required before push)

AGENT DECISION, 2026-12-08. Made by a delegated decision agent after the owner answered the list of
open items with "do all of this yourself". It is not the owner's review. **THE OWNER HAS NOT REVIEWED
THE AUTH CHANGE BY HAND AND MUST DO SO BEFORE ANY PUSH.** Pushing `master` triggers the deploy.

Landed on local `master` as `237963b4..f5400f26`. No push, deploy or credential. Authorizes only the
gate-check STOPs of that range: compose and infra files and `services/auth`.

To review: `git diff 237963b4..f5400f26 -- services/auth libs/go/rpc/cors.go`. The auth public
listener is wrapped; internal listeners are not.

Behaviour: allowlist empty by default (unchanged behaviour), exact origin match, no wildcard, no
`Allow-Credentials`. Web and desktop calls stay blocked until `CORS_ALLOWED_ORIGINS` is set;
choosing production origins is the owner's. No browser or Tauri sign-in has been tried.

Also decided under the same delegation, owner may reverse: web sessions stay in memory only (a reload
signs out); unsent notes stay on the device after a forced session end (E36); d42 light theme values
as proposed in E33.

## E40 — 0009/o22 Compose drill and restore wait: delegated gate decision (landed, o22 still blocked, owner)

AGENT DECISION, 2026-12-08. Made by a delegated decision agent, not by the owner. Local `master`
only: no push, deploy, non-local database, credential creation or change to a gate-check rule.

Landed as `383e5349^..ffb9e5c4`. Authorizes only the STOPs on `infra/README.md`, `infra/restore.sh`
and `infra/test-backup-encryption.sh`. Before a restore or drill on Docker, `restore.sh` now waits
for Postgres to accept TCP inside the container it already selected: 90 attempts, then it fails
without touching a database. Drill and live handling, `--allow-drift`, the typed confirmation and
ownership are unchanged. `test-backup-encryption.sh` passes on `c6f86576`.

o22 stays blocked. The Compose drill E37 found missing is recorded in
`docs/runbooks/failure-drill.md`, and both cluster Postgres alerts fired in a local k3d cluster. The
off-site restore used a local S3 server and throwaway data. No alert has reached Telegram.

Owner to do:
- Run one `restore.sh --drill --offsite <database>` from the real bucket, or write here that the
  local S3 restore is enough. Either closes o22.
- Decide when to fix the Postgres healthcheck in `infra/docker-compose.prod.yml`, which reports
  healthy during first init of an empty volume. Fix: `pg_isready -h 127.0.0.1 -U ${POSTGRES_USER}`.
  It recreates the Postgres container and briefly interrupts every service.

## E41 — 0012 l09 and l25: delegated gate decisions (landed)

AGENT DECISIONS, 2026-12-08, relayed by the implementing lane from its decision agents; not the
owner's. Local `master` only.
- l09: `pnpm-lock.yaml`, six added lines (`@fm/i18n` and `expo-localization` in `apps/home`).
- l25: `.github/workflows/verify.yml`, one added step that runs `i18n-check`.

Open: an in-app language choice overrides the Android per-app language setting; the Ukrainian app
names changed to "Родинні ..." and need the l24 review; home web JS is at +4.63% of a 5% budget.

## E42 — 0011 d06-d11: Storybook, CI and lockfile: delegated gate decision (landed, owner follow-ups)

AGENT DECISION, 2026-12-08, extended 2026-12-09. Made by a delegated decision agent, not by the
owner. Local `master` only: no push, deploy, credentials, public Storybook or gate-check change.

Landed as `e0346161..1fe905c5`. Authorizes the STOPs on `.github/workflows/verify.yml` (a `ui` job
and a Chromium install; triggers and `contents: read` unchanged, no secrets, actions pinned by sha)
and `pnpm-lock.yaml` (93 dev packages added, none with an install script). On `629efd29` the check
recipes, check-java (279 tests), `ui-test`, `ui-visual`, `ui-stories-check` and all five export
budgets passed, and a fresh verifier passed.

Owner follow-ups:
- The `ui` job has never run on GitHub and compares 192 screenshots byte for byte. If it fails,
  automatic deploys stop. Run `verify` through a pull request before pushing `master`.
- If only screenshots differ there, do not loosen the comparison without a new decision.
- E39's hand review of the auth change is still required before any push.

## E43 — 0011: colour classes ignore dark mode (agent decision, owner may change)

AGENT DECISION, 2026-12-09. Made by a delegated decision agent, not by the owner. Local `master`
only. It authorizes no gate-check STOP, push or deploy.

Problem: the colour classes from the `packages/config` presets are fixed light values. On the dark
background `text-fg` is 1.16:1 and `text-neutral-700` 2.18:1. Apps default to light.

Decision: the presets are not changed. Colour in `packages/ui` comes from `useTheme()`; NativeWind
classes stay for layout, spacing, radius and type size. New unit d43 moves the existing classes.
- No new colour class in `packages/ui/src`; a check with a shrinking baseline enforces it.
- Existing light screenshots stay byte for byte; only dark images are re-recorded.
- Text on an accent or danger fill uses `accentFg` or `dangerFg`, never white.
- `just ui-test` also runs every story in dark. New colour pairs get AA tests in `@fm/theme`.
- `packages/config` and `packages/widgets/src/palette.json` have no diff.
- Export budgets pass for all five apps with the baseline and limit unchanged.
- No app turns on dark or follow-system until its migration unit is done.

Revisit only if an app must ship dark before its migration. That preset change needs the owner's
written approval here.

## E44 — 0013/n18: rich text library and the notes size budget (agent decision, owner follow-ups)

Delegated decision by a separate agent, not the owner. Local master only. Evidence: ADR 0025 (n17).

- Android: `react-native-enriched-html@1.3.0`, exact pin, is allowed under E31's n17 clause (MIT,
  native spans, no install scripts, released 2026-12-01). It brings `@tiptap/*@3.31.3` and
  `dompurify@3.4.17`. No optional TipTap menus, no new override or `allowBuilds` entry.
- Web and Tauri: no library. It adds about 647 KB and notes has about 40 KB of web room. Web uses
  our own contenteditable block over the marks model, with our own paste cleanup (DOMParser, keep
  b/strong/i/em/s/code/a, links only http/https/mailto/tel) and our own undo.
- Lazy chunks count toward `web_js_bytes` (`tools/perf/apps.py` sums every chunk). The budget,
  the baseline ad114794 and the measurement stay unchanged. Over +5% means stop and escalate.
- Android rich text sits behind a flag, off until it is tried on a device.
- The web export must contain no `tiptap`, `prosemirror` or `dompurify`.

**Owner follow-ups:** a device check with a Ukrainian Gboard, autocorrect, paste and TalkBack
before the flag is turned on; iOS is untested; native code grows the APK in ways
`android_hbc_bytes` does not measure; hardware Ctrl+B/I/K/Z on Android stay unsupported. After
n18, notes has about 50 KB of Android room and 25–30 KB of web room for later units. Rebasing the
baseline is the owner's call.

Update 2026-12-09: n18 landed as `75b98a57..e24afafd`, after a trim that loads the finance,
capture and recipes clients only where they are used. Notes is at Android +4.06% and web +0.28%.
Licences read from the installed packages: `react-native-enriched-html`, `@tiptap/*`,
`prosemirror-*` and `linkifyjs` are MIT; `dompurify` is `(MPL-2.0 OR Apache-2.0)`; none has an
install script. `ignoredOptionalDependencies` keeps the TipTap menus out; pnpm 12 marks that
setting deprecated. `just web-guard notes` fails if TipTap, ProseMirror, dompurify or the library
reach the web export; it is not in CI. Android rich text is behind
`EXPO_PUBLIC_NOTES_NATIVE_RICH_TEXT`, off by default.

## E45 — 0013/n15: photo and file pickers in the lockfile (agent decision, landed)

Delegated decision by a separate agent, not the owner. Local master only. n15 landed as
`85979b65..ae324225`.

- The `pnpm-lock.yaml` STOP is covered by E31 ("n15 … yes"; n15's file list names the lockfile),
  with E36 as the precedent. Added to `apps/notes` only: `expo-image-picker` ~58.0.10,
  `expo-image-manipulator` ~58.0.16, `expo-document-picker` ~58.0.5, matching Expo 58's bundled
  module versions. The one transitive package, `expo-image-loader` 58.0.3, was already locked.
- Side effect: react-native-worklets' lockfile snapshot now points `@babel/generator`, `traverse`
  and `types` at 7.29.17 instead of 7.29.8. Both were already locked; nothing new is downloaded.
- The picker's config plugin turns camera and photo permissions on and the microphone off.

**Owner follow-ups:** nothing ran on a phone or in a browser (permissions, photo orientation after
metadata stripping, PUT uploads, paste and drop). Uploads wait as queued or refused until the
owner's bucket exists (n14), and web uploads also need CORS on that bucket. Only JPEG and PNG lose
their metadata; videos and PDFs keep it. The client caps files at 10 MB and the server at 25 MB.
Notes is at Android +4.45% and web +4.41% of the +5% budget.

## E46 — 0008/v24: closing the final verification (agent decision, owner follow-ups)

Delegated decision by a separate agent, not the owner. v24 may close only after its checks run on
master itself, not on the worktree commit `00538f13`. They were run on `5c371921`
(`docs/upgrades/2026-12-final.md`), all passed, and v24 closed at `73e7e856`. check-java in an
`eclipse-temurin:26-jdk` container stands in for the host's JDK 27 (precedent E29, E42).

**Owner follow-ups:** measure the five release APKs and the service images on an idle machine;
close the 20 Dependabot PRs; pin the unpinned actions in the `perf` job of `verify.yml` (its own
decision); line up `just tools` with CI's govulncheck 1.10.0. v15 needs a device and v19 waits for
NativeWind 5. The `ui` and `perf` jobs have never run on GitHub, and E16 and E39 still apply
before any push.

## E47 — security regression findings S4–S11: delegated gate decisions (owner follow-ups)

AGENT DECISION, not the owner's. Local master only. Findings are in
`docs/regression/2026-12-09-security.md`; S1–S3 are fixed on master.

- **Finance roster race (residual of S1): approved.** Both the self-upsert and the removal take
  the same per-member transaction lock (advisory lock on family and user). No migration, no
  contract change, with a concurrency test.
- **S4: approved** per service (recipes, notifications, notes), each with an additive migration
  and a member-revisions table fed by `family.member.*`, mirroring finance. With no revision row,
  the token is accepted; there is no backfill. Services read only the existing generation claim:
  any edit to `libs/go/auth` or `services/auth`, and any proto change, is a STOP.
- **S7: approved**, notes only, after S4 notes: member shares are dropped on removal, and sharing
  to a user recorded as removed is refused. There is no new cross-service check.
- **S11: approved narrowly.** The declared size is signed into the presigned PUT, and only if a
  test against the dev object store shows an oversized PUT is refused. Otherwise it is deferred
  to the owner with a bucket lifecycle rule.
- **S10: approved only with a real desktop run.** CSP lists only hosts the desktop build already
  targets; production origins are the owner's (E39).
- **S5: owner.** Who may make a shared account private is a product rule. Recommendation:
  allow it only when every transaction on the account was entered by the caller (no migration).
- **S6: owner.** dompurify below 3.5.0 comes from `react-native-enriched-html`. E44 forbids
  new overrides and a lockfile change is a STOP. Interim: keep
  `EXPO_PUBLIC_NOTES_NATIVE_RICH_TEXT` off and `just web-guard notes` passing. Options: wait for
  a library release, allow one override as an exception to E44, or remove the library.
- **S8: owner.** Login and Register need a per-IP budget reusing StartDeviceLogin's limiter. It is
  in `services/auth` and would stack on the E39 diff that still awaits the owner's review. The
  owner decides which client-IP source to trust behind Caddy.
- **S9: owner.** NATS authentication is infra and needs per-service credentials. Subject
  permissions per service are to be listed when it is done.
- History findings from the review were reported to the owner privately, not in the repo.

## E48 — NUL refusal on the auth listeners: delegated gate decision (landed locally, owner review required before push)

AGENT DECISION, 2026-12-09, delegated decision agent, not the owner. Local master only. Authorizes
only the services/auth STOP of commit e2db1210. **THE OWNER HAS NOT HAND-REVIEWED THE AUTH CHANGE AND
MUST DO SO BEFORE ANY PUSH.** E16 and E39 still apply before any push.

To review: `git show e2db1210 -- services/auth` plus `libs/go/rpc/text.go` (added in ffbca10d).
The change appends `rpc.RejectNUL()` to both interceptor lists in `services/auth/cmd/server/main.go`.
Order: Recover, Observe, fmauth.Interceptor, RejectNUL on the public mux; Recover, Observe,
RejectNUL on the internal mux.

Before: Login with a NUL in the email and Register with a NUL in the password or name answered
500 `internal` and logged ERROR `invalid byte sequence for encoding "UTF8": 0x00`. After: 400
`invalid_argument` with a fixed message and no ERROR line; a protected rpc with no token and a NUL
field still answers 401 `unauthenticated`; normal Login, Refresh and Register answer 200.

Security verifier (fresh context): VERDICT pass on order, no account oracle, throttle and lockout,
logging, routes and live evidence. Its notes for the owner: a NUL only in the Login password used
to call `throttle.Failed` and now stops before the handler, which gives no guessing power because
the guess never reaches the hash; an account registered earlier with a NUL in its password could no
longer sign in with that password (no evidence any exists); the wiring has no test in
`services/auth/cmd/server`, which was left out because the ruling limited the auth diff to two lines.

## E49 — W12 family display names are the email address: delegated gate decision (deferred to the owner)

AGENT DECISION, 2026-12-09, delegated decision agent, not the owner. Local master only. Authorizes
no commit, push, deploy, non-local database, secret or gate-check STOP. W12 stays open in
`docs/regression/2026-12-09-web.md`.

Evidence: `services/family/internal/handler/handler.go` sets `DisplayName: claims.Email` in
CreateFamily and AcceptInvitation. The name typed at sign-up reaches auth (`RegisterRequest.name`)
and is stored in auth `users.name`; it never leaves auth. `libs/go/auth` Claims has no name, family
has no rpc to set a display name, and auth has no rpc to read one.

**Ruling: DEFERRED.** E31 delegates units of epics 0008-0013; W12 is none of them, and E47 sent every
regression finding needing `services/auth` or `libs/go/auth` to the owner.
- Option A, a `name` access-token claim: edits the token signer in `services/auth` and `Claims` in
  `libs/go/auth` (hand-reviewed STOP surfaces, repo-wide blast radius) and puts personal data in
  every token. Two auth diffs still wait for hand review (E39, E48); a third should not stack on them.
- Option B, a client-sent `display_name` on CreateFamily and AcceptInvitation: the proto change is
  additive, but it picks a lasting identity model and does not fix W12 (a sign-in on another device
  or a later invitation sends no name).
- No narrower fix changes what is stored; display-only workarounds are app layout work, not a ruling.

The owner decides: (1) where the display name lives (auth carried by a claim, A, or family set by
the client, B, or a self-service rpc); (2) whether existing members whose `display_name` is the
email get a backfill (a data migration); (3) whether members can rename themselves later.

Recommendation: A. Suggested terms if approved: exactly one new claim `name`, written only when the
trimmed name is non-empty; tokens without it stay valid; no change to lifetime, key, algorithm,
issuer, audience or existing claims; family uses Name and falls back to Email; Register limits
(trim, `maxNameLength` runes, no control characters or NUL) on both sides; Refresh issues the
current `users.name`; the name is never logged. Files: auth token issuance, `libs/go/auth/claims.go`
and tests, family CreateFamily and AcceptInvitation and tests; one commit for auth plus
`libs/go/auth`, one for family. Tests: claim present and absent, parse with and without the claim,
family stores the name or the email, the live W12 repro returns "Olena Tester". A fresh-context
security verifier passes before commit, and the owner hand-reviews the auth diff before any push
together with E16, E39 and E48.

To unblock: the owner writes "W12: A approved" (or B, or another model) here, answers 2 and 3, and
runs /escalations.

## E50 — TS clients retry once after a 401: delegated gate decision (landed locally, owner review before push)

AGENT DECISION, 2026-12-09, under E31. This is not the owner's review. Local master only: no push,
deploy or credential. No change to `services/auth` or `libs/go/auth`.
`packages/api`'s auth interceptor now force-refreshes through @fm/auth's single-flight refresh (new
additive `refreshAccessToken` on the auth context) and retries a unary, non-public call once when
it fails with Unauthenticated and the refreshed token is different. This implements ADR 0005's
"refreshes on 401". There is at most one forced refresh per rejected token, and scoped notes/tasks
clients keep their scope check. Security verifier: pass (no loop, write applied once); its
follow-ups landed as `cff7df9a`. Range: `5bd3e7f7^..cff7df9a`. Device evidence: the
`just test-android-token-expiry` flow fails on a build without the change (CompleteTask logged
`unauthenticated`, "You are signed out") and passes with it (one 401, then saved).
Owner to review: `git diff 5bd3e7f7^..cff7df9a -- packages/api packages/auth`, in particular the
storm guard and that the retried write is applied once. Open: when another app on the device has
already rotated the shared refresh token, the first 401 still forces one extra rotation (bounded,
not a loop); fixing that needs a session.ts change, which C1 excluded.

## E51 — F8 notes upload retries: client upload id: delegated gate decision (landed locally, owner follow-ups)

AGENT DECISION, 2026-12-09, under E31, delegated decision agent, not the owner. Local master only.
No push, deploy or non-local database.

Problem (F8, `docs/regression/2026-12-09-android.md`): every retry of a failed upload calls
CreateAttachmentUpload again and adds an unconfirmed `note_attachments` row. The 24 h cleanup
(`Attachments.cleanUp`, `NoteMaintenance.hourly`) already exists, so cleanup alone changes nothing;
matching on name and size could make two files share one upload key and lose one.

**Ruling: APPROVED, option A.** Conditions:
- Proto: only `string client_upload_id = 5;` on `CreateAttachmentUploadRequest`, regenerated with
  `just proto` (no hand edits); `buf breaking` passes.
- V17: a nullable column plus a partial unique index; no backfill, V1-V16 unchanged.
- Server: an empty id keeps today's behaviour; an id not matching `^[A-Za-z0-9_-]{1,64}$`, or a
  reused id with a different name, type or size, is `invalid_argument`. Reuse only for the same
  family, user and note while pending; handle the race in the same transaction; sign a fresh URL
  with the size (S11).
- UPLOAD_VALID, UNFINISHED_KEPT, the schedule, other apps and the lockfile do not change.
- Client: only `clientUploadId: current.id`, with a TS test; notes Android stays under +5%.
- Java tests: same id one row, different ids two, no id two, another user separate, bad id refused,
  stale rows still cleaned. Then verify, gate-check and a fresh-context verifier.

Owner follow-ups: a device run with storage down; older clients still leave rows for up to 24 h.

## E52 — F6/W19 seeded names stay Ukrainian for English users: delegated gate decision (landed locally, owner follow-ups)

AGENT DECISION, 2026-12-09, under E31, delegated decision agent, not the owner. Local master only.

Evidence: the `locale` claim is family's `user_settings.locale`, written only by `UpdateMySettings`
after an explicit language choice. Finance `caller()` and notes `HomeNotebook.ensure` read only the
claim and fall back to `uk`. ADR 0022 orders account setting, then device choice, then system
language; the servers see only the first.

**Ruling: APPROVED, option 2.** An optional `string locale` on `BootstrapHouseholdRequest`,
`ListNotebooksRequest` and `ListNoteChangesRequest`; the client sends the locale it resolved; the
server order is claim, then field, then `uk`.
- Not approved: saving the device language as the account locale (changes push and bot language
  for existing users, a product choice), and an English server fallback (contradicts ADR 0022).
- Conditions: additive only, `buf breaking` passes, stubs regenerated; the field goes through the
  same matcher, unknown counts as empty; no rename, backfill or data migration of seeded rows;
  nothing under `services/auth` or `libs/go/auth`; separate commits for proto, finance, notes,
  clients.
- Tests: finance claim wins, field used, fallback `uk`; notes home notebook "Home" from the field;
  a client test that the resolved locale is sent; the F6 device repro shows English names;
  a fresh-context contract reviewer passes.

Owner decides separately whether the device language should become the account locale for bots
and push.

## E53 — F6/W19 locale order: amends E52 (delegated gate decision, landed locally, owner follow-ups)

AGENT DECISION, 2026-12-09, under E31, delegated decision agent, not the owner. Local master only.
Amends E52.

Evidence: E52 assumed the `locale` claim is empty until the user picks a language. It is not: family
`settingsOf` returns `DefaultLocale` "uk" when the user has no settings row (and `toProtoSettings`
maps an empty locale to "uk"), and auth's `LocaleOf` puts that in every token. With "claim, then
field" a live probe still seeded "Дім, Їжа, …" and a "Дім" notebook for `locale: "en"`. The client
already tells a real choice from the default (`accountLocale` trusts the setting only when
`updatedAt` is set). notifications relies on the "uk" default.

**Ruling: APPROVED, option A.** On `BootstrapHousehold`, `ListNotebooks` and `ListNoteChanges`
only, the server order becomes field, then claim, then `uk`; an empty or unknown field counts as
absent. Not approved: making family report an empty locale (it changes every token and needs
notifications to supply its own default).
- No change under family, `services/auth`, `libs/go/auth`, notifications, bots or proto; no rename
  or backfill of seeded names.
- Every client caller sends what the provider would resolve: the account setting (only when
  `updatedAt` is set), then the saved device choice, then the system language. The notes
  background sync stops sending bare `deviceLocale()`.
- Tests: field beats claim, empty or unknown field falls back to the claim, nothing gives `uk`
  (finance and notes); a notes client test that an account choice of "uk" on an English device
  sends "uk"; the F6 and W19 repros show English names; a fresh-context reviewer passes.

Owner point, unchanged: whether the device language should become the account locale for push and
the bots.

## E54 — 0015 gated units g34, g36, g37, g40 and later: delegated gate decisions

AGENT DECISION, not the owner's. Local master only; nothing here permits a push (pushing master
deploys), a deploy, a non-local DB, a credential or a relaxed gate rule. Cites E31, E6 and E7.

- **g34 baseline: approved.** `000001_baseline.up.sql`, `embed.go`, `embed_test.go` and wiring in
  `cmd/server/main.go`. No `.down.sql` that drops anything (E7). A guarded DO block creates nothing
  when `flyway_schema_history` is at a clean V17, raises on any other Flyway state (V16, V18, a
  failed V17, tables without history), and does a full create on an empty DB. Local tests with
  `REQUIRE_INTEGRATION=1`: schema-only dump byte-equal before and after on a Flyway-built DB, row
  counts unchanged, idempotent rerun, empty DB equal to `internal/db/schema.sql`, the refusals,
  and two concurrent migrators serialising. A fresh verifier asks whether it can alter or lose
  data on a V17 DB. Production application only through g45.
- **g36 go.work: approved.** Only `use ./services/notes` and the `go.work.sum` delta; any version
  bump in another module stops the unit. check-go, lint-go, vuln without new ignores and
  graph-check must pass.
- **g37 integration: approved as one commit** with the justfile change and a `verify.yml` hunk
  that only adds the `NOTES_TEST_DATABASE_URL` env line (no credential) and `notes_it` to the
  CREATE DATABASE loop. The owner reviews the workflow hunk before any push.
- **g40 runtime config: approved in part.** Additive dev env in `docker-compose.services.yml`, using
  existing values and names only, `:9090` never published. Prod files get additive references to
  existing env names and secret keys only; `prod.template.yaml` stays unchanged. Never invent
  passwords, storage or NATS credentials, signing keys, DSNs, the age key, `ACME_EMAIL`, registry
  credentials or production hosts. A new prod key is owner work.
- **Later:** g41 (image switch) may be approved locally after g34, g35, g36, g39 and g40, in one
  commit, keeping `Dockerfile.jvm`, with an infra verifier; once it is on master the owner's next
  push is the production cutover, so the last Java-only sha must be recorded. g43 is local if an
  emulator is available. g44 runs only against a local copy the owner restores. g45 (cutover), g48
  (delete Java) and g53 (drop `flyway_schema_history`) are the owner's. g46 and g50 (removals) may
  be done locally only after the owner records `Status: held`.

Landed locally (g34, g37, g40): `gate-check-range f4887966..HEAD` STOPs on
`.github/workflows/verify.yml` (g37, covered by the E54 g37 bullet), and on
`docker-compose.services.yml` and `infra/docker-compose.prod.yml` (g40, covered by the E54 g40
bullet). g34 raised no STOP. Nothing was pushed. Owner review before any push: the verify.yml
hunk (one env line, `notes_it` in the loop) and the one prod line
`NOTES_LOG_LEVEL: ${LOG_LEVEL:-info}`. No new prod key was needed: Go reads the existing JDBC
`NOTES_DB_URL`, `NOTES_DB_USER` and `NOTES_DB_PASSWORD`. Left for g41: k8s `notes-config`
(ports, a notes migrate Job before any `NOTES_MIGRATE_MODE=verify`), the `:9090` container
port, probes and the scrape target.

**g41 landed locally (image switch), under the E54 "Later" bullet.** Last Java-only master sha:
`3c7951b17f8e4acff102d681260dcbfc06aa9b51` (`docs(backlog): close 0015 g33 g35`). The g41 commit
is the first whose notes image is Go; **the owner's next push of master is the production
cutover** (g45) and follows `docs/runbooks/notes-go-cutover.md`. One commit; `Dockerfile.jvm`
kept (`just check-java` now reads it); `deploy.yml` untouched; no new prod key or secret;
`infra/docker-compose.prod.yml` untouched. `gate-check` STOPs on `docker-compose.services.yml`
and the `infra/**` files below, all covered by this bullet. What changed:
- Image: `services/notes/Dockerfile` builds the Go server on distroless, with the health check
  in the image (`/server -healthcheck`, i.e. `/healthz` with a DB ping). Prod Compose has no
  notes health check of its own, so `deploy.sh` waits on the image's, and a rollback brings back
  the Spring image's `/actuator/health` check. `JAVA_TOOL_OPTIONS` stays in prod Compose for that
  rollback (Go ignores it).
- Health path decision: the deploy wait keeps `/healthz` (DB-dependent), not `/livez`. A release
  that cannot reach its database must roll back, and Spring's `/actuator/health` (what the JVM
  image checked) also included the DB. `/livez` is used only for k8s startup and liveness, so a
  database blip does not restart pods; k8s readiness and the k8s post-release smoke use `/readyz`.
- Dev Compose: health check `/server -healthcheck`, `depends_on: nats`.
- k8s: `notes-config` gains `NOTES_HTTP_PORT`, `NOTES_GRPC_PORT`, `NOTES_LOG_LEVEL`,
  `NOTES_MIGRATE_MODE=verify`, `GOMEMLIMIT`, `GOGC` and loses `JAVA_TOOL_OPTIONS`; a
  `notes-migrate` Job (with its network policy and postgres ingress) runs the baseline before the
  rollout; the Deployment gets the `:9090` port, `/livez` and `/readyz` probes and uid 65532;
  `notes-scrape` and the Alloy target move to `:9090/metrics`, and the alloy network policies
  move notes from the public-listener list to the internal-listener list. `rollout undo` restores
  the Spring pod template and its old generated ConfigMap.
- Metrics: Prometheus and both Alloy configs scrape `notes:9090/metrics`. The overview dashboard's
  two notes panels query `rpc_server_*{job="notes"}` and keep the JVM query as a second target;
  the `HighErrorRate`/`HighLatency` alerts already cover Go notes through their `rpc_server_*`
  half, and their JVM half stays until g50 (a removal E54 holds until `Status: held`).
- g42 against the Go image in Compose: parity 54/54 (53 against the stack plus
  `TestAttachmentsStorageOff` against a second, storage-less Go container on the same database);
  `notes.note.shared` and `notes.comment.added` consumed and acked by `services/notifications`;
  `family.member.removed` revokes access; Prometheus scrapes `notes:9090/metrics` and the 29 alert
  rules load and evaluate.
Owner review before the push: the whole g41 commit, especially the image health check, the k8s
`notes-migrate` Job and `NOTES_MIGRATE_MODE=verify`, and the scrape move (a rollback to
`3c7951b1` with the new scrape config shows `job="notes"` down until the config rolls back too).
g41 verifier (fresh context): `VERDICT: pass`, no blockers. Its one should-fix was fixed in the g41
commit: the push does not deliver the new scrape config (Compose `deploy.sh` ships no
observability files and k8s `deploy.sh` does not apply `infra/k8s/observability/`), so the
runbook's switch step now says to recreate Alloy from `<go-sha>` and run
`infra/k8s/monitoring.sh up`; otherwise `ServiceDown{job="notes"}` fires after the deploy mute.
Owner follow-ups, outside E54's g41 scope: the stale Spring comment over notes in
`infra/docker-compose.prod.yml`, and `GOMEMLIMIT`/`GOGC` for notes in prod Compose (k8s sets
`380MiB`/`50`).

## E55 — 0016 gated units and the behaviour differences the pins found: delegated gate decisions

AGENT DECISION, not the owner's. Local master only; nothing here permits a push (pushing master
deploys), a deploy, a non-local DB, a credential or a relaxed gate rule. Cites E6, E31, E43, E48
and E54.

- **s07 go.work: approved.** Only `use ./libs/go/service` and `use ./libs/go/seal` plus the sum
  delta; any version change in another module stops it.
- **s35 services/auth: owner.** E39 and E48 still await the owner's review of the same files.
- **s38 one Go Dockerfile: owner.** It touches `deploy.yml` and every image, and would change the
  reviewed notes cutover range (g41).
- **s39 CI: approved in part.** Only pinning the perf job's setup-node, pnpm action-setup and
  setup-go to the shas the other jobs use. Composite actions, `deploy.yml`, permissions and
  triggers are the owner's.
- **s40 check-integration: approved as one commit**: the recipe plus `<SERVICE>_TEST_DATABASE_URL`
  env lines and database names in `verify.yml`, no credential or new step.
- **s55 Metro resolver, s56 endpoint table: approved** with no dependency or lockfile change and
  no preset, babel, eslint, tsconfig or colour diff; notes must stay byte-equal or smaller.
- **s59 currency table: approved**; the lockfile diff may only be the `@fm/api` → `@fm/i18n`
  workspace link, with the same 19 entries.
- **Behaviour differences recorded by the s14–s17 pins**, kept as library options by default:
  1. Capture's public mux has no `RejectNUL`: a separate fix is approved after s27, ordering
     Recover, Observe, auth, RejectNUL, with a security verifier; the owner reviews it before a
     push.
  2. Empty token subjects are handled differently; recipes and notifications accept one because
     `pgconv.UUID("")` becomes NULL. Owner decision.
  3. Capture refuses any generation mismatch as PermissionDenied while the others refuse only a
     newer removal as FailedPrecondition. Owner decision (ADR 0018).
  4. The finance and recipes outboxes retry forever on unknown JSON fields and never dead-letter,
     so the backlog can grow without bound (s17 pin). Owner decision.
  5. Retry ladders differ per service. Owner decision; kept as options.

## E56 — 0016/s59 currency table via an `@fm/i18n/currency` subpath: delegated gate decision (amends E55)

AGENT DECISION, not the owner's. Local master only; nothing here permits a push, a deploy or a
relaxed gate rule. Cites E31 and E55.

- **Why:** money.ts cannot import the `@fm/i18n` root. The root index loads react-native and
  expo modules, so @fm/api's plain-Node tests fail, and the exports map blocks importing format.ts.
- **Approved:** the 19-entry table and `currencyDigits` move unchanged into a new
  `packages/i18n/src/currency.ts` with no imports, exported as `"./currency"`. format.ts imports
  it, and index.ts keeps re-exporting `currencyDigits`. money.ts imports `@fm/i18n/currency`.
- **Scope:** E55's file list plus `packages/i18n/src/currency.ts` and the exports line in
  `packages/i18n/package.json`. The lockfile still changes only by the @fm/api -> @fm/i18n link.
  No catalog edits (lane r-ts has s46).

## E57 — capture public mux refuses NUL, with the client fix that keeps the queue moving: delegated fix under E55 item 1 (landed locally, owner review required before push)

AGENT DECISION, 2026-12-09, lanes r-svc3 and cap-nul, not the owner. Local master only. Applies
E55 item 1; nothing here permits a push, a deploy or a relaxed gate rule. Supersedes the unlanded
E57 draft (b2dbbe46). **THE OWNER MUST REVIEW THESE COMMITS BEFORE ANY PUSH.**

To review, in order:
1. `fix(api): strip NUL from capture items and drop invalid_argument refusals`. The capture queue
   (`packages/api/src/captureQueue.ts`) removes U+0000 from every string field of a
   `CapturedNotification` (device_id, notification_key, package_name, title, text, and any string
   field added later) on enqueue and when a stored queue is loaded, so items already on a device
   get through. A batch refused as `invalid_argument` is split in halves until the refused item
   stands alone; that item is dropped and counted, as INVALID and NOT_ALLOWED results already
   were. Every other error keeps the existing retry. `flushCaptureQueue` returns the count and
   the dropped ids; `useCaptureQueue` exposes the running total as `dropped`.
2. `fix(api): persist capture items that carry a posted-at timestamp`. Found while testing:
   `Timestamp.seconds` is a bigint, so `JSON.stringify` threw on every enqueue with `posted_at`
   set. The finance uploader always sets it, so no drained native item reached the server. The
   store now writes bigints as strings and rebuilds `posted_at` on load.
3. `fix(finance): acknowledge natively the capture items the server refused for good`. The
   uploader acknowledges the dropped ids as well as accepted and duplicate ones, so a refused
   notification no longer sits at the head of the Android queue for 30 days and fills the
   100-item drain. The pin test was renamed; the refused case of the fake flow still acknowledges
   nothing, because the fake returns no dropped ids.
4. `fix(capture): refuse NUL in public rpc text after auth (0016/E55)`, cherry-picked from
   a93fad7a. It appends `rpc.RejectNUL()` to the public interceptors in
   `services/capture/cmd/server/main.go`, giving Recover, Observe, auth, RejectNUL (the order of
   every other public mux and of auth under E48), and changes the one s14 assertion in
   `services/capture/cmd/server/wiring_test.go` (`TestPinWiringPublicNULWithAToken`) from "a NUL
   reaches the handler" to "400 invalid_argument". The internal listener mounts no rpc.

Before: a signed-in request with a NUL in any string field reached the handler. After: 400
`invalid_argument`, "text must not contain the NUL character". A request with no token and a
NUL still answers 401 `unauthenticated`.

The stall the r-svc3 security verifier raised is fixed by items 1 and 3: the client never sends
a NUL, and if the server still refuses an item as `invalid_argument` it is dropped and the rest
of the batch and every later batch go through. A NUL in device_id, notification_key or a parsed
merchant used to stall the queue through a 500; stripping prevents that too, since the merchant
is parsed from the stripped text. Other notes from that verifier still stand:
- Observe now records `invalid_argument` and logs WARN "rpc failed" for those requests; only
  procedure, code and elapsed time are logged, no notification text.
- A signed-in non-member sending a NUL now gets 400 instead of 403; that reveals nothing beyond
  their own request.

Owner decisions left open: dropping a permanently refused notification deletes it from the phone
without a user-visible notice (only the `dropped` count records it); and a retryable failure of
one half of a split batch still stops the flush until the next retry, as before.

## E58 — 0011 d08 and d16, and the 0014 overlap: delegated gate decisions

AGENT DECISION, not the owner's. Local master only. Cites E31, E42, E43 and E55.

- **d08 apps/storybook: approved with conditions.** New dependencies only in
  `apps/storybook/package.json`. `@storybook/react-native` pinned exactly to a stable release
  supporting Storybook 11 and RN 0.88; if none exists, stop (owner). Bottom-sheet and slider are
  stable, exactly pinned, MIT and at least 14 days old. No new override, no hoist change, and no
  install scripts. The lockfile only adds packages. The five product apps' autolinking output and
  native libraries in their release APKs must be identical before and after, and the budgets must
  pass. Verified on the emulator only, not on a real device.
- **d16 pickers: approved now; it absorbs 0014/k11.** `@fm/ui/pickers`, with the colour picker on
  its own import. Values are `YYYY-MM-DD` plus an optional `HH:mm`, matching tasks.proto. The web
  picker is our own keyboard component, and uk weeks start on Monday.
  `@react-native-community/datetimepicker` stays at exactly 9.2.1, as an optional peer and dev
  dependency of `@fm/ui`; the lockfile only adds the importer link. TaskForm is not touched, and
  the 0014 backlog is not edited.
- **d32** may proceed after d16 and d21, with today's task fields only. Difficulty is left as a
  future optional prop. k05 and k14 are not built. This session is the only writer in
  `packages/ui/src/tasks/` while d32 runs.
- **d33** may proceed after d32 and d37 with no behaviour change; TaskForm uses the d16 fields,
  which covers 0014/k12's date and time swap. The Maestro tasks flows must pass.
- **d34** may proceed after d16 and d21. The BLE check cannot run on an emulator and is an owner
  follow-up.

## E59 — Viewers can fetch a photo removed before a note was shared: delegated decision (owner follow-ups)

AGENT DECISION, not the owner's. Local master only. Cites E31, E54 and brief 0015.

A fresh-context review in 0013/n31 found that a view-only member can list and download an image
that was removed from a note before it was shared with them. Production Java does the same, and the
parity suite pins it (TestImages). It stays within the shared note and family.

- **Deferred to a follow-up unit after the cutover holds (0015/g54).** Fixing it now would break
  "the parity suite decides" and change the g41 range the owner reviews for g45.
- **Rule for g54:** a view-only caller sees an image-origin attachment only while a current block
  references `attachment:<id>`; editors, owners and file attachments are unchanged. Images are
  told apart by origin (the image object path or an additive `kind` column), not by content type.
  Only TestImages changes; TestAttachments passes untouched. No notes.v1 change. A fresh security
  verifier checks list, URL, search and the realtime feed.

**Owner follow-ups:** confirm the product rule (viewers see only photos currently in the note),
and decide whether orphaned image objects are purged later.

## E60 — 0014 is taken over by this run: delegated decision

AGENT DECISION, not the owner's. Local master only. Cites E31, E55 and E58.

The session that planned 0014 is idle and has started no unit. 0016 s29–s31 and s54 wait on it,
so this run works 0014 under its existing gates.

- **gate:auto units run now** in parallel lanes: k01–k04 and k08 stay in one lane (contract then
  consumers); k05 and k14 in `@fm/ui`; k07 in `@fm/widgets`; k13 and k17 apart from the rest.
- **k11 and k12 are covered** by 0011 d16 and d33 (E58). They are closed with those shas once
  k06 has wired difficulty into the same TaskForm.
- **k10 and k19** get a fresh decision agent when they come up. **k16 and k20 stay the owner's.**
- Budgets, perf baseline and gate-check rules are unchanged. Nothing is pushed.

## E61 — 0016 s59 redone: delegated decision

AGENT DECISION, not the owner's. Local master only; nothing here permits a push, a deploy or a
relaxed gate rule. Cites E31, E55 and E56, and amends E56.

- **Approved: s59 lands without the `currencyDigits` re-export from the `@fm/i18n` root
  `index.ts`.** This replaces E56's "index.ts keeps re-exporting `currencyDigits`". `git grep` on
  master finds no import of it from the root; the only uses are inside `packages/i18n`.
  `@fm/i18n` is private, and callers use `@fm/i18n/currency`.
- **Why:** keeping the re-export grows finance Android by +27 B (E56-exact: +96/+177 B). With it
  removed, every app shrinks by 104–123 B and home is unchanged: equal or smaller for every app.
- **Lockfile STOP: approved** under E55 and E56. The `pnpm-lock.yaml` diff may only be the
  `@fm/api` -> `@fm/i18n` workspace link; any other lockfile change stops the unit.
- **Unchanged from E56:** the 19-entry table and `currencyDigits` move unchanged into
  `packages/i18n/src/currency.ts` with no imports, exported as `"./currency"`. No catalog edits.

## E62 — 0014 k10 and k19: delegated gate decisions

AGENT DECISION, not the owner's. Local master only; nothing is pushed. Cites E31, E54, E55, E58
and E60.

- **k10 Android checks: approved on the emulator only.** It starts once the current Android
  regression lane has released rec35; nothing else uses the emulator while it runs. Only
  `.maestro/flows/tasks/task-lifecycle.yaml` and `.maestro/flows/widgets/` may change: difficulty
  steps, and a TasksList flow that places the widget, resizes it through each shape in the brief
  and marks a task done. App, `@fm/ui` and `@fm/widgets` code stay as they are; a bug found becomes
  a new unit. `just test-android tasks` and `just test-android widgets` pass in en and uk, the
  other widgets' flows stay green, and screenshots of every shape in light and dark are kept for
  the owner. The commit message says "emulator only".
- **Owner follow-up for k10:** check the widget by eye on a physical device (resize handles, real
  DPI, dark mode). The brief's acceptance box stays open until then.
- **k19 CI: approved in part, only after k18 is done.** One commit: add
  `apps/tasks/desktop/src-tauri` to the desktop job's `Swatinem/rust-cache` `workspaces` in
  `verify.yml`, and a cargo entry for it in `.github/dependabot.yml` matching the notes entry. No new
  step, action, package, permission, trigger, timeout or secret; action shas unchanged; `deploy.yml`
  and composite actions untouched. `just check-desktop` passes for both shells.
- **Owner follow-up for k19:** review both hunks before any push. The gate-check STOP on
  `.github/**` is covered by this entry for that commit only.

## E63 — 0016 s54 bundle size: delegated decision

AGENT DECISION, not the owner's. Local master only. Nothing here permits a push, a deploy or a
relaxed gate rule. Cites E31, E55, E56 and E61.

- **Approved: s54 lands without the `@fm/api/account/sign-in` subpath** (worktree commit b4582db3,
  not cherry-picked). That variant grew finance, notes and recipes by about 160–170 B Android and
  124 B web, against E55's "notes byte-equal or smaller" and E61's "equal or smaller for every
  app". The landed s54 commits touch only `apps/tasks` and the dup-report baseline, so finance,
  notes, recipes and home are byte-equal by construction.
- **Tasks grows** by the shared code s54 adopts: about +7.9 KB Android and +3.1 KB web before the
  widget runtime move. Measured on master after landing: Android +2.03%, web +4.02% of the
  ad114794 baseline (limit +5%). No zero-growth variant exists without copying sign-in code.
- **Follow-up:** a sign-in subpath returns only as its own unit, and only if every app stays equal
  or smaller. **Owner follow-up:** tasks web has about 1% of its limit left.

## E64 — 0011 d39 and d40: delegated gate decisions

AGENT DECISION, not the owner's (the owner told this run to decide on its own). Local master
only; nothing is pushed. Cites E31, E58 and E62.

- **d39 closes as "emulator only"** on the 2026-12-10 rec35 regression
  (docs/regression/2026-12-10-android.md): tasks 6/6, finance 4/4, notes 4/4, recipes 9/9,
  widgets 5/5 in en and uk, 200% font and dark mode by hand. Since the APKs were built, only the
  k10 Maestro flows changed under apps/, packages/ui, packages/widgets and .maestro, and those ran
  green in the same final matrix. A6 and A7 are open as 0014/k22.
- **Owner follow-ups for d39 (the brief's box stays open):** TalkBack on one main flow per app, a
  physical-device pass, and the report's "Needs a physical device" list.
- **d40 approved, sequenced** after d39 and d45; nothing else runs on apps/ or packages/ui with it.
  It removes `packages/ui/src/text/deprecated.tsx` (Body, Muted, Title, Caption, Kicker), its exports
  and the Aliases story, moving every caller to the canonical Text API, and deletes
  `tools/ui-boundary/baseline/` and `tools/ui-stories/baseline.json` only once every count is 0 by
  fixing the code: tasks `app/_layout.tsx` and `app/(app)/_layout.tsx`, home `app/_layout.tsx`,
  recipes `app.config.js` colour from `@fm/theme`; real stories for the icons, Display, SegTabs and
  TextLink; Field's `className` documented or removed. No new ignore path, disable comment,
  exclusion or narrower rule; if one would be needed, stop and escalate to the owner. Tailwind
  `content` keeps `packages/ui`. Acceptance adds `just verify`, every bundle equal or smaller, and
  a fresh reviewer of the final rule set.
- **Stays the owner's:** any push, unblocking 0008/v19, and any later relaxing or re-baselining.

## E65 — 0011 d40: two visual deviations

AGENT DECISION, not the owner's (the owner told this run to decide on its own). Local master only
(ec909910..b8cf9b4a); nothing is pushed, and nothing here permits a push, a deploy or a relaxed
gate rule. Cites E31, E58, E62 and E64. d40 asked for "identical visual output"; two deviations
were checked against the code and both are ACCEPTED.

- **Caption and Kicker now use `tone="muted"` (30e5a2fc): ACCEPT.** In ec909910 both drew
  `t.neutral[600]` (#82796a), 3.61:1 on cream at 12px, which fails the Text story's accessibility
  check. Keeping it would need a failing tone or an a11y exemption, which E64 forbids. `muted` is
  neutral 700 (#645c50, 5.53:1). Dark mode is unchanged: the inverted ramp makes the old
  `neutral[600]` equal `mutedDark`. Touches 16 recipes kickers and 2 notes share captions. Body,
  Muted and Title map exactly; the new `kicker` variant keeps 12px, bold, upper case, 1.2 tracking.
- **Recipes adaptive icon background `#C4643C` → `organic.launcher` #c67139 (af743d9e): ACCEPT.**
  E64 asked for this colour to come from `@fm/theme`. No theme token equals `#C4643C`;
  `colors.launcher` is pinned in `packages/theme/src/tailwind.test.ts` as the icon artwork's
  terracotta, and the other four apps already use it. A recipes-only token would be a new theme
  surface d40 did not authorize.
- **Owner follow-ups:** look at the recipes launcher icon on a device; if #C4643C must stay exactly,
  that is a new theme-token unit, not a revert. Check the slightly darker light-mode kickers on
  recipes screens by eye. Any push of this range stays the owner's.

## E66 — owner decisions on every item waiting on the owner (2026-12-11)

OWNER DECISION: the owner picked these options in this session. Local master only; the owner
pushes. Approvals here cover the gate-check STOPs that each item needs.

- **0014/k16: system keyring.** The tasks desktop app keeps its refresh token in the OS keyring
  through one narrow Tauri command. Amend ADR 0009; fresh security review of the new capability.
- **0014/k20: separate subdomain.** New Caddy site on its own host variable with a strict CSP,
  static files only, and CORS_ALLOWED_ORIGINS gains that origin. The owner sets DNS and `.env`.
- **0011/d08: discard and redo.** WIP 08cbb78d is not landed. d08 is rebuilt from scratch in a
  new lane with a fresh security verifier on network calls and dependencies.
- **0016/s35: fresh security review, then s35.** A separate verifier reviews E39 and E48 first;
  only on PASS does s35 land, with a minimal diff (InTx and serve.Run/NewServer only).
- **0016/s38 and s39: both.** One Go Dockerfile with byte-identical binaries; composite setup
  actions; checkout and upload-artifact pinned to SHAs. The owner reviews before push.
- **0008/v19: migrate to NativeWind 5 / Tailwind 4 on the release candidate now**, last, after
  the other app lanes land. Every app compared against screenshots; amend ADR 0002.
- **0009/o16: not now.** Postponed.
- **0009 monitoring: same VPS, resized.** Prepare the observability stack on the production VPS
  and a wizard for the resize; o21 needs an external account (wizard); o14 still needs two weeks
  of production data; o22 follows.
- **0004 iOS (f06, n06, r06, f07, n07, t08, t09, c01, h01, g01): dropped.** Widgets stay Android
  only.
- **0015: fully migrate notes to Go now.** The apps are still on a dev version and the database
  does not matter, so g44 (restored production copy) and g45 (production cutover and hold) are
  waived. g46–g53 remove Java (CI job, check-java, Java codegen, the Spring tree, sdk/java, JVM
  graph discovery, JVM dashboards and alerts, docs) and drop flyway_schema_history.
- **0015/g54: now**, ahead of the Java removal, with a fresh security verifier (E59 rule).
- **0010 k17/k19: prepare a wizard** for provisioning k3s and the cutover; the owner runs it.
- **Credentials (0003 h1, h2; 0005 hk; 0013 n14): one wizard** that writes values straight into
  the owner's local `.env`; the agent never sees them.
- **0012/l24: agent review** of the Ukrainian text, applied directly; the owner reads the diff.
- **0005/hr2: keep synthetic fixtures** for now.
- **Push: the owner pushes.** Nothing is pushed by an agent.

## E67 — 0008/v19 blocked on the notes Android budget; owner chose to shrink notes first

OWNER DECISION. NativeWind 5.0.0-rc.2 / Tailwind 4.3.5 (branch worktree-agent-a18cf5b175e820bf1)
passes every check except perf: notes Android Hermes bytecode reaches +7.23% (limit +5%); the new
runtime adds about 150 KB to every Android app. Budgets and the baseline stay unchanged. A lane
first cuts at least 140 KB from notes Android without behaviour changes; v19 lands only when every
app is within +5%. If that is not reachable, the owner decides again.

## E68 — storybook is not a perf target

OWNER DECISION. apps/storybook (0011/d08) is a developer tool, not a product app. It is left out of
perf-check targets (tools/perf/apps.py, tools/affected/plan.mjs) with tests pinning the five
product apps. No baseline was recorded and no budget changed.

## E69 — speed-up batch: one CI line in verify.yml

AGENT DECISION, not the owner's. Local master only; nothing is pushed. Cites E31 and follows E62's
pattern for a CI-surface STOP. `just gate-check-range df686ba5..HEAD` STOPs only on
`.github/workflows/verify.yml`, caused entirely by f32f4d6e: one added step
`node --test tools/repo-graph/extract.test.mjs` after `extract.mjs --check` in the existing `graph`
job. No permissions, triggers, secrets, env, timeouts, action pins, other jobs, deploy.yml,
composite actions or dependabot.yml changed. The test is hermetic (Node built-ins, fixtures in
mkdtemp dirs, local git with throwaway identity, no network, no secrets), passes 7/7 locally and
only adds checking. **Approved for f32f4d6e only.** **Owner follow-up:** review the one-line hunk
before any push and confirm the first CI run of the `graph` job passes.
