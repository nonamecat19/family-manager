# 0016 — Shared libraries: one copy of everything the services and apps repeat

## Goal
The owner's words: "many things that are used many times must be in libraries". After this brief, code that services or apps copy from each other lives once, in `libs/go/*` or `packages/*`, and each service or app keeps only what is its own. This covers server start-up and shutdown, env config, transactions, the caller and membership check, the event outbox relay, sealed secrets, test fixtures, the session bootstrap, the sign-in and family screens' logic, widget runtimes, the Metro resolver and the endpoint table. The Go notes service from 0015 uses the same libraries as the other eight.

Nothing changes for users or on the wire. Each unit keeps behaviour as it is and proves it with existing tests plus characterization tests written before the move. Performance budgets stay the same or improve, and `just ui-boundary` baselines only go down.

## What exists
Measured on `7ec162be` with `jscpd@4` (min 8 lines, sqlc and protobuf output excluded), grep and `just impact`. Go: 170 exact clones, 3,003 duplicated lines (3.9%). TypeScript: 108 clones, 2,472 lines (2.9%). jscpd only finds copy-paste. The larger cost is the same logic written slightly differently in each service, which the counts below cover.

| # | what is repeated | copies | where | lines | risk |
|---|---|---|---|---|---|
| 1 | `cmd/server/main.go` start-up: two listeners, `newServer`, `h1AndUnencryptedH2`, `-healthcheck` `probe`, signal context, drain then shutdown, bus connect and `EnsureStreamEventually` | 9 mains, helpers in 8 | every service | 2,215 in mains; jscpd 765 | medium: shutdown order and request limits (64 KiB to 16 MiB) differ |
| 2 | env config with viper: `DATABASE_URL`, `DB_MAX_CONNS`, `MIGRATE_MODE`, ports, `NATS_URL`, `JWKS_URL`, `ISSUER`, `AUDIENCE`, `LOG_*`, `CORS_ALLOWED_ORIGINS` | 9 `config.go`; 7 identical `cors_test.go` | every service | 1,218 + 241 | low: env names, defaults and error text are public |
| 3 | `store.InTx` / `Pool.Queries` | 7, byte-identical apart from the import (family uses ReadCommitted) | auth, capture, family, finance, notifications, recipes, tasks | 239 | low |
| 4 | caller from claims: subject, `no_family`, UUID parsing | 6 | finance, tasks, recipes, notes, capture, notifications | ~30 each | medium: codes differ (finance `Unauthenticated`, notes `FailedPrecondition`) |
| 5 | stale-membership check `revision.Removed && revision.Revision > claims.MembershipGeneration` → `membership_stale` | 4 | finance, recipes, notifications, notes (`membership.Ended`) | ~12 each | high: access control |
| 6 | member-revision projection: subscribe `family.member.joined`/`removed` in pairs, decode, validate, `ApplyMemberRevision` | 3 (+2 generation variants) | recipes 94, finance 178, notes 424; capture 158, tasks 223 | 696 (+381) | high: revocation |
| 7 | event outbox relay: claim with lease, publish with id, `retryDelay` 1 s→5 min, dead-letter after 5 poison attempts, lenient decode, worker metrics | 3, the 4th coming in 0015/g20 | family 192, finance 214, recipes 166, notes | 572; jscpd 69 | high: at-least-once delivery |
| 8 | Postgres test fixture: read `*_TEST_DATABASE_URL`, skip or `REQUIRE_INTEGRATION`, connect, migrate | 7 helpers, 13 files | capture, family, finance, notes ×3, tasks | ~20 each | low; `check-integration` runs only 4 of the 7 services |
| 9 | reason test helpers `wantReason` / `withClaims` | 6 / 5 | handler tests | ~10 each | low |
| 10 | handler error helpers `invalid`, `reject`, `notFound`, `internal`; notes redeclares 5 `rpc` reasons | 5 / 2 / 2 / 6 | handlers | small | low: messages are in response bodies |
| 11 | AES-GCM sealed box with versioned AAD | 2 identical (+1 other format) | capture, tasks (telegram's format differs) | 71 identical + tests 43 | high: data at rest (ADR 0018) |
| 12 | Telegram Bot API fake in tests | 2 | telegram `bot/fake_test.go`, `bots/tasks/tasks_test.go` | 264 | low |
| 13 | Go `Dockerfile`, identical apart from the service name | 8 | services/* | 184 | gated: deploy |
| 14 | CI toolchain setup: `setup-go` ×8, pnpm+node ×3; the perf job uses unpinned `@v6/@v4/@v7` | 5 workflows | `.github/workflows` | ~60 | gated: CI |
| A | sign-in screen: state, submit, register then login, error with reference, Telegram button | 4 | finance, notes, recipes, tasks `(auth)/login.tsx` | 594; jscpd 648 | medium |
| B | root `_layout`: `refreshClient`, `refresh`, `revoke`, the anonymous/authenticated redirect in `ApiGate`, push and widget sync | 4 | finance, notes, recipes, tasks | 587; jscpd 301 | high: session handling (E50, k16) |
| C | family gate in `(app)/_layout`: `FailedPrecondition` → create household, otherwise error with reference and retry | 4 | finance, notes, recipes, tasks | ~40 each; jscpd 91 | low |
| D | onboarding: create family → `refreshNow` → invalidate → `/(app)` | 4 | same | 583; jscpd 222 | medium |
| E | connected accounts and device approval, including the `approveDeviceError` code-to-text map | 3 + 3 | finance, notes, recipes | 520; jscpd 235 | low |
| F | `app.config.js` `ENDPOINTS` table, env validation, `EXPO_PUBLIC_*_URL` overrides | 4 | finance, notes, recipes, tasks | 423; jscpd 97 | medium: a wrong URL sends traffic to the wrong backend |
| G | `Constants.expoConfig?.extra as {…}` casts | 18 sites | 4 apps | — | low |
| H | widget `runtime.ts` (controller with `refreshAccess`) and `taskHandler.ts` | 3 identical + 4 | finance, recipes, tasks; notes | 87 + 107 | low |
| I | slim Metro resolver (client-only Connect and protobuf barrels): only notes has it | 1 of 5 | `apps/notes/metro` | 65 + shims + test | upside: notes −2.7 pp Android, −4 pp web |
| J | currency minor-unit table | 2 | `@fm/api` `money.ts`, `@fm/i18n` `format.ts` | 23 | low |
| K | identical strings in ≥3 app catalogs | 11 keys | common, auth, onboarding, titles, widgets | — | low |

Already shared, and not reopened here: `rpc.Recover`/`Observe`/`RejectNUL`/`Internal`, `database.Connect`/`RunMigrations`/`RegisterProbes`, `pgconv`, `events.SubscribeEventually`, `createAppI18n`, `useScreenTitle` route tables, the Maestro `register`/`open-signed-out`/`no-errors` subflows, and the `@fm/config` cleartext plugin and `@fm/widgets` plugin. Each Expo config plugin exists once.

Blast radius from `just impact` (direct dependents): `golib:rpc` and `golib:database` have 9 services, `golib:auth` 8, `golib:events` 7, `golib:logger` 12, `golib:storage` 1. The transitive radius is 345 because every node reaches the SDK. `pkg:@fm/config` has 12 dependents, `@fm/auth` 7, `@fm/api` 6, `@fm/i18n` 6, `@fm/ui` 5, `@fm/widgets` 4.

## Design (to be fixed in ADR 0027, unit s02)
- **Libraries are layered by what they depend on.** Code that needs only one existing module goes into that module, which needs no `go.work` change:
  - `database.InTx` and `database/pgtest` (pgx only);
  - `rpc.Invalid`/`Reject`/`RequireRunes` and `rpc/rpctest.WantReason` (connect only).
  
  Code that combines auth, rpc, database, events and viper goes into one new composition module, **`libs/go/service`**, with packages `config`, `serve`, `caller`, `membership`, `outbox` and `servicetest`. Sealed boxes go into a small module **`libs/go/seal`**. Both are registered in `go.work` in one gated commit (s07). They are built with `GOWORK=off` beforehand, the way 0015/g02 did it.
- **`libs/go/auth` is not edited.** `caller` and `servicetest` call the existing `fmauth.Require` and `fmauth.WithClaims`.
- **The libraries take per-service differences as options.** Examples: request size limit, interceptor list, isolation level, worker metric name, refusal codes and messages, subject → message registry, sealing domain. This brief normalizes nothing. If behaviour differs between services today, it still differs afterwards, and the brief lists the difference as an open question.
- **Pin first, then move.** Every adoption depends on a characterization unit that records today's behaviour:
  - wiring: interceptor order, a NUL and a missing token on a protected rpc, the max body, probes on each listener, h2c;
  - env: defaults, required-key error text, prefix;
  - refusals: code, reason and message;
  - outbox: retry ladder, dead-letter threshold, unsupported subject, lenient decode.
  
  The pins stay as regression tests.
- **One service per adoption unit.** Lanes stay disjoint and `cmd/server/main.go` has one writer at a time.
- **TypeScript: headless logic goes into packages, and visuals stay with 0011.** Hooks and pure helpers go into `@fm/api` (`createSessionRefresher`, `sessionRedirect`, `useFamilyGate`, `useSignInForm`, `useCreateFamilyFlow`, `useApproveDevice`, `useConnectedAccounts`, `appExtra`) and `@fm/widgets` (`createAppWidgetRuntime`). They take callbacks and translated strings, and never import `expo-router` or components. 0011/d21 builds the visual sign-in, onboarding, connected-accounts and device-approval block. Route files then combine the two.
- **Build config that every app repeats goes into `@fm/config`.** That covers the slim Metro resolver and the endpoint table. Both are STOPs under `packages/config` and get one gated unit each.
- **A ratchet keeps the result.** `tools/dup-report` counts each pattern in the table by fixed rules, with no dependency. It stores a baseline and fails when any count grows. That is how ui-boundary works, and it means a sixth copy of `newServer` fails the build.

## Order and lanes
- Root: s01 (0015 ready), then s02 (ADR 0027).
- Wave 1 runs in parallel, with disjoint modules:
  - `libs/go/database` (s04, s05);
  - `libs/go/rpc` (s06);
  - `libs/go/service` (s08 → s09, s10, s11);
  - `libs/go/seal` (s13);
  - the pins (s14–s17);
  - `tools/dup-report` (s03);
  - `@fm/api` (s41 → s42 → s43 → s44 → s45);
  - i18n (s46);
  - the gated `packages/config` units (s55, s56).
- Gate: s07 (`go.work`).
- Wave 2 runs one lane per service, in parallel:
  - family s18 → s19;
  - finance s20 → s21 → s22;
  - recipes s23 → s24 → s25;
  - notifications s26;
  - capture s27 → s28;
  - notes s32 → s33;
  - telegram s34;
  - auth s35 (gated).
  
  Then s36, s37 and s40.
- Wave 3 runs one lane per app once its 0011 precondition passes: finance s48, notes s50, recipes s52, tasks s54 (after 0014, s29, s30 → s31). Alongside it, s57 and s58 adopt the `@fm/config` units.
- Close: s60.

## Non-goals
- No change to any contract, migration, env name, default, error code, reason code, message, event subject, event payload, outbox table, cursor format or bundle id.
- No normalization of differences between services. Examples are capture's missing `RejectNUL`, notes' codes for a token without a subject, and family's ReadCommitted. They are recorded as questions, not fixed silently.
- **Visual components.** 0011 owns them. This brief adds no `@fm/ui` component and no `className`.
- **The tasks difficulty, widget, date picker, wide layout and desktop work.** 0014 owns them, and its files are not touched until the 0014 units that own them are done.
- **The Java notes code.** It is being deleted. Notes units start only after 0015/g35.
- **Pagination cursors.** There are four formats, each opaque but stored by clients. Only finance clamps page size.
- **Idempotency.** It exists once, in finance.
- **Telegram's secret box.** Its format differs: no version byte, no AAD.
- **sqlc.** `internal/db/embed.go` must stay beside its migrations because of `go:embed`, and `sqlc.yaml` differs by design (notes uses `emit_interface: false`).
- **The family client.** It has three copies with different return shapes, and one of them is in auth.
- **The Maestro per-app smoke and unknown-link flows.** They are already thin, at 9–20 lines, and verifying them needs a device.
- **Query hooks in `@fm/api`.** They are already one per rpc. A mutation helper would save little and touch 122 call sites.

## Acceptance
- [ ] `node tools/dup-report/report.mjs --check` passes. Every Go row in the table is at one copy in `libs/go` plus per-service adapters. Every TS row A–J is at one copy in `packages/*`, except rows 13 and 14 if their gates are refused.
- [ ] Every pin test written in s14–s17 and in the tasks and notes units passes before and after its adoption unit, unchanged.
- [ ] `just notes-parity-go` passes after each notes unit, with no change under `services/notes/parity`.
- [ ] `just perf-check app-<name>` passes for all five apps against baseline `ad114794`, with the limit unchanged. Finance, recipes, tasks and home get smaller after the slim resolver, and notes does not grow. `just web-guard notes` passes. `just perf-check workers` and `telemetry-go` pass.
- [ ] `just ui-boundary` is no higher than its baseline for any app, and `just i18n-check` is clean.
- [ ] No diff under `libs/go/auth`, `libs/proto`, any `migrations/`, or `sdk/`. `services/auth`, `infra/`, `.github/` and `packages/config` change only in units marked `gate: human`.
- [ ] `just verify` passes, `just gate-check-range <base>..HEAD` shows STOPs only for the gated units, and a fresh-context verifier returns `VERDICT: pass`.
- [ ] The `new-service` skill scaffolds a service on `libs/go/service`, so the next service is born deduplicated.

## Affected nodes
- `golib:database`, `golib:rpc` (new packages, additive), and new `golib:service` and `golib:seal`.
- `service:family`, `service:finance`, `service:recipes`, `service:notifications`, `service:capture`, `service:tasks` (after 0014), `service:notes` (after 0015), `service:telegram` and `service:auth` (gated): internal changes only, no rpc, table or event edges change.
- `pkg:@fm/api`, `pkg:@fm/widgets`, `pkg:@fm/i18n`, `pkg:@fm/config` (gated), and `app:finance`, `app:notes`, `app:recipes`, `app:tasks`, `app:home` (Metro only).
- Tooling: `tools/dup-report` (new), `justfile` (append-only), `tools/perf/perf.py` (the `workers` list if a backlog test moves), `.claude/skills/new-service`.

## Known gates
- **s07 `go.work`**: two `use` lines for the new modules, like E54/g36.
- **s35 `services/auth`**: only `InTx` and the server lifecycle. Token, config and interceptor order stay unchanged. It needs a security verifier, and waits until the owner has reviewed E48, because it touches the same `main.go`.
- **s38 single Go Dockerfile**: compose, `deploy.yml` and k8s build references.
- **s39 CI composite setup actions** and pinning the perf job's actions.
- **s40 `check-integration`** for recipes, notifications and notes: the justfile plus `verify.yml` env lines and the `CREATE DATABASE` loop, like E54/g37.
- **s55, s56 `packages/config`**: the slim Metro resolver and the endpoint table. E43 still holds: no preset or colour diff.
- **s59 lockfile**: `@fm/api` depends on `@fm/i18n` for the currency table.
- Deleting replaced files may STOP when graph nodes point at them. They are removed in the same commit that removes the inbound edges.

## Dependencies on other briefs
- **0015 (notes in Go)**: the owner wants this to start after 0015 finishes. s01, the root of the whole backlog, checks that g20, g31, g33 and g35 are done: the Go service is complete and at parity. The owner-gated cutover and Java deletion (g41–g53) are not required, because nothing here touches Java. The notes units (s32, s33) use `just notes-parity-go` from g35 as their acceptance test. s38 (one Dockerfile) waits for the notes image switch, g41, as well.
- **0011 (design system)**: d21 builds the visual blocks for sign-in, onboarding, connected accounts and device approval. This brief builds the headless hooks they bind to. Each app adoption unit waits for that app's 0011 migration: finance d25 (s47), notes d28 (s49), recipes d31 (s51), tasks d33 (s53). That way each route file is rewritten once, not twice. If 0011 stalls, the owner may let 0016 go first (open question 3).
- **0014 (tasks everywhere)**: s29 waits for k03, k06, k09, k12, k13 and k15. Until then, no unit touches `services/tasks/internal/handler`, `apps/tasks/app/(app)`, `apps/tasks/components/{widgets,settings,i18n/translations}` or `packages/api/src/tasks*.ts`. The tasks units are s30, s31 and s54.
- E31: the justfile is append-only, there is one writer per shared file, and a dependency bump in a shared `libs/go` module is a STOP. No unit bumps one; the new modules reuse the versions already in the workspace.

## Open questions
1. **Should differences found by the pins be unified?** Capture's public mux and notifications' internal mux skip `RejectNUL`. Finance, tasks and recipes answer `Unauthenticated` for a token without a subject, and notes answers `FailedPrecondition`. *Suggested:* not in this brief. Record each as an escalation with the pin that shows it. Adding `RejectNUL` to capture is a security fix the owner can approve separately, the way E48 was.
2. **One new Go module or several?** *Suggested:* `libs/go/service` for composition and `libs/go/seal` for crypto, registered in a single `go.work` commit. More modules mean more gates for no gain. Putting the seal code in `service` would pull viper and pgx into code that encrypts.
3. **Who rewrites the route files first, 0011 or 0016?** *Suggested:* 0011 first, as planned. If d24–d33 are not started when 0016 reaches s47, the owner may approve running s48, s50, s52 and s54 first. 0011 then binds its blocks to the hooks, which already exist. Either order rewrites each file once.
4. **Should the notes member subscriber keep its hand-written Java-compatible event parser?** It is `ParseEvent`, `JavaUUID` and `javaInstant`, kept for parity. *Suggested:* yes, keep it behind the shared `membership` interface while the parity suite exists. After g48 deletes the Java tree, an escalation can propose the generated proto decoder, together with a fixture proving identical results.
5. **Should `check-integration` require every service's test database?** *Suggested:* yes, using one naming rule (`<SERVICE>_TEST_DATABASE_URL`, discovered from `pgtest` users). It needs the gated CI hunk in s40.
6. **Should the duplication ratchet run in CI?** *Suggested:* yes, inside `just verify` (no new dependency, about 1 s), so a CI change is not needed. Adding it to `verify.yml` as its own job would be a gated change. It is not proposed.
