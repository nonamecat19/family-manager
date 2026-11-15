# Tech stack

One row per layer: what, why, what it replaced, and **where it is pinned** — the file an agent
edits to change it. Decisions that could reasonably have gone the other way have an ADR in
[docs/adr/](adr/); read the ADR before proposing a swap.

## At a glance

| layer | choice | pinned in | ADR |
|---|---|---|---|
| monorepo orchestration | Turborepo + pnpm workspaces | `turbo.json`, `pnpm-workspace.yaml` | — |
| Go multi-module | `go.work` | `go.work` | — |
| task runner | just | `justfile` | — |
| app↔service transport | **ConnectRPC** (HTTP/1.1 + JSON) | `libs/proto/buf.gen.yaml` | [0001](adr/0001-connectrpc.md) |
| service↔service | gRPC | same protos, `:9090` | [0001](adr/0001-connectrpc.md) |
| contracts + codegen | protobuf + buf | `libs/proto/buf.yaml`, `buf.gen.yaml` | [0001](adr/0001-connectrpc.md) |
| events | NATS JetStream | `docker-compose.yml`, `libs/go/events` | [0003](adr/0003-nats-jetstream.md) |
| database | Postgres 18 + pgx/v5 | `docker-compose.yml`, service `go.mod` | — |
| SQL → Go | sqlc | `services/*/sqlc.yaml` | — |
| migrations | golang-migrate, numbered SQL | `services/*/internal/db/migrations` | — |
| object storage | SeaweedFS (dev, tests) · Cloudflare R2 (prod), S3 via `minio-go` and `minio-java` | `docker-compose.yml`, `infra/` | [0007](adr/0007-object-storage.md), [0024](adr/0024-seaweedfs-dev-object-store.md) |
| Go config | viper, env-prefixed | `services/*/internal/config` | — |
| auth | ES256 JWT (15 min) + rotating refresh, JWKS, `locale` claim | `services/auth`, `libs/go/auth` | [0005](adr/0005-auth.md) |
| per-user settings | `user_settings` in `services/family`, shared by apps and bots | `services/family`, `packages/api` | [0011](adr/0011-user-settings.md) |
| bot copy | Go catalog, `uk` + `en`, key parity enforced by test | `services/telegram/internal/i18n` | [0011](adr/0011-user-settings.md) |
| password hashing | argon2id | `services/auth` only | [0005](adr/0005-auth.md) |
| Go logging | `log/slog`, JSON in prod, request-id correlated | `libs/go/logger` | [0006](adr/0006-observability.md) |
| RPC interceptors | recover · access log + request id · auth, in that order | `libs/go/rpc` | [0008](adr/0008-rpc-interceptors.md) |
| correlation | `X-Request-Id`, HTTP and NATS headers | `libs/go/rpc`, `libs/go/events` | [0008](adr/0008-rpc-interceptors.md) |
| tracing | OpenTelemetry over OTLP to Alloy, stored in Tempo; Micrometer tracing in notes | `libs/go/logger`, `services/notes`, `infra/observability` | [0006](adr/0006-observability.md) |
| metrics | Prometheus, `client_golang`; RPC counters + latency in `rpc.Observe`, `/metrics` on the internal listener | `libs/go/rpc`, `infra/prometheus/prometheus.yml`, `docker-compose.yml` | [0015](adr/0015-prometheus-metrics.md) |
| sign-in rate limiting | in-process, per account | `services/auth/internal/throttle` | — |
| Go linting | golangci-lint | `.golangci.yml`, `just lint-go` | — |
| vulnerability scanning | govulncheck, weekly | `.github/workflows/vuln.yml`, `just vuln` | — |
| dependency updates | Dependabot, monthly, one grouped pull request per ecosystem | `.github/dependabot.yml` | — |
| CI | GitHub Actions running the verify node | `.github/workflows/verify.yml` | [0006](adr/0006-observability.md) |
| Go hot reload | air | `services/*/.air.toml` | — |
| Telegram bots | one Go service, one bot per app, inline-keyboard panels edited in place, hand-written Bot API client, polling in dev and webhook in prod | `services/telegram` | [0010](adr/0010-telegram-bots.md) |
| app framework | Expo (managed) + expo-router | `apps/*/package.json` | — |
| app styling | NativeWind (Tailwind for RN) | `packages/theme`, `packages/config` | [0002](adr/0002-nativewind.md) |
| components | `@fm/ui` only: primitives, components, domain blocks; no app-local UI; `just ui-boundary` and `just ui-stories-check` fail on any finding, with no baseline | `packages/ui`, `tools/ui-boundary`, `tools/ui-stories` | [0021](adr/0021-design-system.md) |
| app data layer | TanStack Query over `packages/api` | `packages/api` | — |
| app secrets | expo-secure-store | `packages/auth` | — |
| terminal client | Go + Bubble Tea v2 / lipgloss v2, device-code sign-in, credentials file `0600` | `apps/tui/go.mod` | [0017](adr/0017-terminal-client.md) |
| desktop shell | Tauri v2 wrapping the Expo web export, one shell per app (notes, tasks), gated by `just check-desktop` (CI only; skips without cargo) | `apps/*/desktop/src-tauri/tauri.conf.json`, `just check-desktop` | [0009](adr/0009-tauri-desktop.md) |
| deployment | Docker Compose on a VPS + Caddy | `infra/` | [0004](adr/0004-compose-vps.md) |
| second deployment target | Kubernetes: Kustomize base with k3d and k3s overlays, Caddy ingress, SOPS + age secrets (decided, not built) | `infra/` | [0020](adr/0020-kubernetes.md) |
| notes service | Go with connect-go and sqlc on the schema Flyway left, like the other services; the Spring tree stays beside it until 0015/g48 deletes it | `services/notes/go.mod`, `services/notes/Dockerfile` | [0026](adr/0026-notes-in-go.md) |
| notes sync | block operations, keep-both conflicts, polling every two seconds, a change-feed cursor, a local copy in expo-sqlite (Android) or IndexedDB (web, Tauri) | `packages/api/src/note*.ts`, `apps/notes/components/offline/`, `apps/notes/components/editor/usePollWhileVisible.ts` | [0023](adr/0023-notes-sync.md) |
| component tests | Storybook 11 stories as Vitest browser tests (Chromium, WebKit) and Playwright screenshots in a pinned container | `packages/ui/vitest.config.ts`, `packages/ui/visual/container.sh` | [0021](adr/0021-design-system.md) |
| language versions | Go 1.27.4 · Node 22.18+ or 24.3+ (CI uses 24) · pnpm 12 | `go.work`, `package.json` | — |
| Go module paths | `github.com/nnc/family-manager/{services,libs/go,sdk/go}/<name>` | each `go.mod` | — |
| TS package names | `@fm/<name>` | each `package.json` | — |

