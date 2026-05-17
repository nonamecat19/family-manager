# Performance optimization audit

Date: 2026-10-09  
Scope: runtime performance plus builds, CI, images, bundles, and developer feedback loops  
Mode: static source audit with local repository-size observations; no production traces or representative load test were available

## Executive summary

The repository already has a useful RPC latency histogram and several well-designed paginated paths, notably the finance transaction feed and capture inbox. The largest confirmed runtime defect is the recipes list path: it returns every matching recipe and performs two additional SQL queries for each result. Tasks and notes cap or fetch data differently, but neither has end-to-end continuation for its primary list. These server limits meet mobile screens that either render with `ScrollView` or nest a `FlatList` inside one, so memory and render cost can still grow with household history.

Delivery performance has an equally concrete issue. The root `.dockerignore` excludes only four paths while this working tree is approximately 13 GB, including a 4.0 GB root `node_modules`, three approximately 2.5 GB Android build trees, a 532 MB local pnpm store, and a 232 MB `dist` directory. Those files are irrelevant to Go and Java service images but remain eligible for Docker context traversal. Turborepo also treats every proto file and the root `.env` as global inputs, invalidating unrelated TypeScript work, while Go verification serially performs build, vet, and race tests for every workspace module.

The immediate strategy is baseline-first: establish reproducible datasets, device profiles, budgets, and query-count assertions; fix the confirmed unbounded and `2N+1` paths; then tune cache, worker, database, app, and delivery behavior only against measurements. No production SLO can be asserted from this audit alone.

## Classification

- **Confirmed issue**: the source establishes unbounded work, repeated work, or avoidable invalidation independent of production traffic.
- **Structural risk**: the design can degrade with scale, but representative measurements are needed before choosing a fix.
- **Measurement gap**: the system does not expose or enforce the data needed to decide safely.

## Findings

