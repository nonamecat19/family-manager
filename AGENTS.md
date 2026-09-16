# AGENTS.md — family-manager

Monorepo of Expo apps + Go microservices, driven by **graph engineering**: a knowledge graph
of the repo (what exists and what depends on what) and a task graph (how work is executed).
Both are described here. Read this file before touching anything.

- Task-graph detail, gates, stop rule → [docs/workflow.md](docs/workflow.md)
- Repo ontology (entity/relation types) → [docs/ontology.yaml](docs/ontology.yaml)
- Target layout + migration state → [docs/architecture.md](docs/architecture.md)
- Tech stack, layer by layer → [docs/stack.md](docs/stack.md); decisions → [docs/adr/](docs/adr/)
- MCP servers and why → [docs/mcp.md](docs/mcp.md)
- Generated graph → `docs/graph/graph.json`, `docs/graph/graph.mmd` (`just graph`)

## Stack

Turborepo + pnpm (TypeScript/Expo) · go.work (Go) · just (task runner) · buf + sqlc (codegen)
· Postgres + SeaweedFS (S3) + NATS JetStream via docker compose.

Apps talk to services over **ConnectRPC** (HTTP/1.1 + JSON, `:8080`); services talk to each
other over gRPC and publish domain events to JetStream. Expo apps use expo-router, NativeWind
and TanStack Query. Deployment is Compose on a VPS behind Caddy. Full table, versions and the
"deliberately not in the stack" list: [docs/stack.md](docs/stack.md). Do not introduce a
library that displaces a row in that table without an ADR.

## Layout

```
apps/        Expo apps (finance, recipes, notes) and tui/ — the Go terminal client `fm` (ADR 0017)
packages/    shared TS: ui, auth, api, theme, config
services/    Go microservices, app-specific: auth, family, notes, notifications, shopping
             plus telegram — one process hosting one bot per app (ADR 0010)
libs/go/     shared Go: auth, logger, rpc, database, events, storage, service, seal
libs/proto/  .proto contracts — the ONLY cross-boundary contract surface
sdk/         generated clients: typescript/, go/
infra/       deployment
docs/        this workflow, ontology, generated graph
tools/       repo tooling (repo-graph extractor)
```

Naming, fixed: Go modules are `github.com/nnc/family-manager/<path>` (no `-service` suffix), TS
packages are `@fm/<name>`, proto packages are `<domain>.v1`, event subjects are
`<domain>.<entity>.<verb>`. Remaining Flutter dirs (`notes-android`, `notifications-android`)
are being retired — see docs/architecture.md.

## The knowledge graph

`just graph` re-extracts the repo into typed nodes and edges under `docs/graph/`. Every node
and edge carries `source` and `line` — no fact without provenance. Output is deterministic: no
timestamps or commit stamps, code-unit sort, fixed key order, only tracked and untracked
non-ignored files are read. The same tree gives byte-identical `docs/graph/*` in any worktree.
On a merge conflict in `docs/graph/*`, never hand-merge: take either side, run `just graph`,
commit the result.

Node types: `app pkg service golib gomod proto rpc msg table migration infra ext`.
Edge types: `DEPENDS_ON IMPLEMENTS CONSUMES DECLARES USES_MESSAGE PERSISTS_TO CREATES OWNED_BY RUNS_ON GENERATES`.

Use it, do not guess:

```sh
just graph                       # rebuild
just impact service:auth         # who breaks if I change this
node tools/repo-graph/extract.mjs --check   # CI: fail if stale
```

**Rule: before editing any file under `services/`, `libs/`, `packages/`, or `libs/proto`, run
`just impact <node>` and state the blast radius in your plan.** An edit whose blast radius you
did not check is an unplanned edit.

Changing the ontology: edit `docs/ontology.yaml` FIRST, then the mirror in
`tools/repo-graph/extract.mjs`, then regenerate. Never let the two drift.

## The task graph

Work is a DAG, not a script. Shape:

```
        ┌─ worker: service ─┐
scope ──┼─ worker: package ─┼─→ verify ─→ merge ─→ human gate
  │     └─ worker: app ─────┘      ↑
  └─ impact query (graph) ─────────┘
```

1. **Scope** — read the request, run `just impact` on every node you intend to touch. Output:
   the node list, the blast radius, the acceptance check per node.
2. **Split only what is independent.** Fan out across boundaries that never read each other's
   output (a Go service and an Expo screen behind an unchanged contract). Anything sequential —
   contract change → codegen → both sides — stays with ONE agent. More agents on sequential work
   makes it worse, measurably.
3. **Verify in a separate context** — `just verify` plus a reviewer that did not write the code.
4. **Merge with one owner.** Never let parallel findings land without a single merger.
5. **Human gate** on irreversible edges only: migrations, deploys, published contracts,
   dependency bumps in `packages/config`. Not on ordinary code edits.

Guardrails: one writer per file; loops capped at 3 rounds; the routing lives in this file, the
model fills the jobs, not the plan.

Full rationale and the per-change-type graphs (contract change, new service, new app, schema
migration) are in [docs/workflow.md](docs/workflow.md).

## Skills

Project skills in `.claude/skills/` — invoke instead of improvising:

| skill | use for |
|---|---|
| `repo-graph` | build/query the knowledge graph, blast radius, staleness |
| `plan-graph` | turn a request into a task DAG with gates before writing code |
| `new-service` | scaffold a Go microservice matching repo conventions |
| `new-expo-app` | scaffold an Expo app wired to shared packages |
| `contract-change` | edit a `.proto`, regenerate SDKs, walk the impact list |

## Autonomous mode

The default operating mode: a human writes a brief, the machine does the rest. Policy —
what runs unattended, what stops, the caps, the completion rule — is [docs/autonomy.md](docs/autonomy.md).
It is enforced by `just gate-check` (a script), not by prose.

```
/brief "<idea>"          human's only creative step -> docs/briefs/NNNN-slug.md
   -> decomposer agent   -> docs/backlog/NNNN-slug.json  (units, deps, acceptance, gates)
/autopilot NNNN-slug     on master; per unit: implement -> acceptance -> verifier ->
                         gate-check -> commit to master; blocked units escalate and the
                         loop CONTINUES; then verify + gate-check over the run; no push
/escalations             human answers; blocked units unblock; run resumes
/graph-health            periodic structural audit
```

Backlog state is a **file with a deterministic CLI** (`just backlog status|next|start|done|block|fail`),
not model memory — a run that loses its session re-reads the file and continues where it stopped.
Three failed attempts blocks a unit automatically; two consecutive unit failures stop the line.

Never apply a migration to a non-local database, never work around a `gate-check` STOP —
escalate and take the next unit.

Commits go straight to `master` — no feature branches, no PRs. Split work into reviewable
commits instead; push only when asked.

## Commands, agents, hooks

Slash commands (`.claude/commands/`): `/brief`, `/autopilot`, `/escalations` (autonomous mode);
`/feature <desc>` (supervised plan → implement → verify loop), `/fanout <change>` (one change
repeated across apps/services: lead writes the shared foundation, parallel workers own disjoint
slices, fresh-context verifiers, one merger), `/impact <node>`,
`/migrate <service> <change>` (ends at the human gate), `/graph-health`.

Subagents (`.claude/agents/`): `decomposer` (brief → backlog), `verifier` (read-only, fresh
context, **one question per spawn** — diverse skeptics beat one checklist), `go-implementer`,
`expo-implementer`. Spawn implementers
only for branches the plan marked PARALLEL with disjoint file lists; sequential work stays with
one agent.

Hooks (`.claude/settings.json`) enforce mechanically what prose cannot:

| hook | effect |
|---|---|
| PreToolUse guard | **blocks** hand-edits to `sdk/**`, `*.pb.go`, `*_pb.ts`, `services/*/db/**`, `docs/graph/**`, `.env` |
| PostToolUse refresh | re-runs `just graph` when a structural file changes (`*.proto`, `*.sql`, `go.mod`, `package.json`, compose) |
| Stop check | refuses to end a session with a stale graph, an uncommitted migration, or a contract change whose impact list was not walked |