## Go services

```
gRPC (:9090, service↔service)  ─┐
                                ├─→ internal/handler ─→ sqlc db/ ─→ Postgres
Connect (:8080, apps, JSON)    ─┘        │
                                         └─→ libs/go/events ─→ NATS JetStream
```

- **pgx/v5** directly, no ORM. Queries are written as SQL in `internal/db/queries/*.sql` and
  compiled by **sqlc** into `db/`. Hand-writing a query struct instead of a `.sql` file is a
  review reject — the graph extracts `PERSISTS_TO` edges from those SQL files, so invisible
  queries mean an incomplete graph.
- **viper** config, env-prefixed per service (`AUTH_`, `FAMILY_`, `NOTES_`…). Secrets have no
  defaults — a missing secret must crash at boot, not silently default.
- **slog** from `libs/go/logger`: text handler in dev, JSON in prod, request id + user id in
  the context. No `fmt.Println`, no logrus/zap — one logger repo-wide.
- **air** for hot reload in dev; `just up` supplies Postgres/SeaweedFS/NATS.
- Shared concerns are libraries, not copies: `libs/go/auth` (token verify middleware),
  `libs/go/database` (pool, migration runner, `InTx`, `pgtest`), `libs/go/events` (JetStream
  publish/subscribe), `libs/go/logger`, `libs/go/rpc` (interceptors, refusals, `rpctest`),
  `libs/go/service` (config, serve, caller, membership, outbox, servicetest) and `libs/go/seal`
  (sealed secrets) — [ADR 0027](adr/0027-shared-libraries.md). If two services need the same
  helper, it moves to `libs/go/*` on the second use, not the third.

