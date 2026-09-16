# Continue project work safely

Use this runbook to resume work across the repository's open backlog briefs. Read `docs/autonomy.md`, the relevant brief, and its backlog first. Follow `docs/workflow.md` and `docs/graph/graph.json` for scope and dependencies.

## 1. Preserve and inventory current work

```sh
git status --short
git diff --stat
node tools/backlog/backlog.mjs status 0003-tasks-app
```

Do not switch branches, reset, stash, clean, or discard existing edits. Treat every existing staged, unstaged, and untracked file as user-owned until its purpose is understood. Do not stage or commit unrelated files. If edits are already underway, continue those units first and reconcile the backlog only after their acceptance checks pass.

## 2. Scope each unit before editing

Run `just graph`, then `just impact <node>` for every node the next unit changes. Record the node, blast radius, file ownership, acceptance command, and any gate. The current 0003 continuation has these remaining units:

| Unit | Work | Gate / dependency | Acceptance |
|---|---|---|---|
| u26 | Local compose wiring for tasks service, database init, and Telegram settings | Human gate; inspect authorization before editing deploy surfaces | `just tg-up && curl -fsS http://localhost:8088/healthz` |
| t7 | Telegram tasks bot end-to-end coverage | After u26; owns `services/telegram/e2e/tasks_test.go` and `services/telegram/e2e/e2e_test.go` | `just tg-up && just test-telegram` |
| p9 | Tasks Android Maestro flow | After u26; owns `.maestro/flows/tasks/**` | `just install-apk-release tasks && just test-android tasks` |
| h1, h2 | Google OAuth and Telegram bot credentials | Human-only; never invent, read aloud, or commit credential values | Backlog acceptance checks |
| h3 | Production host and compose configuration | Human gate; infra changes require explicit gate handling | `docker compose -f infra/docker-compose.prod.yml config -q` |

Re-read backlog state at run time; this table is a starting point, not authority over the CLI. Do not implement a `gate: human` unit until its gate is cleared. Record unresolved human steps in `ESCALATIONS.md` and continue with independent unblocked units.

## 3. Finish in-progress units, then split independent work

Keep contract/codegen/consumer sequences with one owner. Once u26 is cleared and complete, t7 and p9 have disjoint file lists and may run in parallel, each in its own detached worktree. Spawn at most one implementer per unit, use the matching Go or Expo implementer, and tell each worker its exact writable files, acceptance command, and frozen paths. The coordinator owns backlog state, acceptance reruns, gate checks, cherry-picks, verification, and merge. Never let two workers edit the same file.

Before committing any unit, inspect its diff, run its acceptance command, run the applicable gate check, and update the backlog with the actual commit. Each worker runs `just check-affected <its base>` in its worktree. If the lane was cut from the current `master` and its commit cherry-picks cleanly, check it on `master` with `just check-affected <pre-pick master>` only, and do not run its checks again. Run the full checks again only when the lane was cut from an older `master`, or when the pick conflicts or needs a hand edit (see "Checking a lane, landing a batch" in `AGENTS.md`). Cap retries at three per unit and stop the line after two consecutive unit failures, as specified in `docs/autonomy.md`.

## 4. Verify and report

When all runnable units are done or blocked, run the full checks once for the batch: `just verify`, `just check-affected --all <base>`, `node tools/autonomy/gate-check.mjs --range <base>..HEAD`, and a fresh-context verifier with one sharp question. Do not push. Report completed and blocked units, acceptance and verification output, graph changes, remaining gates, and the next human action.

## Active continuation (2026-10-11)

Read each live backlog with `just backlog status <brief>` before choosing work. The CLI is the status source of truth; this runbook records continuation rules and recent evidence only.

The current wave completed capture units h2 (`08b5ed4`), a4 (`8406e03`), and a2 (`9cba5aa`). Unit a5 was already satisfied by the API barrel exports in `de5b328` and was marked done. a2 adds durable client confirmation state and makes Finance transaction creation plus its idempotency response atomic. A fresh reviewer confirmed retries after an ambiguous Finance response or failed Capture confirmation cannot create a duplicate transaction.

