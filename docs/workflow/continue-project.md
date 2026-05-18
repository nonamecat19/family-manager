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

Before committing any unit, inspect its diff, run its acceptance command, run the applicable gate check, and update the backlog with the actual commit. Cap retries at three per unit and stop the line after two consecutive unit failures, as specified in `docs/autonomy.md`.

## 4. Verify and report

When all runnable units are done or blocked, run `just verify`, `node tools/autonomy/gate-check.mjs --range <base>..HEAD`, and a fresh-context verifier with one sharp question. Do not push. Report completed and blocked units, acceptance and verification output, graph changes, remaining gates, and the next human action.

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
- 0006 a12 reached a contract gate. `just proto-check` rejects changing `expected_version` from implicit to explicit presence, and existing Connect/legacy callers omit the field. The unit is blocked in the backlog and recorded in E17; its isolated partial work is not approved for integration.
- 0007 p05 owns the task-history pagination sequence from proto through app screen. It is using an isolated worktree because the root Tasks screen and API files have user edits. The acceptance is proto-check, Go race handler tests, API tests, and `just perf-check tasks-list`.

The p05 acceptance command is currently inconsistent with the shared performance harness: `tools/perf/perf.py check` only accepts the illustrative `baseline` result, so it cannot run a task-list profile. Do not alias `tasks-list` to that baseline. Capture the exact failure and either complete the task-level checks separately or scope a proper measured workload result before marking performance acceptance complete.

0006 a05 has a read-only architecture audit. Current event publication is best-effort after commit, and membership projections accept delayed events without authoritative revisions. A durable outbox/revision design crosses multiple service migrations; scope it as one owner or a frozen foundation followed by disjoint service branches. Do not apply migrations outside a local database, and reconcile any gate change through the backlog rather than bypassing `gate-check`.

Continue selecting runnable units from the live backlog. Keep contract → codegen → consumers with one owner; parallelize only disjoint files. Inspect every diff, run unit acceptance and `just gate-check` before committing. Preserve existing dirty Tasks, infrastructure, backlog, lockfile, graph, executables, and the three staged Tasks PNGs. Never stage unrelated paths. Human-gated deploy surfaces, credentials, real-bank samples, and external database operations remain escalations.

Do not open an emulator window. Device checks may use a background/headless AVD. The full repository verifier itself does not launch an emulator.

## Resume update (2026-10-11, after capture uploader and Finance profiling)

This section supersedes earlier in-progress status lines above; always confirm against `just backlog status <brief>` before resuming.

Committed on local `master`, with no push:

- 0007 p05 Tasks pagination: `2958eba`. API tests (158/158), Tasks lint/typecheck, and Go task handler race tests passed. The named `just perf-check tasks-list` was unsupported; deterministic page-query/cursor tests are the evidence, not a workload latency claim.
- 0005 f2 headless capture uploader: `ed1d53b`. Native queue entries are acknowledged only for explicit ACCEPTED/DUPLICATE responses. The RPC client is pinned to the exact token whose subject was checked against the captured owner. Finance lint/typecheck and the explicit privacy/token-binding fixture passed; fresh review passed. No emulator window was opened.
- 0005 f4 capture settings: `1a6bead`. `CaptureSettings.configured` distinguishes no saved row from a deliberately empty allow-list. Android save mirrors server settings to the native listener; a missing bridge throws and the screen remains retryable. Saves and edits stay disabled until both server and native updates finish. Prefill rules support list, confirmed delete/clear, and captured-history navigation. Buf lint, capture handler tests, Finance lint/typecheck, graph check, and fresh review passed. `just proto-check` remains blocked by Notes E17 (`expected_version` explicit-presence change).
- 0007 p07 Finance aggregate profiling: `c28ae48`. `services/finance/internal/perftest` seeds representative data in a disposable local `postgres:16-alpine` container with `--network none`, verifies viewer-owned private rows, records full EXPLAIN plans, and compares read, write, and index storage costs. The candidate index improved selected reads but caused about 16% slower writes and 45.1 MiB extra index storage, so no production index was added. Race tests and the runner passed; a fresh reviewer passed. The acceptance now runs `go test -race ./internal/...` and `go run ./internal/perftest`.
- Graph provenance refresh: `0af47f1`; graph has 863 nodes, 2,847 edges, zero dropped edges, and `node tools/repo-graph/extract.mjs --check` passes.