## Contracts

Every cross-boundary call is a protobuf method in `libs/proto/<domain>/v1/`. buf generates:

| output | plugin | consumed by |
|---|---|---|
| `sdk/go/<domain>/v1/*.pb.go` | protoc-gen-go | services |
| `sdk/go/<domain>/v1/<d>v1connect/*.connect.go` | protoc-gen-connect-go | service servers + Go clients |
| `sdk/typescript/<domain>/v1/*_pb.ts` | protoc-gen-es (v2) | `packages/api` via `createClient` |
| `sdk/java/**` (notes only) | protoc-gen-java | `services/notes`, which serves `notes.v1` from Spring ([ADR 0012](adr/0012-notes-connect-java.md)) |

connect-es v2 needs no separate client plugin: `protoc-gen-es` emits the service descriptor and
`@connectrpc/connect` builds the client from it. Generated code is never hand-edited.
`buf lint` and `buf breaking` run in the verify node — a breaking change fails the build before
it reaches the human gate.

## Expo apps

- **expo-router** file-based navigation; screens live only in `apps/*`.
- **NativeWind**: Tailwind classes on React Native. The token source is a Tailwind preset in
  `packages/theme`, imported by every app's `tailwind.config.js` via `packages/config` together
  with the shared organic preset, so every app renders the same design. No colour literals anywhere in an app — colours, radii and font faces are read from
  the config or the app's token module, never typed as a hex into a screen or `app.config.js`.
  Visible components come from `@fm/ui`; apps pass no `className` or `style`, and arbitrary-value
  utilities are written only inside `packages/ui` ([ADR 0021](adr/0021-design-system.md)).
- **TanStack Query** wraps every Connect call inside `packages/api` (query keys, cache,
  retry, optimistic updates). Apps never import `sdk/typescript` or call `fetch` directly.
- **expo-secure-store** holds tokens; `packages/auth` owns refresh and the auth state machine.
  Tokens never touch AsyncStorage or Zustand.
- **Home-screen widgets** use Android App Widgets (planned with `react-native-android-widget`)
  and iOS WidgetKit. The shared rendering and refresh design is proposed in
  [ADR 0019](adr/0019-home-screen-widgets.md); it does not replace the app's Expo UI stack.
  Adaptive tiles in `@fm/widgets` pick their layout from the widget's real size, which is how the
  tasks `TasksList` widget resizes from 2x1 to 4x4 (0014).
- **Date and time fields** come from `@fm/ui/pickers`: the platform picker on Android
  (`@react-native-community/datetimepicker`), our own keyboard calendar and time field on the web
  and in the Tauri shells. No date-picker library is added for the web.
- Metro must watch the workspace root or shared packages will not hot-reload — that config
  lives in `packages/config`, not copy-pasted per app.

## Terminal client

`apps/tui` is the one Go module in `apps/`: the `fm` binary, built by `just check-go` and not by
Turborepo. It calls `sdk/go`'s Connect clients directly, signs in only through device-code login
(`fm login`, approved from Settings → Approve a device in any app), keeps tokens in
`<user config dir>/family-manager/credentials.json` and refreshes them in one interceptor. With
no arguments it opens a Bubble Tea UI over the notes list. [ADR 0017](adr/0017-terminal-client.md).

## Auth in one paragraph

`services/auth` is the only issuer. Apps get a 15-minute **ES256 access JWT** plus an opaque
**refresh token** (hashed at rest, rotated on every use, chain-revoked on reuse), stored in
expo-secure-store by `packages/auth`. Every other service verifies the JWT **locally** with
public keys cached from `services/auth`'s `/.well-known/jwks.json` — no per-request call to the
auth service, no shared signing secret. Middleware lives in `libs/go/auth` and nowhere else.
Details and key rotation: [ADR 0005](adr/0005-auth.md).

## Observability

