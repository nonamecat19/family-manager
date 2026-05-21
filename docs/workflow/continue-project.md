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

## Project backlog inventory (2026-10-10)

Refresh this snapshot with `just backlog status <brief>` before acting. The CLI state is authoritative.

| Brief | State | Next action |
|---|---|---|
| 0001-close-the-gaps | 13/13 done | None |
| 0002-test-workflow | 1/1 done | Placeholder acceptance `echo hello` completed; no corresponding brief exists |
| 0003-tasks-app | 52 done, 6 blocked, no runnable units | Await u26/h3 review and credentials for h1/h2; t7 and p9 already have acceptance evidence |
| 0004-home-screen-widgets | 7 done, 33 todo, 7 blocked | d01 ADR/stack/index (`195df5d`) and u11 widget API actions (`881614f`) are committed; u01/u08 remain human gates |
| 0005-bank-notification-capture | 23 done, 1 doing, 18 todo, 6 blocked | h6 is integrated as `99acb64`; h3 is being corrected for concurrent terminal transitions and idempotent dismissal; capture consumer remains inactive until s6 wiring; keep infra, key, backup, and real-bank-data gates closed |
| 0006-architecture-audit | 8 done, 0 doing, 6 todo | a01 REST-vs-Connect notebook permission parity (`1394ca8`) passed fresh review; a03 cache isolation is committed as `8644d1a`; a05 and a07/a12 remain candidates; a04, a06, and a13 have human gates |
| 0007-performance-optimization | 3 done, 1 doing, 11 todo | p01 and p03 are complete; p04 recipe pagination is integrated as `65b2825`; p06 cache retention is underway; baseline is illustrative and later device measurements must run headlessly |

The `0002` backlog was a test placeholder (`echo hello`), not a product brief. Its stated acceptance is complete. Do not treat its completion as product work.

The widget audit identified u11 (`@fm/api` widget actions) and d01 (ADR/stack entry) as runnable
without the u01/u08/t00/r07 gates. Both are committed. The notes a01 HTTP comparison exposed REST
authorization divergences against Connect. The shared notebook permission checks and transport
parity tests are committed as `1394ca8` and passed fresh review; EDIT content updates remain
available while notebook moves require management rights.

The performance foundation p01 is committed as `45746de`. `just perf-smoke` and
`just perf-check baseline` pass. The checked-in baseline is illustrative; replace it with measured
data before using it to justify optimization or capacity decisions. No emulator window was opened;
all future device acceptance must use a headless/background AVD.

Recipe pagination p04 is integrated as `65b2825`. Its cursor tests cover filters, stable title ties,
and three batched list queries per page, including a 1,000-recipe stress fixture. The shared perf
baseline remains illustrative and is not recipe-specific latency evidence. Cache policy p06 is
being implemented and must cover both raw and session-prefixed query keys plus member-switch
client replacement. The `perf-check` CLI accepts only `baseline`; use focused API stress tests for
cache bounds and do not claim a separate measured cache profile.

The capture generic parser pr0 is committed as `0fa99f4`, retention worker h5 as `da9b138`,
transaction helper s5 as `816e7bf`, and session cache isolation a03 as `8644d1a`. Independent
verifiers passed these units. Parser fixtures cover Ukrainian and English amounts plus OTP,
promotion, and date negatives. The h1 handler and m1 member-removal cleanup are committed as
`0cb4ee8` and `293d038`, each with a fresh verifier pass. m1 uses a single transaction with family
and user scoping. Capture main wiring remains separate, so do not describe that consumer as active
until s6 is complete. Monobank, PrivatBank, PUMB, and Sense parsers are committed with synthetic
fixtures; the parser registry is `4ec0c84`. Capture API isolation a1 is `50bdb95`. Prefill
management h6 is integrated as `99acb64`; h3 is under review for SQL compare-and-set terminal
transitions and idempotent dismissal. Bank package IDs and recorded samples remain unverified
until human gate hr2.

The API cache isolation work a03 is committed as `8644d1a` and passed its independent review.
The package's 136 focused tests, lint, and typecheck passed; the full app TypeScript check in the
clean worker worktree reported unrelated application errors, so run `just check-ts` again against
the current shared Tasks app changes before final verification.