Current 0005 capture state: f2/f4 are done. e1 is blocked on the human-gated local runtime unit `rt`; g1 is blocked on e1 and E16's open full-range review. The latest 0005 range check still reports the same 17 pre-existing STOP findings; this continuation adds no new STOP finding. Existing human gates for local seal key/runtime, retention review, production deploy, recorded notifications, and backup encryption remain in the live backlog/escalations.

Current 0007 performance state: p07 is done; the backlog records 6 done and 9 blocked with no runnable units. p02/p15 are human-gated; p08 waits on p02. p09 (Recipes), p10 (Tasks), and p11 (Finance app) are blocked because the shared performance CLI accepts only `baseline`, while their app-specific cold-start/list/chart checks have no device profile or measured baseline. Their typechecks and release exports passed; single export sizes alone did not justify changes. The current dirty Tasks tree typechecked and exported an Android HBC bundle of 5.3 MB, but that is only one build with no Tasks baseline. No Android device or emulator binary was available. p12 is blocked by Notes E17 and dirty Notes changes; p13 by existing Dockerfile/infra edits; p14 by the dirty `justfile` and the Notes test failure. Do not substitute the illustrative shared baseline for app measurements.

The 0007 range gate from its base (`7dca87d..HEAD`) passes. The older 0005 run range reports 17 STOP findings already tracked in E16/E15, including CI/deploy, runtime topology, infra, and migration surfaces. E14 authorization covers only the scoped Tasks push-token constraint migration; E15 remains open for the tasks runtime/deploy review. Do not interpret a unit-specific approval as approval for the whole range, and do not push or deploy.

Verification on this continuation: Go race suites passed in `just verify`. Java stopped the verifier with 5 failing Notes access/RPC integration tests out of 123. `PATH=/home/nnc/.nvm/versions/node/v22.23.3/bin:$PATH just check-ts` failed only at the Notes offline-queue test: it expected `storage unavailable` but received `QueueOwnerError: capture queue is owned by nobody, not user-alice`; 30 of 37 Turbo tasks passed. These failures are in dirty Notes work outside the committed capture and Finance profiler paths; preserve those edits and resolve them with their owner before claiming a green full verify. Finance's focused lint/typecheck/test, capture handler test, profiler acceptance, and graph check passed. No emulator UI was opened.

## Resume update (2026-10-11, A05 durable events)

The live `just backlog status` shows no runnable units in 0003, 0004, 0005, or 0007; their remaining items are human-gated or depend on those gates. 0006/a05 is the active runnable unit.

- `55b0452` adds `events.Bus.PublishWithID`, preserving request IDs and using JetStream `Nats-Msg-Id` for stable delivery deduplication. `go test ./...` in `libs/go/events` passed.
- `c6e68ea` adds the Recipes transactional outbox and relay. Recipes `go test ./...` and workspace `just check-go` passed in its isolated worktree; a fresh verifier passed. The relay retains failed rows, retries without discarding exhausted events, and keeps the earliest unpublished event per family at the head. No live Postgres/NATS integration was run because Compose services were stopped.
- `7da2565` adds per-member revisions to family join/remove events and revision tombstones in Finance and Notifications projections. `just proto`, both sqlc generators, `just proto-check`, `just check-go`, Finance projection race tests, and Notifications notify/dbtest race tests passed in its isolated worktree. A fresh verifier confirmed the projections reject stale revisions and retain tombstones, but failed the end-to-end check because current Family publishers still emit revision zero. The in-progress Family outbox slice must allocate and publish positive revisions before this slice can be accepted. This commit is not integrated into the root worktree yet because Finance already has staged and unstaged idempotency edits; merge only after preserving those exact edits.
- Family outbox work is running from the revision commit. Finance producer outbox work remains to be done after its existing dirty handler/sqlc changes are reconciled. Capture and Tasks cleanup consumers still need an explicit stale-removal policy review before A05 can be marked complete.
- Root graph currently reports 866 nodes, 2,851 edges, and zero dropped edges after the Recipes outbox refresh. Regenerate again after the remaining A05 migrations and contract outputs are integrated.

Continue with one owner for each service transaction/outbox slice. Keep the existing Notes E17 gate untouched. No emulator window is needed for A05.
