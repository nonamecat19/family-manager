# Family Manager — architectural audit

Date: 2026-10-09  
Repository: `/home/nnc/Projects/family-manager`  
Primary investigation baseline: `4db43e134f6f03ae4cd24d8b4fb57c79823b928c`  
Continuation checkpoint: `23090d7b6477c9d4c888f7a764275984a3ca16cd`

## Assessment

The existing stack is a reasonable foundation for a family-scale product. Keep Expo, Connect/protobuf, Go, Postgres and Compose. The most valuable improvements are consistent authorization, session isolation, durable commands/events, and trustworthy release verification.

The central architectural weakness is that guarantees do not compose across the boundaries already present. Notes has two transports with different authorization. Apps share authentication and query libraries but assemble session lifecycles differently. Database mutations and event publication are separate operations. The release pipeline and knowledge graph imply broader coverage than they actually provide.

Fix the concrete privacy and correctness defects before reorganizing services or changing frameworks. The highest-priority finding is a private-note authorization bypass through legacy REST. A reproduced client refresh race can restore a session after logout. Notes also accepts an expected edit version without enforcing it, allowing stale edits to overwrite newer content. These are localized failures of shared policy, not reasons to replace the stack.

## Scope and confidence

The investigation covered project workflow and ADRs, the dependency graph, service/domain ownership, authentication and authorization, transactions and events, client session/cache/offline behavior, code generation, CI, deployment, recovery and operational configuration. Backend and client investigations ran independently. A separate reviewer verified the notes privacy finding and checked the final report, identifying the missing expected-version enforcement.

Evidence references are relative to the repository root; `path:123` means the relevant implementation begins around that line in the inspected snapshot. Findings are confirmed by static source/configuration tracing unless explicitly marked reproduced. They are not claims that an incident occurred in production.

No production endpoint, database, credentials or infrastructure was accessed. No application code, migration, contract or deployment was changed. I did not run the full `just verify`, Java suite, load tests, or recovery drills. Targeted client tests and a deterministic session-race harness were executed. This is an architecture audit, not a certification that every build/test currently passes.

The workspace was active during the audit. Initially untracked tasks screens and Telegram task files were later committed, and capture work advanced. At continuation I compared the principal finding locations against the initial baseline: notes, auth, family, finance, deployment, graph extractor and the inspected notes client files were unchanged; query keys had an additive capture section. Findings below therefore remain applicable. Initial graph counts are labeled by snapshot, and unfinished tasks/capture rollout is not treated as a production outage. Pre-existing and concurrent work was left untouched.

## Actual architecture

| Area | Implementation |
|---|---|
| Clients | Four Expo apps: finance, recipes, notes, tasks; Go terminal client; Tauri desktop shell for notes |
| Shared client modules | `@fm/auth`, `@fm/api`, `@fm/ui`, `@fm/theme`, `@fm/config`, `@fm/i18n` |
| Go services in `go.work` | auth, family, finance, notifications, recipes, tasks, telegram |
| JVM service | notes: Spring, JPA/Flyway, generated Java protobuf messages, handwritten Connect adapter |
| Developing service | capture: code and schema under development; entrypoint still wires an unimplemented handler and service is absent from `go.work` at continuation |
| Production application images configured | auth, family, finance, notes, notifications, recipes, telegram |
| Data | Separate logical databases in one Postgres instance; NATS JetStream; production recipe objects in R2 |
| Runtime | Caddy and Docker Compose on one VPS, commit-tagged application images, health-based image rollback |
| Development tooling | just, pnpm/Turbo, buf, sqlc, custom graph extraction, backlog/gate tooling and orchestrator package |

The initial regenerated graph contained 837 nodes and 1,205 edges: 8 services, 8 contracts, 180 RPCs, 55 table nodes and 42 migration nodes. These are extractor counts, not a complete architecture inventory. Finance contains 75 RPCs. Capture is omitted as a service; Flyway migration nodes are missing; tables in different databases can collapse under one name. At continuation the existing graph had 837 nodes and 1,203 edges; it still had zero consumer and generation edges. I did not overwrite concurrent graph changes.