## Current continuation context (2026-10-10)

The active brief is `0003-tasks-app`. Read its live backlog state with `just backlog status 0003-tasks-app`; this run has recorded u26, t7, p9, and h3 as blocked at their gates, with h1/h2 blocked on credentials. t7 has a committed task-only Telegram E2E (`7dca87d`), and p9's full Maestro suite passed headlessly; both remain blocked in the backlog until u26 is approved and the run resumes.

The worktree contains broad pre-existing work across the tasks app, API package, tasks service, backlog, lockfile, graph, and app assets. Three PNG assets were staged before this run; preserve their staged state and do not include them in other commits. Two untracked ELF executables (`services/telegram/server`, `tools/release/release`) are present; do not delete or stage them until their origin is clear.

Local evidence from this continuation:

- Docker build contexts were several GB because generated Android and dependency trees were included. `.dockerignore` now excludes those trees and local secrets; the capture Dockerfile copies the workspace before `go work sync`. The `just tg-up` build then succeeded.
- If an existing Postgres volume predates the Tasks service, create only its missing local database with `docker exec fm-e2e-postgres-1 createdb -U admin -O admin tasks`; Tasks migration startup then initializes its schema. Local health checks passed for Tasks `:8088` and auth `:8081`.
- Node 24 is installed at `/home/nnc/.local/share/mise/installs/node/24.21.0/bin`; prepend it to PATH for pnpm/Turbo and Expo commands because the default Node 20 is too old.
- Telegram's task-only check passed after adding authorization to the `/remind` and `/digest` RPC requests. The broader `just test-telegram` run remains blocked by an existing finance migration that creates an index predicate using `NOW()`; PostgreSQL rejects that non-immutable expression. Keep that separate from the Tasks unit.
- p9 flow YAML and its second-family-member helper were statically checked. Runtime acceptance is `just build-apk-release emulator tasks`, `just install-apk-release tasks`, then `just test-android tasks`; the `rec35` AVD ran headless under process-hive as `tasks-android-emulator-rec35`. Do not open an emulator window; use a background/headless AVD if device acceptance is required.
- Headless acceptance completed: release APK build passed; `just test-android tasks` passed all four flows (smoke, register/family setup, two-member task lifecycle, birthday age). The first launch exposed the missing `@react-native-community/netinfo` native dependency in `apps/tasks`; it is now a direct app dependency and autolinks into the rebuilt APK. The flows use the family id in the owner's access token because `GetUserMembership` is intentionally internal-only; the second-member helper and selectors match the actual member emails.
- Do not open an emulator window. If a device check is required, use the already proven background/headless AVD flow (`just build-apk-release emulator tasks`, `just install-apk-release tasks`, `just test-android tasks`).
- `just verify` passed after these changes, including the Go, Java, TypeScript, and graph checks. `just gate-check-range ae5c7a24b17ef4b307fde9d1c1fe6a26752628b8..HEAD` still reports earlier STOP findings; E16 records the scope for human review.
- The production Compose config validates using `infra/.env.example`; an independent verifier returned `VERDICT: pass`. E15 in `ESCALATIONS.md` requests review of the local and production STOP-surface edits. No deployment or non-local database action is authorized.

## Active continuation (2026-10-10)

The latest continuation is working across 0005 and 0007. p04 is integrated as `65b2825`; h6 is
integrated as `99acb64`. h3 is in a fresh-review repair round for concurrent suggestion status
updates and retry-idempotent dismissal. p06 is implementing bounded cache retention, targeted
finance invalidation, and stress tests. Keep each worker in its isolated worktree, verify before
integration, and preserve the root Tasks/infra changes and three staged Tasks PNGs.

The root graph was refreshed after the p04 contract change and reports 863 nodes and 2,846 edges.
The latest broad `just verify` in the pagination worker reached the unrelated Tasks app typecheck
failure; rerun full verification after the active units finish and report any remaining Tasks
errors separately. No emulator window has been used; device checks may run only headlessly or in
the background.