If a hook blocks you, it is right and the plan is wrong — fix the approach, do not work around it.

## Commands

```sh
just tools         # buf, sqlc, air, golang-migrate (once)
just up            # docker compose: postgres + seaweedfs + nats
just up-all        # the above + every service, built from this tree
just install       # pnpm install
just dev-apps      # turbo dev (persistent)
just proto         # buf generate libs/proto -> sdk/go + sdk/typescript
just sqlc auth     # sqlc generate for services/auth
just check-go      # go build + vet + race-test across the workspace
just check-ts      # turbo lint + typecheck + test
just verify        # everything above + graph rebuild — the verify node
just check-affected [base]   # the lane check: only what the diff against base can change
just lint-go       # golangci-lint over every go.work module (.golangci.yml)
just vuln          # govulncheck: known vulnerabilities this code actually calls
just hashpw        # argon2id hash for seeding or resetting an account
just impact <id>   # blast radius
```

### Checking a lane, landing a batch

`just check-affected [base]` (base defaults to the merge-base with `master`) checks the working
tree against `base` and runs only what that diff can change. It always runs `graph --check`,
`i18n-check`, `ui-boundary`, `ui-stories-check` and `gate-check-range base..HEAD`. On top of
those it runs:

- turbo `lint typecheck test` on the changed packages and their dependents, plus any package
  whose `turbo.json` task reads the file through `$TURBO_ROOT$`
- `check-go` on the changed Go modules and the modules that depend on them
- `perf-check app-<name>` for each app whose bundle input changed
- `ui-visual` for the stories that import a changed `@fm/ui` file. It runs every story when a
  package `@fm/ui` depends on changed, or a `packages/ui` file outside `src/` changed

The scope comes from the knowledge graph. When the diff touches something the graph cannot scope,
the tool runs everything and prints the reason: the lockfile, a root manifest, `turbo.json`,
`justfile`, `go.work`, `packages/config`, `tools/`, `libs/proto`, CI, infra, perf budgets, a
stale graph, or an unknown path. `--all` forces the full set, `--plan` prints the scope without
running it, and `--no-cache` rebuilds the perf bundles.

`check-affected` is the lane check and does not replace the batch gate. `just verify`, and CI
(every job on every push), still run everything. The rule for landing:

- **A lane gets checked once, where it is written.** Run `just check-affected <lane base>` in the
  lane's worktree before you hand the lane in.
- **Landing gets a smoke check only.** A lane cut from the current `master` whose commits apply
  cleanly (`git cherry-pick` or a fast-forward with no conflict and no manual edit) gets only
  `just check-affected <pre-landing master>` on `master` after it lands. Do not run the lane's
  full checks a second time.
- **Each batch gets the full checks once.** After the batch's last lane lands, run `just verify`
  and `just check-affected --all <batch base>` on `master`. The second command adds every app's
  perf check, every story's `ui-visual` and `gate-check-range <batch base>..HEAD`. Both replay
  whatever the shared caches already hold, so the full run costs only what changed since the
  lanes last ran.
- **When the smoke check does not hold, the lane gets the full checks again.** That covers a lane
  cut from an older `master`, a conflict, or a hand-resolved pick. Re-check it as its own lane on
  `master` before the next lane lands.

Caches that make the second run cheap:

- **Turbo.** The cache lives at `$TURBO_CACHE_DIR`, by default `~/.cache/fm-turbo`. Every
  worktree shares it through the `justfile`, so a task that already passed in a lane is replayed
  on `master` and not run again. Outside `just` (CI, a bare `pnpm turbo`), turbo keeps its own
  default.