```mermaid
flowchart LR
    Apps[Expo and notes desktop] --> Client[Shared auth and API]
    Client --> Edge[Caddy]
    TUI[Go terminal client] --> Edge
    Edge --> Auth[Auth issuer]
    Edge --> Family[Family]
    Edge --> Finance[Finance]
    Edge --> Recipes[Recipes]
    Edge --> Notes[Notes: Connect and REST]
    Edge --> Notify[Notifications]
    Telegram[Telegram adapters] --> Auth
    Telegram --> Family
    Telegram --> Finance
    Telegram --> Recipes
    Telegram --> Notes
    Family --> Events[JetStream]
    Finance --> Events
    Recipes --> Events
    Events --> Notify
    Events --> Finance
    Auth --> PG[Postgres: separate databases]
    Family --> PG
    Finance --> PG
    Recipes --> PG
    Notes --> PG
    Notify --> PG
    Telegram --> PG
    Recipes --> R2[Recipe images]
```

This is a summary of configured production topology, not every call. Tasks/capture are omitted from the deployed path. Several internal callers use generated Connect clients; documentation describing all service-to-service calls as native gRPC on port 9090 is too broad.

## Strengths to retain

- One authentication issuer and shared ES256/JWKS verification, rather than independent token logic in every service.
- A common protobuf contract with generated Go, TypeScript and Java clients.
- Explicit application-level data ownership, typed SQL in Go, and existing transaction interfaces.
- Shared RPC recovery, sanitized internal errors, request IDs and metrics.
- Notes' reusable Connect access policy, JPA optimistic locking for overlapping persistence transactions, and owner-partitioned offline capture storage. These are useful foundations, although stale-client expected versions are not enforced.
- Notifications' deduplication/delivery machinery and authoritative membership revalidation before family fanout.
- Commit-tagged images, bounded logs, health checks, image rollback, database dumps and a restore-drill command.
- ADRs documenting legitimate tradeoffs, including single-host operations and access-token revocation lag bounded by token lifetime.

## Priorities

P0 means a release-blocking privacy defect; P1 means address before expanding reliance or usage; P2 means planned reliability/maintainability work. These are engineering priorities, not formal vulnerability scores. Relative effort: S localized, M several modules, L rollout/data migration; production conditions may change the effort.

| ID | Priority | Finding | Effort |
|---|---|---|---|
| A01 | P0 | Legacy notes REST bypasses private-note permissions | S–M |
| A02 | P1 | Pending refresh can restore logout or replace a newer session | M |
| A03 | P1 | Query caches survive account changes without identity isolation | M |
| A04 | P1 | Java tests are outside the gate authorizing deployment | S–M |
| A05 | P1 | Important events can be lost; membership projections are order-sensitive | L |
| A06 | P1 | Financial commands can duplicate after ambiguous failures | M–L |
| A07 | P1 | Concurrent membership changes can remove the last administrator | M |
| A08 | P1 | Backups do not provide off-host disaster recovery | M |
| A09 | P1 | Release identity excludes runtime configuration and schema compatibility | M |
| A10 | P1 | Graph impact results omit consumers and mix dependency/ownership semantics | M–L |
| A11 | P2 | Logical database ownership is not enforced by credentials | M |
| A12 | P1 | Notes ignores expected edit versions; offline/save lifecycles also need repair | M |
| A13 | P2 | Integration and generated-artifact checks miss important seams | M |
| A14 | P2 | Capacity, monitoring and architecture documentation have drifted | M |

### A01 — Private notes are accessible through legacy REST

**Evidence.** `services/notes/src/main/java/com/example/notesjava/note/api/NoteController.java:28` exposes `/api/notes`. `note/service/NoteService.java:35` lists by family, `:39` reads by family, and `:60`/`:70` update/delete using family-only lookup. `note/repository/NoteRepository.java:21` has no owner/share predicate in its REST search. Notebook operations in `group/service/GroupService.java:32` have the same policy divergence.

Connect-created notes receive an owner at `note/rpc/NotesRpcService.java:268`; Connect checks visibility/edit/management at `:597`. Meanwhile `common/security/SecurityConfig.java:40` generally requires authentication, not note ownership. `infra/Caddyfile:48` blocks metrics paths, while `:51` and `:85` proxy the remaining notes routes. No global policy was found repairing the REST omission.

**Impact.** A different authenticated member of the same family can enumerate/read private-note plaintext, change its title/plaintext and delete the note via REST, even when Connect denies access. REST editing does not update structured blocks, potentially creating divergent representations. This is a same-family privacy bypass, not anonymous access or demonstrated cross-family access. Independent static review confirmed the complete request path; no live exploit was attempted.

**Preferred fix.** Retire unused REST controllers and their redundant mutation path. If compatibility is necessary, route both transport adapters through one application module owning authorization and mutation. Reuse `AccessService`/`AccessPolicy`; copying their conditions into REST preserves the risk of future divergence. Edge route restrictions can provide temporary containment, but should not be the only domain protection.