| ID | Priority | Class | Finding | Evidence | Required treatment |
|---|---|---|---|---|---|
| P01 | P0 | Measurement gap | There are no checked-in runtime, mobile, bundle, image-build, or CI performance budgets and no reproducible representative dataset. | RPC metrics exist, but only request count and duration are registered in `libs/go/rpc/metrics.go:14`; `just verify` runs correctness checks only in `justfile:110`. | Create one repeatable harness and budget manifest before accepting optimization claims. |
| P02 | P0 | Confirmed issue | `ListRecipes` is unbounded and performs two child lookups per returned recipe, producing `2N+1` SQL calls. | The query has no `LIMIT` in `services/recipes/internal/db/queries/recipes.sql:12`; the handler calls `loadIngredientsAndSteps` inside the result loop at `services/recipes/internal/handler/handler.go:345`. | Add cursor pagination, return list summaries, bulk-load any required children, and enforce query-count and latency budgets. |
| P03 | P0 | Confirmed issue | Task history is unbounded; completed tasks are sorted in process after the database returns all rows. | `ListTasks` has no continuation or `LIMIT` in `services/tasks/internal/db/queries/tasks.sql:37`; completed rows are sorted in Go at `services/tasks/internal/handler/tasks.go:60`; the contract exposes only a filter at `libs/proto/tasks/v1/tasks.proto:82`. | Add stable server-side ordering and cursor pagination, then connect it to an unnested virtualized list. |
| P04 | P0 | Confirmed issue | Notes accepts a page size but exposes no cursor or next-page token, and its principal list renders grouped rows through `ScrollView`. | `ListNotesResponse` contains only repeated notes at `libs/proto/notes/v1/notes.proto:217`; the app maps every grouped note under `ScrollView` at `apps/notes/app/(app)/_layout.tsx:963`. | Add stable continuation semantics and virtualize the grouped list while preserving offline queued rows. |
| P05 | P0 | Confirmed issue | The tasks screen nests `FlatList` inside a vertical `ScrollView`, preventing the list from owning the scroll viewport and undermining virtualization. | The nested list begins at `apps/tasks/app/(app)/index.tsx:110` and its parent `ScrollView` closes at line 119. | Make one virtualized list own scrolling and move filters/header into list components. |
| P06 | P0 | Confirmed issue | Docker service builds can traverse large unrelated local artifacts because `.dockerignore` omits root dependencies, Android outputs, local stores, exports, and APKs. | `.dockerignore:1` contains only four entries. The audited working tree measured about 13 GB, including 4.0 GB `node_modules`, three 2.5 GB Android trees, 532 MB `.pnpm-store`, and 232 MB `dist`. | Shrink the context with explicit exclusions and add a deterministic context-size regression check. |
| P07 | P1 | Structural risk | The shared Query client retains inactive entries for 24 hours, while several mutations invalidate the entire cache. This can amplify retained data and refetch work as scopes and filters accumulate. | `gcTime` is 24 hours at `packages/api/src/provider.tsx:21`; unscoped invalidation appears in `packages/api/src/hooks.ts:143`, `:152`, and `:161`. | Complete architecture unit A03 first, then measure retained entries and network calls before setting per-domain cache policies. |
| P08 | P1 | Measurement gap | Server RPC duration is visible, but database wait/query time, pool saturation, outbound RPC time, worker batch duration, and queue age are not consistently exposed. | The shared registry defines only request count and duration in `libs/go/rpc/metrics.go:14`; database configuration exposes `MaxConns` but services instantiate it with URL-only configuration. | Add low-cardinality telemetry and use it to set budgets; coordinate database capacity with architecture unit A14. |
| P09 | P1 | Structural risk | Finance aggregation endpoints repeatedly scan and group transaction ranges. The feed is correctly cursor-paginated and indexed, but aggregate plans are unverified at realistic cardinalities and filter combinations. | Feed indexes are declared in `services/finance/internal/db/migrations/000001_init.up.sql:118`; aggregate queries repeat range/filter joins in `services/finance/internal/db/queries/transactions.sql:78`. | Seed representative histories, capture `EXPLAIN (ANALYZE, BUFFERS)`, and add only evidence-supported indexes or summaries. |
| P10 | P1 | Structural risk | Background workers have different polling, batching, retry, and external-call patterns without a shared throughput or backlog budget. | Tasks, notifications, and Telegram each own ticker/poll loops; existing Prometheus metrics cover RPC handlers rather than worker age and throughput. | Benchmark worker catch-up behavior, expose queue age and batch outcomes, and bound concurrency and retry after architecture unit A05 defines durable semantics. |
| P11 | P1 | Confirmed issue | Turborepo globally invalidates tasks for any proto change and the root `.env`, regardless of whether a package consumes that input. | `globalDependencies` contains `libs/proto/**` and `.env` at `turbo.json:4`; typecheck and test also depend on upstream builds at lines 10 and 14. | Replace global invalidation with task- or package-specific inputs and verify correctness with changed-file cache tests. |
| P12 | P1 | Confirmed issue | Go verification serially runs build, vet, and race tests for every module, duplicating package loading and leaving independent modules idle. | The module loop is sequential at `justfile:36`; each iteration runs all three commands at line 41. | Benchmark safe module sharding or command consolidation without removing race coverage. |
| P13 | P1 | Measurement gap | CI does not record job duration baselines, cache-hit rates, bundle sizes, image context size, or a performance comparison artifact. | The workflow runs six correctness jobs in `.github/workflows/verify.yml:15` but has no performance-reporting step. | Add a non-flaky reporting gate after budgets stabilize; keep infrastructure/workflow changes human-gated. |
| P14 | P2 | Structural risk | Mobile startup and bundle behavior are not budgeted across four Expo apps that share fonts, UI, API, auth, SDK, and NativeWind configuration. | Every app exports all platforms, and no workflow records Expo export size or reference-device startup metrics. | Measure per-app release exports and reference-device startup, then apply route/module deferral only where profiles show benefit. |

## Positive controls already present

- Finance transactions and capture lists use cursor-based infinite queries, providing patterns to reuse.
- `rpc.Observe` uses bounded procedure and code labels and records server request duration.
- Finance has composite feed and filter indexes rather than relying only on primary keys.
- Notes caps page size, and note access calculation bulk-loads direct and notebook shares for a collection.
- Dockerfiles use BuildKit cache mounts for Gradle and dependency-first layers for Go modules.
- CI already separates Go, lint, TypeScript, contracts, graph, and desktop jobs.

