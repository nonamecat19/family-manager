# ADR 0026 — `services/notes` is a Go service; the Spring service is retired

- Status: accepted
- Date: 2026-12-09
- Supersedes: [0012](0012-notes-connect-java.md) (the Spring implementation of `notes.v1`)
- Keeps: [0022](0022-localization.md) (errors as reason codes), [0023](0023-notes-sync.md) (block
  operations, merge, trash, versions, change feed)
- Brief: [0015](../briefs/0015-notes-in-go.md), backlog `docs/backlog/0015-notes-in-go.json`

## Context

ADR 0012 put `notes.v1` on the Spring service because that service already existed and the contract
had nobody serving it. Since then the Java service grew to the whole contract: 35 procedures, 17
Flyway migrations over 17 tables, a transactional outbox, a member-revision projection, private
attachments and the block merge of ADR 0023. It is the only JVM process in the repo. It carries its
own copies of what `libs/go` already gives every other service (JWT verification, interceptors,
request ids, metrics, pool, events, storage), a Java SDK, a Gradle build, a JVM CI job, a JVM
dashboard and alerts. Every cross-cutting change since 0012 had to be made twice, once in Go and
once in Java, and several regressions (E47, E48, E51) were found in the second copy.

The alternative 0012 rejected, "rewrite notes as a Go service", is now cheaper than keeping the
second stack: the contract is fixed, the data model is fixed, and the behaviour can be pinned by a
black-box suite before the switch.

## Decision

`services/notes` becomes a Go service built like the others: `cmd/server`, viper config,
connect-go handlers, sqlc, the `libs/go/database` migrator, `libs/go/*` for every shared concern, and
a `go.work` member. Users and clients notice nothing.

### Same database, same tables
The Go service adopts the schema Flyway left behind in the `notes` database. It does not migrate,
copy or reshape data.

- **One baseline file.** The first Go migration reproduces `V1`–`V17` as one file, not 17 files that
  mirror them. Once the Flyway history is gone it adds nothing, and 17 files would invite edits to
  migrations that must never change. If the Java service gains a `V18` before the cutover, the
  baseline follows it and the snapshot test (below) fails until it does.
- **A no-op on the existing database.** When `flyway_schema_history` exists, the baseline checks that
  its latest successful version is the one the baseline reproduces and then creates nothing; any
  other version fails the migration and stops the service. On an empty database it creates the full
  schema, including the `pg_trgm` extension, the search functions and the triggers.
- **The schema snapshot.** `services/notes/internal/db/schema.sql` is a `pg_dump --schema-only` of a
  local database migrated by the Java service's own Flyway, normalised only in ways a test repeats
  (comment and `\restrict` lines dropped, `public.` removed so the graph extractor does not read a
  `public` table). sqlc reads it; nothing applies it. A test dumps a Flyway-migrated database and a
  database built from the raw `V1`–`V17` files and compares both with the snapshot byte for byte.
- `flyway_schema_history` is dropped only by a later, separately gated migration (g53) after the
  cutover has held and the Java tree is deleted.

### Same ids
`bigint` ids stay, rendered as decimal strings on the wire. UUID note ids would break stored client
state (0012, consequences) and are out of scope.

### Same wire
- connect-go serves binary protobuf and proto3 JSON natively; the procedure paths are the generated
  `notesv1connect` paths, which are the paths the Java controller matched.
- **Error codes and reason codes match the Java service exactly.** Apps word errors from the
  `common.v1.ErrorReason` detail (ADR 0022), so every reason the Java service sends is sent by Go
  with the same Connect code and the same params (`field`, `max` for `text_too_long`). Errors that
  carry no reason in Java carry none in Go. The table lives in
  `services/notes/internal/handler/errors.go`; a test reads the Java sources while they exist and
  fails if a reason or its code differs.
- Four differences are deliberate and harmless to clients, which read the code from the JSON body:
  - an unexpected failure goes through `rpc.Internal` (ADR 0008), so it carries the `internal`
    reason and a `ref`, where Java sent a bare `internal` with no detail. `@fm/api` already shows
    the reference for it.
  - connect-go sends HTTP 400 for `failed_precondition`, where the Java controller sent 412. Clients
    read the code from the body; the parity suite compares codes, not statuses, for this one case.
  - a missing or invalid token answers a Connect `unauthenticated` JSON error, where Spring Security
    answered 401 with `application/problem+json`. connect-es maps both to `Unauthenticated`.
  - a procedure name `notes.v1` does not declare answers HTTP 404 from the mux, where the Java
    controller answered `unimplemented`. Generated clients only call declared procedures.
- The request body cap stays 12 MiB (`connect.WithReadMaxBytes`), answering `resource_exhausted`.
- A NUL in any string field answers `invalid_argument` with the same message, through
  `rpc.RejectNUL`.