**Acceptance.** Real HTTP tests with two users in one family: B cannot list/get/update/delete A's private notes through either transport. Read-only shares cannot mutate; edit shares cannot perform owner-only management. Cover notebooks and ownerless legacy rows explicitly.

### A02 — Session work must be guarded by session generation

**Evidence.** `packages/auth/src/session.ts:90` clears tokens and drops the `inFlight` reference. Previously started refresh work still reaches `:159` and unconditionally persists credentials at `:160`. A stale rejected refresh can clear a newer session at `:163`. Storage writes have no generation guard. The Go TUI already serializes refresh/logout through a mutex (`apps/tui/internal/session/session.go:138`, `:187`).

**Reproduced.** Start a deferred refresh, await `end()`, then resolve the old refresh. Against the actual shared module, the harness returned:

```json
{"statusImmediatelyAfterLogout":"anonymous","statusAfterOldRefresh":"authenticated","persistedRefresh":"r2"}
```

This demonstrates both in-memory restoration and rewriting persisted credentials in an in-memory token-store harness.

**Preferred fix.** Introduce a monotonically increasing session generation. Sign-in, logout and principal changes invalidate prior asynchronous work. Refresh captures generation and credential identity and commits only if still current. Guard rejection and finalizer paths too; serialize store writes so an old write cannot finish after a newer clear. Keep refresh single-flight within one generation.

`end()` bounds before-end hooks but waits for remote revocation without a deadline (`:104`). Make local invalidation prompt and remote revoke bounded/best effort. Do not let network availability decide whether the device can finish signing out.

**Acceptance.** Deterministic races: refresh versus logout; old refresh versus B's sign-in; stale rejection versus new sign-in; out-of-order secure-store completion. The newer session or logged-out state must always win.

### A03 — Cache identity must change with the session

**Evidence.** `packages/api/src/provider.tsx:41` memoizes QueryClient independently of identity. Finance, recipes and tasks roots keep ApiProvider mounted as auth state changes (`apps/finance/app/_layout.tsx:87`, `apps/recipes/app/_layout.tsx:85`, `apps/tasks/app/_layout.tsx:87`). Keys omit principal/family (`packages/api/src/queryKeys.ts:69`, `:106`). `packages/api/src/hooks.ts:84` accepts a family ID but uses a constant members key. Default cache retention is 24 hours, freshness 30 seconds; user settings are fresh for five minutes.

**Impact.** A → logout → B within one process can immediately display A's cached data, and fresh entries can suppress B's fetch. This is client-local confidentiality/correctness, not evidence of server authorization bypass. Notes has a local cancel/clear patch on anonymous transition (`apps/notes/app/_layout.tsx:93`), demonstrating divergent policy.

**Preferred fix.** One shared authenticated API lifecycle should create a distinct QueryClient for the session generation/principal/family context, cancel and dispose the previous one, and prevent old mutation callbacks from populating the new cache. Include actual family IDs in family-parameterized keys. Handle principal/family transitions even if status stays authenticated.

TanStack requires changing variables that determine data to be represented in query keys; that supports family-specific keys. Cache replacement is this audit's recommendation for session-wide isolation. [TanStack query keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys).

**Acceptance.** Seed fresh A data, start pending reads/mutations, sign out and sign in as B. A's data never appears, B's requests run, and late A results cannot modify B's state. Repeat for family changes and notes.

### A04 — A green verify does not verify the Java service

**Evidence.** `.github/workflows/verify.yml:15` runs Go, Go lint, TypeScript, contracts, graph and desktop jobs, with no Java job. `justfile:110` defines local verify as `check-go check-ts graph`, omitting CI's contract and desktop checks too. Deployment nevertheless builds notes (`.github/workflows/deploy.yml:35`), and `services/notes/Dockerfile:13` explicitly uses `-x test` for bootJar.

**Impact.** The release gate can be green while Java authorization, migration, persistence or protocol tests fail. Docker compilation provides useful coverage, but is not test execution. A real-Postgres harness already exists at `services/notes/src/test/java/com/example/notesjava/support/AbstractIntegrationTest.java`.

**Preferred fix.** Add a required Java job using the repository Gradle wrapper/toolchain and Docker-backed tests. Define one inventory of mandatory release checks; distinguish platform-specific developer checks instead of claiming equivalence. Test upgrades from an existing schema as well as empty-database startup. Skipping an unavailable optional developer tool must not count as passing a release gate.