## Measurement contract

Unit P01 must define the exact budgets. Until it runs on representative fixtures, these are provisional guardrails rather than production SLOs:

| Surface | Reference workload | Initial guardrail |
|---|---|---|
| RPC reads | 10 concurrent clients, seeded household data | p95 under 250 ms and error rate under 1% |
| RPC writes | 5 concurrent clients, normal payloads | p95 under 500 ms and error rate under 1% |
| List query count | first and subsequent pages | constant query count per page; no growth with result count |
| Database | representative peak | pool wait p95 under 25 ms; no sustained saturation |
| Worker recovery | 10,000 queued events/items | backlog decreases monotonically with bounded errors and memory |
| Mobile cold start | reference Android release build | median under 2.5 s, p95 under 3.5 s |
| Mobile list | 1,000 lightweight rows or domain-equivalent fixture | no unbounded mounted-row growth; interaction frame rate at least 55 fps on reference device |
| JS export | release export per app | no unexplained increase above 5% from recorded baseline |
| Docker context | root service build context | under 250 MB on a clean developer checkout with dependencies installed |
| Local verify | fixed machine profile, warm caches | no regression above 10%; optimization units target at least 20% where delivery speed is their purpose |

## Blast radius

The graph was current at audit time. The relevant reported blast radii are:

- `pkg:@fm/api`: four direct app dependents.
- `pkg:@fm/ui`: four direct app dependents.
- `app:finance`, `app:notes`, `app:recipes`, and `app:tasks`: zero inbound dependents.
- `service:recipes`: 30 graph nodes.
- `service:tasks`: 48 graph nodes.
- `service:finance`: 94 graph nodes.
- `service:notes`: 29 graph nodes.
- `golib:rpc` and `golib:database`: 230 graph nodes each.
- `infra:postgres`: 260 graph nodes.

Service counts are conservative and currently overstate some cross-service table relationships because same-named logical-database tables are collapsed. Architecture unit A10 owns that graph repair. The backlog therefore uses explicit file ownership and contract consumers in addition to graph counts.

## Task graph

```text
               ┌─ p02 Go telemetry ─── p08 workers ─────────────────────────┐
               ├─ p03 notes telemetry ──────────────────────────────────────┤
p01 baselines ─┼─ p04 recipes list ─── p09 recipes app ─────────────────────┤
               ├─ p05 tasks list ───── p10 tasks app ───────────────────────┼─ p15 regression gate
               ├─ p06 API cache ─┬──── p11 finance app ─────────────────────┤
               ├─ p07 finance SQL┘                                          │
               ├─ p12 notes list/app ───────────────────────────────────────┤
               └─ p13 Docker context ── p14 build/verify graph ─────────────┘
```

The contract-to-generated-code-to-service-to-client sequences in P04, P05, and P12 must each stay with one owner. P02 and P03 can proceed independently. P09, P10, P11, and P12 own disjoint app trees after their upstream data-path units. P13 and P14 are delivery work and do not read service optimization outputs. P15 is the only workflow gate and runs last.

## Coordination with architecture audit 0006

- A03 owns session/family cache isolation. P06 starts only after A03 is complete and owns performance tuning, not security isolation.
- A04 and A13 own Java test enforcement and seam checks. This audit does not duplicate them.
- A05 owns durable and order-safe event delivery. P08 may tune throughput only after those semantics are stable.
- A10 owns graph correctness. Performance tasks must not infer ownership from collapsed table nodes.
- A14 owns infrastructure resource and connection budgets. P02 supplies measurements; it does not choose production capacity independently.

## Exit criteria

The performance program is complete when the baseline harness is reproducible, P0 paths are bounded end to end, accepted optimizations include comparable before-and-after evidence, `just verify` remains green, the final performance gate reports budgets without machine-noise flakiness, and human-gated workflow, shared dependency, migration, or infrastructure changes have been reviewed.