`just verify` passed after the API package test script enabled Node's TypeScript enum transform. It covered all Go race suites, Java tests, Turbo lint/typecheck/tests, and graph regeneration. API tests passed 158/158; the capture and finance handler race suites passed. The graph reports 863 nodes, 2,846 edges, and zero dropped edges.

Current continuation state:

- 0005 s6 is complete at `970366d`. It wires migrations, the sealed-data handler, public-only RPC listener, internal health/metrics listener, member-removal consumer, and retention loop. A retention query/adapter lists families with captured rows or tombstones. The worker error is delivered to the server error channel, and shutdown cancels/joins retention before closing the subscription, bus, or database pool. Race tests, vet, gate-check, and a fresh review passed.
- 0005 f1 is complete at `73d7476`. English/Ukrainian capture strings cover inbox, settings, history, notification access, Android sync, and prefill-rule management. Finance app lint/typecheck/test and fresh translation review passed under Node 22.
- 0005 n1 is complete at `2667dd1`. The Android listener filters before extracting content; queue titles/text are capped at 256/2,048 code points and encrypted with an Android Keystore key. Autolinking and an independent security review passed. Full Expo prebuild/Gradle is deferred because the already-dirty config plugin export breaks before native compilation; n3 owns the plugin repair and its acceptance reruns the native build. No emulator window was opened.
- 0005 n2 is implementing the JS/Kotlin bridge and may also update `expo-module.config.json` to register its module. It must preserve n1's prefs/queue API and n3's headless service boundary.
- 0005 f3 is implementing captured history in files disjoint from the n2 work.
- Historical note, superseded 2026-10-12: 0006 a12 had reached the E17 contract gate. E17 is now resolved by preserving the implicit scalar, and a12 is done; see the latest resume update below.
- 0007 p05 owns the task-history pagination sequence from proto through app screen. It is using an isolated worktree because the root Tasks screen and API files have user edits. The acceptance is proto-check, Go race handler tests, API tests, and `just perf-check tasks-list`.

The p05 acceptance command is currently inconsistent with the shared performance harness: `tools/perf/perf.py check` only accepts the illustrative `baseline` result, so it cannot run a task-list profile. Do not alias `tasks-list` to that baseline. Capture the exact failure and either complete the task-level checks separately or scope a proper measured workload result before marking performance acceptance complete.

0006 a05 has a read-only architecture audit. Current event publication is best-effort after commit, and membership projections accept delayed events without authoritative revisions. A durable outbox/revision design crosses multiple service migrations; scope it as one owner or a frozen foundation followed by disjoint service branches. Do not apply migrations outside a local database, and reconcile any gate change through the backlog rather than bypassing `gate-check`.

Continue selecting runnable units from the live backlog. Keep contract → codegen → consumers with one owner; parallelize only disjoint files. Inspect every diff, run unit acceptance and `just gate-check` before committing. Preserve existing dirty Tasks, infrastructure, backlog, lockfile, graph, executables, and the three staged Tasks PNGs. Never stage unrelated paths. Human-gated deploy surfaces, credentials, real-bank samples, and external database operations remain escalations.

Do not open an emulator window. Device checks may use a background/headless AVD. The full repository verifier itself does not launch an emulator.

## Resume update (2026-10-11, after capture uploader and Finance profiling)

Historical snapshot (2026-10-11). Later resume updates below supersede its in-progress status and verification results. Always confirm against `just backlog status <brief>` before resuming.

Committed on local `master`, with no push:

- 0007 p05 Tasks pagination: `2958eba`. API tests (158/158), Tasks lint/typecheck, and Go task handler race tests passed. The named `just perf-check tasks-list` was unsupported; deterministic page-query/cursor tests are the evidence, not a workload latency claim.
- 0005 f2 headless capture uploader: `ed1d53b`. Native queue entries are acknowledged only for explicit ACCEPTED/DUPLICATE responses. The RPC client is pinned to the exact token whose subject was checked against the captured owner. Finance lint/typecheck and the explicit privacy/token-binding fixture passed; fresh review passed. No emulator window was opened.
- 0005 f4 capture settings: `1a6bead`. `CaptureSettings.configured` distinguishes no saved row from a deliberately empty allow-list. Android save mirrors server settings to the native listener; a missing bridge throws and the screen remains retryable. Saves and edits stay disabled until both server and native updates finish. Prefill rules support list, confirmed delete/clear, and captured-history navigation. Buf lint, capture handler tests, Finance lint/typecheck, graph check, and fresh review passed. Historical note: the E17 proto-check block was resolved on 2026-10-12 by preserving implicit scalar presence.
- 0007 p07 Finance aggregate profiling: `c28ae48`. `services/finance/internal/perftest` seeds representative data in a disposable local `postgres:16-alpine` container with `--network none`, verifies viewer-owned private rows, records full EXPLAIN plans, and compares read, write, and index storage costs. The candidate index improved selected reads but caused about 16% slower writes and 45.1 MiB extra index storage, so no production index was added. Race tests and the runner passed; a fresh reviewer passed. The acceptance now runs `go test -race ./internal/...` and `go run ./internal/perftest`.
- Graph provenance refresh: `0af47f1`; graph has 863 nodes, 2,847 edges, zero dropped edges, and `node tools/repo-graph/extract.mjs --check` passes.

Current 0005 capture state: f2/f4 are done. e1 is blocked on the human-gated local runtime unit `rt`; g1 is blocked on e1 and E16's open full-range review. The latest 0005 range check still reports the same 17 pre-existing STOP findings; this continuation adds no new STOP finding. Existing human gates for local seal key/runtime, retention review, production deploy, recorded notifications, and backup encryption remain in the live backlog/escalations.

Historical 0007 performance snapshot (2026-10-11): p07 was done; p02/p15 were human-gated; p08 waited on p02; p09-p11 lacked measured workload baselines; p12 was blocked by E17; p13-p14 were blocked by existing edits. Re-read the live backlog before resuming. E17 is resolved and 0006/a12 is done.

The 0007 range gate from its base (`7dca87d..HEAD`) passes. The older 0005 run range reports 17 STOP findings already tracked in E16/E15, including CI/deploy, runtime topology, infra, and migration surfaces. E14 authorization covers only the scoped Tasks push-token constraint migration; E15 remains open for the tasks runtime/deploy review. Do not interpret a unit-specific approval as approval for the whole range, and do not push or deploy.

Historical verification snapshot (2026-10-11): Go passed, Java had five Notes integration failures, and TypeScript had a Notes offline-queue failure. These were resolved in the later A12 work: the full Notes Gradle suite passed, Node 22 `just check-ts` passed 37/37 tasks, and a subsequent `just verify` completed its Go, Java, TypeScript, and graph stages. No emulator UI was opened.

## Resume update (2026-10-11, A05 durable events)

Historical snapshot; the later A05 resume updates below supersede this section's pending implementation status.

The live `just backlog status` shows no runnable units in 0003, 0004, 0005, or 0007; their remaining items are human-gated or depend on those gates. 0006/a05 is the active runnable unit.

- `55b0452` adds `events.Bus.PublishWithID`, preserving request IDs and using JetStream `Nats-Msg-Id` for stable delivery deduplication. `go test ./...` in `libs/go/events` passed.
- `c6e68ea` adds the Recipes transactional outbox and relay. Recipes `go test ./...` and workspace `just check-go` passed in its isolated worktree; a fresh verifier passed. The relay retains failed rows, retries without discarding exhausted events, and keeps the earliest unpublished event per family at the head. No live Postgres/NATS integration was run because Compose services were stopped.
- `7da2565` adds per-member revisions to family join/remove events and revision tombstones in Finance and Notifications projections. `just proto`, both sqlc generators, `just proto-check`, `just check-go`, Finance projection race tests, and Notifications notify/dbtest race tests passed in its isolated worktree. A fresh verifier confirmed the projections reject stale revisions and retain tombstones, but failed the end-to-end check because current Family publishers still emit revision zero. The in-progress Family outbox slice must allocate and publish positive revisions before this slice can be accepted. This commit is not integrated into the root worktree yet because Finance already has staged and unstaged idempotency edits; merge only after preserving those exact edits.
- Family outbox work is running from the revision commit. Finance producer outbox work remains to be done after its existing dirty handler/sqlc changes are reconciled. Capture and Tasks cleanup consumers still need an explicit stale-removal policy review before A05 can be marked complete.
- Root graph currently reports 866 nodes, 2,851 edges, and zero dropped edges after the Recipes outbox refresh. Regenerate again after the remaining A05 migrations and contract outputs are integrated.