`libs/go/logger` wires slog + OpenTelemetry together: one server span per Connect/gRPC request,
`traceparent` propagated across service calls **and JetStream messages**, pgx instrumented, and
`trace_id`/`span_id` stamped on every log record. Exporter is OTLP; unset endpoint = no export,
ids still generated. [ADR 0006](adr/0006-observability.md). Neither deployment sets the endpoint by
default: Compose takes the overlay `infra/observability/compose.traces.yml` and the cluster
`just k8s-monitoring up`. Waiting for a pool connection has no span of its own.

Metrics are built: `rpc.Observe` counts every Connect/gRPC call by procedure and code and
times it, the default registry adds Go runtime and process metrics, and each service serves
`/metrics` on its internal listener (auth and telegram on their only one). Prometheus scrapes
them from `infra/prometheus/prometheus.yml`. [ADR 0015](adr/0015-prometheus-metrics.md).

Grafana, Loki, Tempo, Alertmanager, their dashboards and alert rules are in
`docker-compose.observability.yml` and `infra/`, with Alloy collecting from either deployment. The
[failure drill](runbooks/failure-drill.md) records what has been proven.

## Local stack

```sh
just tools     # buf, sqlc, air, golang-migrate, golangci-lint, govulncheck (once)
just up        # postgres:5432  seaweedfs:9000 (S3)  nats:4222 (monitor :8222)  prometheus:9095
just install
just dev-apps
cd services/<name> && air
```

## Testing

This table describes what is actually here, not what a Go and Expo repo usually has. Three rows
used to name tools this repo has never depended on, which is worse than an empty row: it sends
someone looking for a harness that does not exist.

| side | tools | notes |
|---|---|---|
| Go unit | stdlib `testing`, no assertion library | handlers are tested against an in-memory `db.Querier` fake, not a database |
| Go race/order | `just check-go` runs `-race -shuffle=on` | the concurrency here is small and load-bearing |
| Go integration | `just check-integration`, against Postgres URLs you supply | capture and tasks stores, family and finance handlers; not part of `verify` |
| TS unit | `node --test` over `*.test.ts`; Vitest in the orchestrator | no Jest, no React Native Testing Library |
| TS components | Storybook stories run by Vitest in Chromium and WebKit, light and dark, with axe errors failing (`just ui-test`); screenshots compared byte for byte (`just ui-visual`) | `packages/ui`; long-text stories under `src/longText` test Ukrainian, a +40% pseudo-locale, a 320 px phone and 200% text; the `pseudo` project runs every other story with pseudo-translated labels and text args through the layout check, without play functions or axe, and an exemption needs a reason (`parameters.pseudo.exempt`) |
| mobile end-to-end | Maestro flows (`just test-mobile`) | `.maestro/flows/` |
| contract | `buf lint`, `buf breaking` against `master` | — |

## Versions and upgrades

Language and tool versions are pinned in `go.work`, `package.json` (`packageManager`,
`engines`) and `docker-compose.yml` image tags and digests. The versions in use after the
December 2026 refresh, and how they compare with the baseline before it, are in
[docs/upgrades/2026-12-final.md](upgrades/2026-12-final.md). Bumping any of them is a change of its own —
`packages/config` and shared `libs/go/*` bumps go through the human gate because their blast
radius is the whole repo (`just impact pkg:@fm/config`).

## Explicitly not in the stack

| rejected | why |
|---|---|
| GraphQL | one contract language is enough; protobuf already generates both sides |
| an ORM (GORM/ent) | sqlc gives typed queries without hiding SQL, and keeps the graph's `PERSISTS_TO` edges extractable |
| Redis | JetStream covers queues/streams; Postgres covers everything else at this scale. The sign-in throttle is in-process for the same reason — one container per service on one box means shared state would be a dependency nothing else needs |
| a monorepo-wide shared Go module | one module per service/lib keeps `go.work` boundaries real |
| Flutter | the existing `*-android` apps are being retired in favour of Expo (see docs/architecture.md) |
| a Telegram bot library | `services/telegram` uses five Bot API methods; a hand-written client keeps the dependency list shorter than the translation layer would ([ADR 0010](adr/0010-telegram-bots.md)) |