### Shared concerns come from `libs/go`
Auth interceptor (JWKS, ES256, issuer and audience when set), `rpc.Recover` → `rpc.Observe` → auth →
`rpc.RejectNUL`, logger with request id, `database.Connect` and the service's `store.InTx`,
`events` for NATS, `storage` for both buckets, Prometheus on the internal listener (`:9090`). Nothing
is re-implemented in the service.

- **The outbox** follows `services/family/internal/outbox`: `libs/go/events` publishes but has no
  relay, and the notes outbox table (`note_event_outbox`) is the one Flyway created.
- **sqlc runs with `emit_interface: false`**, so units that add queries for different areas touch
  disjoint generated files instead of one shared `querier.go`.
- **Configuration reads the same `NOTES_*` names** the Java service reads (`NOTES_DB_URL`,
  `NOTES_DB_USER`, `NOTES_DB_PASSWORD`, `NOTES_DB_MAX_CONNS`, `NOTES_JWKS_URL`, `NOTES_ISSUER`,
  `NOTES_AUDIENCE`, `NOTES_NATS_URL`, `NOTES_STORAGE_*`, `NOTES_ATTACHMENTS_BUCKET`,
  `NOTES_CORS_ALLOWED_ORIGINS`, `NOTES_LOG_JSON`), so the switch changes the image and not the
  environment. `NOTES_DB_URL` is accepted in the JDBC form (`jdbc:postgresql://host:port/db`) and
  combined with the user and password; `NOTES_DATABASE_URL`, a plain Postgres URL, wins when set.
  Go-only settings (`NOTES_HTTP_PORT`, `NOTES_GRPC_PORT`, `NOTES_MIGRATE_MODE`, `NOTES_LOG_LEVEL`)
  get the defaults of the other services.

### The REST API is not ported
`/api/notes` and `/api/groups` have no callers in `apps/`, `packages/`, `services/telegram` or
`tools/`. They end with the Java tree.

### A parity suite decides
A black-box Go suite in `services/notes/parity`, behind the `parity` build tag so `go test ./...`
does not run it, drives every procedure over HTTP against a base URL. It runs against the Java
service first, then unchanged against the Go service. It compares **raw JSON bodies**, not only
decoded messages, so Java-specific JSON details a client might depend on (fields printed with default
values, `int64` as a string) are caught. Merge parity uses golden fixtures recorded from the Java
`NoteMerge` before it is deleted.

### Side by side, then switch
The Go module lives in `services/notes` beside the Gradle tree (`cmd/`, `internal/`, `db/`,
`parity/` next to `src/`); neither build reads the other's files. The image switches in one commit;
the Java tree is deleted in a later one. Until that delete, rollback is redeploying the previous
image, because the schema is unchanged. The runbook is
[docs/runbooks/notes-go-cutover.md](../runbooks/notes-go-cutover.md).

## Alternatives

- **Keep Spring.** No port risk, but the second stack keeps costing every cross-cutting change, and
  the JVM CI job, dashboard and SDK stay.
- **17 baseline files mirroring Flyway.** Easier to diff against the Java tree while it exists, but
  the files become dead history the day `flyway_schema_history` is dropped, and they look editable.
- **A fresh Go schema with a data migration.** Lets the Go code pick its own types (UUIDs, enums),
  but turns a port into a data migration on production data and breaks client state.
- **Compare decoded messages only in the parity suite.** Simpler, and blind to the JSON details the
  apps actually parse.
- **Change `notes.v1` where Go and Java disagree.** Contradicts the brief's non-goal; differences are
  fixed in Go.

## Consequences

- `service:notes` becomes a `gomod` service in the graph once it is in `go.work` (g36); the JVM
  discovery in `tools/repo-graph/extract.mjs`, `sdk/java`, `check-java`, the Java CI job and the JVM
  dashboard go after the cutover (g46–g52).
- The baseline and the later `flyway_schema_history` drop are migrations on production data and stay
  behind their gates; the production cutover is the owner's call.
- The snapshot test pins the schema to the Java migrations while both exist; after the Java delete
  the baseline migration is the schema's only source.
- Error wording stays on the clients; a reason added to Go must also be added to the client catalogs.

## Amendment (2026-12-11, E66)

The owner waived the production restore and cutover (g44, g45): the apps are on a dev version and
the database does not matter. g46–g53 removed the first runtime's sources, its SDK, its CI job, its
checks, its graph discovery and its dashboards, and migration `000002_drop_flyway_history` drops
the old history table. The baseline still adopts a database left at its last version, and the
snapshot test now pins the schema to `internal/db/schema.sql` and the baseline alone.