**Acceptance.** Intentionally fail a Java test and prove automatic deployment cannot start. Confirm `*IT` classes execute and report totals. Include A01 and A12 regressions in that job.

### A05 — Publication, ordering and recovery must be designed together

**Evidence.** `services/family/internal/handler/handler.go:216` removes membership before publishing at `:226`. `handler/convert.go:30` has a successful no-op publisher; `:32` logs publication failures without propagating them. Finance and recipes have similar helpers. `services/family/cmd/server/main.go:85` continues when initial broker connection fails; the disabled publisher is not replaced merely because NATS later returns. ADR 0003 already prescribes an outbox for correctness-critical events.

Finance uses separate joined/removed consumers (`services/finance/internal/projection/members.go:36`). Joined makes a member active (`:81`); removed deletes the row (`:116`), without comparing event versions. A delayed old join can recreate a removed projection. An outbox alone does not solve ordering.

The shared bus caps delivery at five (`libs/go/events/events.go:150`, `:254`). Its dispatcher catches panics and negatively acknowledges failures without a shared error-reporting callback, and discards acknowledgement errors (`:173`). No repository-managed exhausted-delivery recovery path was found. Exhaustion is not necessarily stream deletion; it requires detection and repair. NATS exposes health/advisory mechanisms that can support this. [NATS JetStream monitoring](https://docs.nats.io/learn/monitoring/jetstream-health).

**Preferred fix.** Start with membership changes:

1. Atomically persist the domain mutation and outbox row in the owning database.
2. Publish through a supervised retrying worker, with stable event IDs and broker acknowledgement before marking delivery.
3. Deduplicate consumer effects: a publisher may crash between acknowledgement and marking the row.
4. Use per-membership versions/tombstones or authoritative reconciliation so old events cannot restore removed state.
5. Measure pending age, retries, delivery exhaustion and projection lag; provide quarantine/replay and periodic repair.

**Alternative.** At this scale, authoritative roster reconciliation may be simpler than rich versioned history. Decide whether events are hints or authoritative state transitions, and make recovery consistent with that decision. Informational events may deliberately remain best effort.

**Acceptance.** Kill the producer after database commit and before publish; restore the broker; observe convergence without repeating the original command. Process remove before delayed join. Inject five failures and verify a visible, recoverable outcome. Do not claim this currently leaks push notifications to former members: notifications independently revalidates membership before fanout.

### A06 — Financial commands need retry identity

**Evidence.** `services/finance/internal/handler/transactions.go:92` inserts a transaction. Response enrichment at `:103` and budget reads at `:107` can fail after that insert commits. `libs/proto/finance/v1/finance.proto:864` has no request idempotency key; `services/finance/internal/db/queries/transactions.sql:1` inserts unconditionally.

**Impact.** Retrying an apparently failed expense/income can create a duplicate. A lost response causes the same ambiguity. Automatic client mutation retry is correctly disabled, but manual retries, bots and future offline delivery remain affected.

**Preferred fix.** Add an optional idempotency key scoped by family, actor and operation, with a request fingerprint and atomically stored result identity. Duplicate keys return the original logical result; changed payload with the same key is rejected. Clients generate the key once per user intent and preserve it over retries. Avoid fallible essential enrichment after commit turning a successful command into an undifferentiated failure.

Start with create transaction and review transfers next. Check existing occurrence/client-ID uniqueness before applying a generic solution everywhere. Additive contract evolution preserves installed clients, whose old requests remain explicitly non-idempotent until upgraded.

**Acceptance.** Concurrent duplicate requests produce one logical transaction; interrupted responses can be retried safely; payload/key mismatches fail; different families cannot collide. Test on real Postgres.

### A07 — Last-admin protection is not serialized

**Evidence.** `services/family/internal/handler/handler.go:248` counts admins and separately removes the leaving member at `:259`. The SQL count/delete are independent (`internal/db/queries/family.sql:39`). Removing another member authorizes the actor at `handler.go:200` before a separate deletion at `:216`.

**Impact.** Two administrators can both see two admins and both leave. Reciprocal removals can both pass authorization before either deletion. This is a code-supported interleaving, not an executed database concurrency experiment.

**Preferred fix.** Every mutation affecting administrator availability should lock the same family row inside `InTx`, recheck actor membership/authority, validate the resulting admin count, mutate and append its outbox event. A transaction without a common serialization point does not by itself prevent write skew.

**Acceptance.** Concurrent leave/removal tests preserve at least one valid admin and reject stale actor authority. Implement alongside A05 so membership and its event commit together.

### A08 — Local backups are not disaster recovery

**Evidence.** `infra/backup.sh:6` defaults to `/var/backups/family-manager`; database dumps and deployment secrets remain local. `infra/README.md:273` explicitly says backups stay on the same disk and R2 lacks independent backup/versioning. `infra/restore.sh:45` offers a scratch drill, but compares row counts against changing live data and exits successfully even when counts differ.

**Impact.** Host/disk loss can remove both primary and backup copies. Listing a dump does not establish application-level recoverability. Independent database dumps are not one coordinated cross-service snapshot; recovery needs reconciliation of references/projections.

**Preferred fix.** Ship encrypted backups off-host, verify checksums/upload completion, separate deletion privileges, and retain signing/encryption keys through a tested recovery procedure. Define acceptable recovery point/time before choosing frequency; the nightly schedule is merely the existing baseline. Restore an isolated complete stack, run application checks and record a machine-readable result. Add an R2 recovery policy and a plan to rebuild projections or restore required event state.

**Acceptance.** Restore users/families, finance records, notes, object references and secrets onto a fresh environment using only off-host materials. Record measured recovery time and newest recoverable timestamp. Never use a destructive production restore as an acceptance shortcut.

### A09 — Release identity must cover more than image tags

**Evidence.** `.github/workflows/deploy.yml:39` builds a verified commit, but `:94` runs the host's existing deploy script with only an image tag. Runtime files are copied manually (`infra/README.md:116`). `infra/deploy.sh:6` uses the resident Compose file and records `.deployed-tag`. Services migrate on startup (`services/family/cmd/server/main.go:77`; notes Flyway at `services/notes/src/main/resources/application.yml:25`). Rollback changes images, not schemas.

Deploy execution is serialized (`deploy.yml:74`), but builds can finish out of order and there is no stale-release check. Serialization prevents simultaneous deployment; it does not establish commit order. GitHub documents that concurrency ordering is not guaranteed. [GitHub workflow concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

Repository gate-check tooling is not invoked by the displayed release workflows, and no workflow environment approval is declared. External repository/branch protections were not inspected; this is not proof that no external approval exists.

**Preferred fix.** Package an immutable release manifest with image digests, configuration revision, service inventory and supported schema compatibility. Deploy the config bundle with its images, keeping secrets separate, and record the whole release. Reject stale automatic releases after a newer descendant is deployed, while retaining an explicit rollback path. Keep expand/contract migrations compatible with the rollback window; make required migration/deploy approvals enforceable. Separate runtime and migration credentials/execution as needed.

**Acceptance.** Demonstrate image-plus-config rollback; race two builds and prevent the older one silently replacing the newer; validate previous-binary/new-schema compatibility; preserve last-good release identity on failure. Probe public RPCs through Caddy as well as container health.

### A10 — The graph is inventory, not yet a safe impact oracle

**Measured at initial regeneration.** Zero dropped edges, but zero `CONSUMES` and zero `GENERATES`. The finance contract impact query returned 94 nodes without Expo apps or `@fm/api`, despite real generated-client usage. There were 133 nodes and 396 edges missing line provenance. At continuation consumer/generation counts remained zero.

**Causes.** `tools/repo-graph/extract.mjs:16` declares relations that are not extracted. `:168` infers contract implementation from a same-named service rather than registered handlers and marks the inference with full confidence. `:215` recognizes `/migrations/`, missing Flyway's `/migration/`. `:218` uses bare table names, merging tasks and notifications `processed_events` despite separate databases. `:285` traverses every incoming relation alike, inflating impact through ownership/catalog links. `:233` reads only root infrastructure Compose rather than production topology. JVM dependency extraction is incomplete.

**Preferred fix.** Keep the graph, but test and narrow its claims. Add actual client/runtime contract-consumption and generation edges; qualify tables by database/schema; recognize Flyway; obtain implementation evidence from registration; represent unknowns honestly. Separate dependency-impact traversal from ownership navigation. Update ontology first. Preserve source/line provenance and mark inference confidence accurately.

A fixture suite should assert known architectural paths. Freshness proves output matches the extractor; zero rejected edges proves type validity. Neither proves completeness or correct impact semantics.

**Acceptance.** Finance contract impact reaches API, finance apps and Telegram consumers; notes Flyway migrations appear; similarly named tables stay distinct; naming alone cannot certify an unimplemented handler. Until repaired, supplement graph checks with direct source tracing for consequential changes.

### A11 — Per-service databases share one powerful identity

**Evidence.** `infra/postgres/init/init-services.sh:4` creates databases owned by the same `POSTGRES_USER`. Production services reuse the username/password (`infra/docker-compose.prod.yml:97`, `:131`, `:166`, `:247`, `:272`). Internal listeners also rely on the Compose network as their trust boundary (`infra/Caddyfile:69`).

**Impact.** Application-level domain separation does not constrain compromised-container database access. A private network reduces external exposure but does not stop a compromised sibling calling trusted internal APIs.

**Preferred fix.** Give each database a distinct least-privilege runtime role, separate migration/owner roles and explicit grants. Review default CONNECT/schema privileges; creating different usernames alone is insufficient. PostgreSQL distinguishes ownership from object permissions, supporting this separation without replacing the database. [PostgreSQL privileges](https://www.postgresql.org/docs/current/ddl-priv.html).

Next inventory privileged internal methods accepting identity arguments and add scoped service authentication where warranted. Network segmentation can reduce reachable peers. This does not require a service mesh.

**Acceptance.** Runtime roles cannot read/alter other domains or perform DDL; migrations work through their dedicated role; untrusted siblings cannot invoke privileged identity-bearing internal operations. Roll credentials with an explicit reversible sequence.

### A12 — Notes needs enforced edit versions and durable local state

**Evidence.** `libs/proto/notes/v1/notes.proto:221` carries `expected_version`, and clients submit it. `services/notes/src/main/java/com/example/notesjava/note/rpc/NotesRpcService.java:279` never reads it before replacing content. JPA `@Version` in `common/persistence/BaseEntity.java:26` protects overlapping database transactions, not stale clients arriving after another edit commits: the new request loads the current entity and overwrites it. Generic runtime failures map to INTERNAL (`common/connect/ConnectController.java:91`), whereas the editor expects ABORTED for conflicts.

On the client, `apps/notes/components/editor/useNoteDraft.ts:67` sends without serializing pending saves. Debounce can dispatch again before the prior response updates the version (`:96`); unmount only clears the timer (`:148`). Explicit in-app navigation buttons flush, but that does not guarantee hardware-back/background/process-death durability.

Separately, offline capture identifies ownership via `getAccessToken()` (`apps/notes/components/offline/queue.ts:99`). Expired credentials plus transient refresh failure returns null while keeping authenticated state (`packages/auth/src/session.ts:157`). Capture rejects a missing owner (`queue.ts:185`), and ownership resolution does not depend on reconnection. An offline restart near token expiry can disable offline capture.

**Preferred fix.** Enforce expected version inside the server transaction, retain optimistic locking for simultaneous writes, map conflicts to ABORTED, and return the version corresponding to the committed update. Define zero-version compatibility and explicit-overwrite semantics rather than making every write silently unconditional. Add one in-flight save per note with coalesced edits, generation-guarded completion and durable local drafts.

Use stable locally restored session identity for local queue ownership, reserving fresh server-verified credentials for upload. Preserve owner validation, serialized queue persistence, generation guards and persistent client IDs.

**Acceptance.** A and B read version N; A saves; B later submits N and gets a conflict without overwriting A. Test simultaneous writers, returned versions and overwrite policy against Postgres. Start offline with expired credentials, capture, reconnect and upload only as the correct owner. Delayed responses, system back and process restart must preserve recoverable edits and accurate save state.

### A13 — Tests need to cross the seams where failures occur

**Evidence.** Finance handler fakes directly execute transaction callbacks (`services/finance/internal/handler/fake_test.go:68`), so they cannot verify rollback/isolation. Tasks' real database test skips without `TASKS_TEST_DATABASE_URL` (`services/tasks/internal/store/tx_test.go:17`); the displayed CI does not provision it. Java has real-Postgres tests but is outside verify. Several app test scripts are successful placeholders (`apps/finance/package.json:13`, recipes/tasks equivalents); `packages/ui/package.json:15` delegates coverage to consuming apps.

Maestro flows exist under `.maestro/flows/`, and Telegram has e2e tests. It would be incorrect to say end-to-end tooling is absent. These are outside the displayed mandatory verify workflow. Notes has focused offline-store tests. The missing coverage concerns session/provider/editor and persistence/concurrency integration.

Generated source drift is not checked by regenerating in CI. Several remote plugins in `libs/proto/buf.gen.yaml` and `buf.gen.java.yaml` are unpinned; `justfile:79` installs several tools at latest. Wire compatibility does not prove SDK freshness. Breaking checks against current master also need an appropriate baseline on direct master pushes, where master may already include the change.

**Preferred fix.** Preserve fast unit tests. Add a small mandatory Postgres suite for A06/A07/A12, real-broker failure/replay cases for A05, Java HTTP policy tests for A01, and shared-provider lifecycle tests for A02/A03. Add selected device flows for account switching and note persistence. Required integration environments should fail explicitly when missing. Pin generators, regenerate and require a clean diff, and compare contracts with a meaningful previous/released baseline.

**Acceptance.** Each serious defect has a failing regression before its fix. CI records actual integration execution rather than silent skips. Stale SDKs and incompatible released contracts fail independently of compilation. Broad component snapshot coverage is not the goal.

### A14 — Budgets, monitoring and documentation must describe reality

**Evidence.** Production container memory ceilings sum to 1,888 MiB, while `infra/README.md:214` describes a 1.6 GiB VPS. Its table still treats notes as a 160 MiB Go process; actual production notes is a 448 MiB JVM container. Limits are ceilings, not reservations or measured consumption, so this does not prove an OOM incident; simultaneous-at-limit operation has no host headroom. Postgres allows 50 connections, while services generally pass only a URL to `database.Connect`, leaving pools without an explicit deployment-wide budget (`libs/go/database/database.go:27`).

Metrics and a Prometheus scrape file exist, but production Compose contains no Prometheus collector. An external collector may exist; it was not inspected. `docs/stack.md` labels tracing unbuilt and later describes it as implemented; it lists Postgres 16 while production uses 18. Notes documentation contains superseded capability/implementation descriptions.

**Preferred fix.** Measure memory, swap, CPU and connection use under the actual service mix, including backup/deploy peaks. Set explicit pool limits with administrative/migration headroom. Choose capacity adjustment or runtime consolidation based on measurements. Generate or validate the service inventory against configuration.

Deploy or identify the collector and alert on off-host backup completion/age, disk space, health, connection saturation, outbox age and exhausted delivery. Add distributed tracing later when specific incidents show request-ID logs are insufficient. Distinguish intended ADR decisions, implementation and deployed state.

**Acceptance.** Every process fits a documented capacity budget with headroom; alerts are exercised; a failed backup or stopped consumer becomes visible without manually tailing logs. Architecture docs agree with validated configuration.

## Structural improvements after correctness

### Centralize session policy, keep product UI local

Four roots independently assemble refresh/revoke transport, provider ordering, routing, fonts and push registration. Notes' unique cache teardown is evidence that common policy has already diverged. Extract a shared application/session module with a small interface for configuration and product extensions. It should own identity generation, cache lifetime, transport cancellation/deadlines and native foreground/network lifecycle. Apps retain navigation, language, theme and domain UI.

Representative hooks discard query cancellation context (`packages/api/src/hooks.ts:57`). TanStack supplies AbortSignal, but transport cancellation requires consuming it. [TanStack cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation). The client obtains tokens proactively but does not implement general unauthenticated-response recovery (`packages/api/src/client.ts:30`): document this accurately or add bounded single-flight recovery. Avoid general mutation replay; use A06 or prove rejection happened before execution.

Organize the broad API package into cohesive domain exports while sharing transport/session policy. Preserve import compatibility during extraction. Moving every feature component into `@fm/ui` to satisfy “screens only” would weaken the design system. Promote code when multiple apps need the same behavior, not to minimize app directory size.

### Preserve domain ownership; reassess process boundaries with measurements

| Option | Appropriate trigger | Benefits | Costs/conditions |
|---|---|---|---|
| Harden existing services — recommended now | Need correctness and operational confidence | Smallest migration risk, preserves working contracts/code | Finish reliable events, release checks, capacity and recovery |
| Consolidate selected Go modules into fewer processes | Fixed per-process/pool/operational overhead dominates measured cost | Fewer containers and startup relationships with logical domains retained | ADR needed; revise no-cross-service-import conventions carefully; do not share tables indiscriminately |
| Keep Java notes as a first-class runtime | Its functionality and tests justify maintenance cost | Avoids migration, retains implemented behavior | Requires JVM CI, resource budget and protocol/policy conformance |
| Port notes incrementally to Go | Measured savings justify migration risk | More shared server infrastructure | Preserve numeric IDs, legacy rows, blocks, sharing and versions; golden contract tests and reversible rollout required |

There is no evidence here that Kubernetes, Kafka, GraphQL, a new ORM or a service mesh would solve the immediate issues more economically. A complete monolith rewrite would defer known bugs behind a large migration. Avoid further service proliferation until existing durability/recovery guarantees are credible. A domain does not automatically need a separate process.

### Treat handwritten Connect support as a maintained protocol adapter

Notes supports binary protobuf and JSON unary requests, bounded reads and sanitized unexpected errors (`services/notes/src/main/java/com/example/notesjava/common/connect/ConnectController.java:38`). Preserve those safeguards. Add cross-language golden tests for unknown fields, malformed input, authentication errors, body limits and content types. Protocol behavior is more than protobuf serialization; define the supported subset against the [Connect protocol reference](https://connectrpc.com/docs/protocol/).

Retiring legacy REST and unifying authorization is higher value than rewriting this adapter first. If broader protocol behavior becomes necessary, evaluate an established implementation against concrete needs in an ADR.

## Execution roadmap

1. **Privacy and session isolation.** Fix A01, A02 and A03, then A12's expected-version enforcement. Backend authorization and client lifecycle can proceed independently, with one integration owner. Add regressions and the Java gate before declaring these release-ready.
2. **Recoverability and release control.** Establish off-host restore proof, complete release identity, mandatory checks and meaningful contract baseline. Preserve required human gates for actual deployments/migrations; do not invent extra approval for ordinary code fixes.
3. **Durable domain commands.** Implement membership locking and membership outbox together. Add ordering-safe consumers/reconciliation and failure recovery. Keep financial idempotency as one sequential proto → codegen → server → clients slice.
4. **Trustworthy enforcement.** Repair graph semantics, isolate database roles, pin generation and require real integration execution. Supplement impact results with source tracing until the graph is complete.
5. **Client durability and simplification.** Complete offline startup/drafts, shared app runtime and domain API organization. Tune capacity and reconsider process granularity only after measurements.

Every unit should identify the invariant protected, actual consumers, compatibility/rollback implications, and an executable acceptance check. Do not create one sprawling “architecture cleanup” change.

## Verification record

| Check | Result and limit |
|---|---|
| Initial `just graph` | 837 nodes, 1,205 edges, zero dropped edges |
| Initial `node tools/repo-graph/extract.mjs --check` | Passed; also confirmed independently; semantic gaps still exist |
| Contract/package impact queries | Confirmed missing client paths and the limitations in A10 |
| `node --test 'packages/auth/src/*.test.ts' 'apps/notes/components/offline/*.test.ts'` | Five test files passed under the local runner |
| Deferred refresh/logout harness against actual SessionManager | Reproduced credentials restored after logout |
| Independent notes privacy review | Confirmed same-family REST bypass by complete static tracing |
| Independent report review | Corrected an overstatement about edit-version protection and added the actual server gap in A12 |
| Continuation diff review | Principal finding implementations unchanged; additive capture query keys did not fix identity isolation |

Passing existing tests does not contradict A02: they do not exercise that interleaving. Reproduce it from the repository root without network access or real credentials:

```sh
node --input-type=module - <<'JS'
import { SessionManager } from './packages/auth/src/session.ts';
let saved = null, finish, started;
const ready = new Promise(resolve => { started = resolve; });
const store = {
  read: async () => saved,
  write: async tokens => { saved = tokens; },
  clear: async () => { saved = null; }
};
const manager = new SessionManager(store, () => {
  started();
  return new Promise(resolve => { finish = resolve; });
}, () => 1000);
await manager.set({accessToken: 'a1', refreshToken: 'r1', expiresAt: 1000});
const pending = manager.ensureFresh();
await ready;
await manager.end();
const before = manager.status();
finish({accessToken: 'a2', refreshToken: 'r2', expiresAt: 999999});
await pending;
console.log({before, after: manager.status(), persistedRefresh: saved?.refreshToken});
JS
```

The initial graph regeneration changed only metadata. After structural comparison, its audit-only churn was restored and freshness rechecked. Later graph modifications belong to concurrent work and were not overwritten. Full-project verification, live security testing and production restore/load testing remain outside this audit's executed scope.

## Final judgment

Invest in consistent policy and observable recovery across existing modules. One authorization implementation for all notes transports, one session lifecycle for clients, atomic/recoverable domain commands, and one complete release identity will remove more risk than new infrastructure or directory reshuffling. The project already has many necessary pieces; the next stage is proving that their guarantees hold together under failures, account changes, stale clients and concurrency.