- **Perf exports.** `perf-check` keeps each app's export sizes in `~/.cache/fm-perf`
  (`FM_PERF_CACHE_DIR`), keyed by a hash of every input that can change the bundle bytes: the
  app, its workspace dependency closure, the lockfile, the root build config, the export
  environment, and the node, pnpm, expo and platform versions. A cache hit prints `cache hit` and
  goes through the same baseline comparison and +5% budget. `--no-cache` or
  `FM_PERF_CACHE=off` rebuilds. With `CI` set, it always builds fresh and never writes the
  cache. `perf-check record` always builds fresh.

`lint-go` and `vuln` are not inside `verify`: both need a binary `verify` does not, and a
missing linter must not be indistinguishable from a clean run. CI runs lint-go on every PR and
govulncheck weekly ([`.github/workflows/vuln.yml`](.github/workflows/vuln.yml)) — the
vulnerability database changes without this repo changing, so a blocking PR check there would
fail for reasons the author cannot act on.

## Conventions

**Auth**: `services/auth` is the only issuer. Other services verify the ES256 access JWT locally
through the `libs/go/auth` interceptor (JWKS, cached) — never by calling the auth service, never
with a shared secret. Apps keep tokens in expo-secure-store via `@fm/auth`. See
[ADR 0005](docs/adr/0005-auth.md); do not hand-roll token logic anywhere else.

**Errors and observability**: an unexpected failure goes back as `rpc.Internal(ctx, log, err,
what)` — never `connect.NewError(CodeInternal, fmt.Errorf(...))`, which puts the pgx error in the
response body. Every mux installs `rpc.Recover`, `rpc.Observe` and the auth interceptor in that
order. Correlation is a request id, not yet a trace: `X-Request-Id` in, on the context via
`logger.WithRequestID`, onto outgoing calls with `rpc.ForwardRequestID`, onto published events as
a NATS header. See [ADR 0008](docs/adr/0008-rpc-interceptors.md).

**Writes that touch more than one row** go through the service's `internal/store` `InTx` (a
wrapper over `database.InTx`), taking the transaction-bound `db.Querier` as an argument rather
than reaching for `h.q`. Free text arriving from a client is bounded in runes, not bytes
(`rpc.RequireRunes`) — a Ukrainian recipe must not be worth half an English one.

**Go services** (`services/<name>`, module `github.com/nnc/family-manager/services/<name>`):
`cmd/server/main.go` · `internal/config` · `internal/handler` · `internal/store` ·
`internal/db/{migrations,queries}` + `sqlc.yaml` → generated `db/` · `.air.toml` for hot reload ·
`.env.example` committed, `.env` never. Shared concerns come from `libs/go/*` — do not
re-implement them per service ([ADR 0027](docs/adr/0027-shared-libraries.md)): auth middleware,
logging, pg pool, event bus, and from `libs/go/service` the env config (`config`), listeners and
shutdown (`serve`), the caller from the token (`caller`), the member-revision projection and
stale check (`membership`) and the event outbox relay (`outbox`); sealed secrets from
`libs/go/seal`. Tests use `database/pgtest` (`<SERVICE>_TEST_DATABASE_URL`),
`rpc/rpctest.WantReason` and `service/servicetest.WithClaims`. A per-service difference is an
option of the library, never a copy; `just dup-report` fails when a copy comes back. The
`new-service` skill scaffolds all of this.

**Contracts**: every `.proto` lives in `libs/proto/<domain>/v1/`; domain events are contracts too
(`events.proto`, subjects `<domain>.<entity>.<verb>`). Services never import another service's Go
package; they import generated stubs from `sdk/go`. Adding a field is additive-only; removing or
renaming a field, or renumbering, is a breaking change — `just proto-check` fails it and it goes
through the human gate.