Continue with one owner for each service transaction/outbox slice. Keep the existing Notes E17 gate untouched. No emulator window is needed for A05.

## Resume update (2026-10-11, Family outbox gate and stale cleanup)

Historical snapshot; the 2026-10-12 update below supersedes its gate and implementation status.

The Family outbox implementation is present as an unstaged local change under `services/family/`; it passed `just sqlc family`, focused Family tests, workspace `just check-go`, `git diff --check`, and graph extraction/check in its isolated worktree. No live database migration or NATS outage test was run. `just gate-check` stopped on the down migration's `DROP TABLE`, so E18 was added to `ESCALATIONS.md` and 0006/a05 was marked blocked with the backlog CLI. The changes remain uncommitted pending scoped human review of the migration pair.

A read-only consumer inventory found a broader correctness condition for the “order-safe” claim. Capture and Tasks both trust the family id in JWT claims for member-scoped writes, while their removal consumers delete by `(family_id,user_id)`. A delayed removal can therefore delete rows written after rejoin, even if events carry revisions. Safe cleanup needs a durable membership generation that survives removal, generation-tagged writes in both services, and cleanup limited to the removed generation. `GetUserMembership` currently returns no generation; an RPC read alone also leaves a read/cleanup race. Keep this as required A05 scope or create a follow-up before marking the consumer-order work complete.

The live backlog shows no other runnable automatic units: 0003/0005/0007 have only blocked or human-gated work; 0004's next dependency requires its human gate; 0006's remaining independent work is also human-gated, and a07 depends on blocked a05. No emulator window was used.

## Resume update (2026-10-11, A05 Finance outbox and projection integration)

Historical snapshot; the 2026-10-12 update below supersedes its commit approvals, test status, and graph count. Recheck the live backlog and approvals before continuing.

- Family outbox, Family revision contract, Auth generation claim, and Capture/Tasks generation-safe writes are committed locally in `f3521c3`; Tasks consumer transaction wiring is `6f6670c`. E18-E20 record scoped approvals. No migrations have been applied.
- Finance now has a forward-only transactional outbox (`000005_event_outbox.up.sql`), relay with stable JetStream IDs/retry/ack persistence, transaction-bound enqueue for all handler and scheduled producers, and a revision-ordered member projection (`000006_member_revisions.up.sql`). The latter migration follows the outbox version. Notifications has a revision-ordered projection and forward-only migration (`000004_user_family_revisions.up.sql`). SQLC is regenerated.
- Finance and Notifications migrations are reviewed but unapproved for commit: see E21 and E22 in `ESCALATIONS.md`. Do not apply them to any database. Finance code overlaps dirty A06/idempotency handler and generated files; preserve their staged and unstaged layers. Do not stage unrelated files.
- Acceptance evidence: workspace `just check-go`, Finance `go test -race ./...`, Notifications `go test ./...`, focused Finance handler/outbox/projection tests, `just sqlc finance`, `just sqlc notifications`, `git diff --check`, graph check, and two independent A05 reviewers passed. Finance worker tests should cover stable-ID delivery, publish failure, and unavailable broker before resolving the approval gates. No live Postgres/NATS migration or failure integration ran.
- `just verify` passed Go and stopped at five existing Notes Java failures (3 `LegacyNoteAccessIT`, 2 `NotesRpcServiceIT`). Node 22 `just check-ts` passed 29/37 Turbo tasks and failed at the dirty Notes offline-queue test (`QueueOwnerError` masked `storage unavailable`); dependent TypeScript tasks did not run. `just proto-check` remains blocked only by Notes E17.
- `just graph` reports 880 nodes, 2,878 edges, zero dropped edges; `node tools/repo-graph/extract.mjs --check` passes. Commit the refreshed graph with the reviewed A05 slice after migration approvals, then rerun graph extraction so provenance records the resulting commit.
- Current backlog audit: 0006/a05 is the only runnable unit. 0003, 0004, 0005, and 0007 have no runnable units; their remaining work is human-gated or dependency-blocked. Do not open an emulator window; background/headless device checks remain available if a newly unblocked unit requires them.

## Resume update (2026-10-12)

The earlier E17 and A05 notes above are superseded by this update and the current `ESCALATIONS.md` decisions.

- E17 is resolved with the implicit `int64 expected_version` preserved. The Notes editor sends the current version; API input requires it; the service compares equality while omission remains zero for old clients. `just proto`, `just proto-check`, Notes `./gradlew --no-daemon test`, and Node 22 `just check-ts` passed. The offline queue now hydrates on a cold-start mutation before owner enforcement. Backlog 0006/a12 is done.
- E21 authorizes committing the two Finance migrations and A05 implementation only; it does not authorize applying them. E22's Notifications slice is committed as `3296bb8`. A fresh Finance scope review passed. When Git metadata is writable, build a temporary index from `HEAD`, then add only these paths from the current working tree: `services/finance/cmd/server/main.go`; `db/{members.sql.go,models.go,querier.go,outbox.sql.go}`; `internal/db/queries/{members.sql,outbox.sql}`; `internal/db/migrations/{000005_event_outbox.up.sql,000006_member_revisions.up.sql}`; `internal/outbox/**`; `internal/handler/{accounts.go,budgets.go,convert.go,fake_test.go,handler.go,handler_test.go,installments.go,recurring.go,subscriptions.go,templates.go,transactions.go}`; and `internal/projection/{members.go,members_test.go}`. Exclude `services/finance/Dockerfile`. These are the reviewed A05 paths; do not use the real index for the A05 commit.
- The temporary-index setup stopped before staging because `.git/index.lock` was unavailable under this session's read-only Git metadata mount. No Finance commit was made; the real index remains untouched. The current Finance migrations are untracked and unapplied. Before retrying, capture `git diff --cached --name-status` and `git status --short`; then commit via the temporary index only. Afterward regenerate the graph and commit its two files separately with another temporary index. No database migration was applied.
- The current `just verify` run completed Go, Java, TypeScript (37/37 Turbo tasks), and graph stages; `just proto-check`, Notes Gradle tests, `node tools/repo-graph/extract.mjs --check`, and `git diff --check` passed. Re-run scoped Finance tests and workspace checks as part of the actual commit attempt, then rerun `just graph` and the graph check after commit. No emulator window is needed.
- After A05, inspect the live backlog for the next runnable work. The remaining 0006 units include human gates (`a04`, `a06`, `a13`) and `a07` depends on A05. Do not infer approval for A06 from the earlier A05 approval.

### A07 preparation (read-only, 2026-10-12)

A07 is not runnable until A05 is completed. Its concrete race is that `LeaveFamily` checks `CountAdmins` before opening its transaction, so concurrent departures can each observe two admins and leave zero. `RemoveMember` currently has no last-admin invariant. A fresh Family review recommends serializing both operations on the stable family row inside the transaction, then re-reading memberships and counting admins before removal; keep deletion and A05 outbox enqueue in that same transaction. Candidate files are `services/family/internal/handler/handler.go`, `services/family/internal/db/queries/family.sql`, generated `services/family/db/`, and handler/Postgres concurrency tests. `just impact service:family` reports 271 nodes. Backlog acceptance says `just check-go`; the unit notes also require a real concurrent Postgres regression, which fake-backed tests cannot prove. No A07 files were changed and no migration is currently indicated.