**TypeScript**: apps hold screens (expo-router) only. Every visible component lives in
`@fm/ui`; other reusable code goes to `packages/*`;
anything talking to a service goes through `sdk/typescript` (generated) wrapped by `packages/api`
(TanStack Query). Styling is NativeWind 5 on Tailwind 4: every app's `global.css` imports
`@fm/config/theme.css`, the `@theme` generated from `packages/theme` plus the organic theme, and screens are built
from `@fm/ui` so all apps share one design — **no colour literals in an app**: every colour, radius and font face comes from a config or token
module, never a hex or `rgba()` typed into a screen, a component or `app.config.js`.
**An app defines no UI of its own** ([ADR 0021](docs/adr/0021-design-system.md)): no component
beyond route default exports and renderless providers, no `className`, no `style`, no visual
React Native imports. Arbitrary-value utilities (`px-[18px]`) are written only inside
`packages/ui`. `just ui-boundary` fails on any violation, and `just ui-stories-check` on any
exported `@fm/ui` component without a story or with an undocumented prop; neither has a baseline,
and neither takes a new exemption without the owner. Cross-package imports use `workspace:*`.

**App plumbing** ([ADR 0027](docs/adr/0027-shared-libraries.md)) comes from packages, not from
another app: the session bootstrap from `@fm/api/session` (`createSessionRefresher`,
`sessionRedirect`), the typed `extra` from `@fm/api/app-extra` (`appExtra`, `authUrlOf`), the
family gate from `useFamilyGate` in `@fm/api`, the sign-in, onboarding, device-approval and
connected-accounts logic from `@fm/api/account` (`useSignInForm`, `useCreateFamilyFlow`,
`useApproveDevice`, `useConnectedAccounts`), the widget runtime from `@fm/widgets/runtime`.
`metro.config.js` calls `createMetroConfig` from `@fm/config/metro.config.cjs` (`{ slim: true }`
as notes does), and `app.config.js` takes service URLs from `resolveEndpoints` in
`@fm/config/endpoints.cjs`. Existing apps still hold their own copies until 0016 moves them.

**Localization** ([ADR 0022](docs/adr/0022-localization.md), terms and tone in
[docs/i18n/glossary.md](docs/i18n/glossary.md)): Ukrainian and English, nothing else typed into a
component. `just i18n-check` runs in `just verify` and in CI with no baseline; a finding fails the
build.

- *A string*: add the key to the app's `components/i18n/translations/en.ts` and to `uk.ts` (same
  placeholders; a count gets `one`, `few`, `many` and `other` in `uk`), then read it with `t("key")`.
  Words every app uses go in `packages/i18n/src/catalog`. Dates, numbers and money come from the
  formatters in `@fm/i18n`, never `toLocale…` without a locale. Errors from a service are reason
  codes the client words itself.
- *An app*: build the provider with `createAppI18n` (apps with an account) or `createDeviceI18n` from
  `@fm/i18n/device` (apps without one, which also keeps the web bundle small), add the app to
  `tools/i18n-check/targets.mjs`, give `app.config.js` `locales/en.json` and `locales/uk.json` for the
  app name, and put a `{ en, uk }` label and description on every widget in `widgets.json`.
- *A language*: add the tag to `LOCALES` in `packages/i18n/src/languages.ts` and
  `tools/i18n-check/targets.mjs`, its plural rule to `plural.ts` and `PLURAL_FORMS`, a catalog beside
  every `en.ts`/`uk.ts` (the check lists what is missing), a column in the glossary, and the Go
  catalogs in `services/telegram` and `services/notifications`.

**Every new module registers itself**: a Go module in `go.work`, a TS package in
`pnpm-workspace.yaml` globs (automatic under `apps/`, `packages/`). Then `just graph`.

CI (`.github/workflows/verify.yml`) runs the same verify node on every PR as six independent
jobs: go, lint-go, ts, contracts (`buf lint` + `buf breaking`), graph (`--check`), desktop. A structural change
committed without `just graph` fails CI — that is deliberate, it keeps the graph trustworthy.
When verify completes green on `master`, `.github/workflows/deploy.yml` builds the images and
redeploys the VPS; a red or cancelled verify skips the deploy.

## Definition of done

1. `just verify` green.
2. `docs/graph/graph.json` regenerated and committed if the change added or removed a node/edge.
3. Blast-radius list from step 1 of the task graph is fully addressed or explicitly deferred.
4. Migrations and contract changes acknowledged at the human gate.
