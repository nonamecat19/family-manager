# 0015 — Notes in Go: retire the Spring service

## Goal
`services/notes` is a Go service built like the other eight: `cmd/server`, viper config, connect-go handlers, sqlc, golang-migrate, `libs/go/*`, a `go.work` member. It serves the whole `notes.v1` contract with the same ids, data and events as today. After the cutover the repo holds no JVM backend: no Gradle, no `sdk/java`, no `check-java`, no Java CI job. Users notice nothing. Every note, notebook, share, comment, version, attachment and change-feed cursor that exists before the switch still works after it.

## What exists
- A Spring Boot 4 / Java 26 service, about 7,200 lines in `src/main` and 55 test classes. ADR 0012 records why it was built in Spring.
- It implements every `NotesService` rpc, 35 in total, through a hand-written Connect controller that speaks both binary protobuf and proto3 JSON.
- It has 17 Flyway migrations (`V1`–`V17`) over 17 tables in the `notes` database. Ids are `bigint`, rendered as decimal strings on the wire.
- It publishes `notes.note.shared` and `notes.comment.added` through `note_event_outbox` and `EventRelay`. It consumes `family.member.joined` and `family.member.removed` into `notes_member_revisions`.
- It stores attachments in a private bucket (`notes-attachments`) and images in `notes` via MinIO.
- Block merge lives in `note/merge`: `NoteMerge`, `NoteDocument` and `InlineFormatting` (ADR 0023). This is the part where a port can silently lose text.
- It also has a REST API (`/api/notes`, `/api/groups`). Nothing in `apps/`, `packages/`, `services/telegram` or `tools/` calls it.

## Design (to be fixed in a new ADR that supersedes 0012, unit 1)
- **Same database, same tables.** The Go service adopts the schema Flyway left behind and does not migrate the data. Its first golang-migrate migration is a baseline: the exact current schema, written so it is a no-op on a database that already has `flyway_schema_history` at the last Flyway version (`V17` now; if the Java service gains another before the cutover, the baseline follows it), and a full create on an empty one. `flyway_schema_history` is dropped only in a later, separately gated migration after the cutover has held.
- **Same ids.** `bigint` ids stay decimal strings. Moving to UUIDs is a breaking change for stored client state and is out of scope (ADR 0012, consequences).
- **Same wire.** connect-go serves binary and JSON natively. The procedure paths, error codes and error-detail reason codes must match the Java service exactly, because apps word errors from reason codes (ADR 0022).
- **A parity suite decides.** A black-box Go test suite drives every rpc over HTTP against a base URL. It runs against the Java service first and becomes the acceptance test for the Go one. Merge parity is checked with golden fixtures: input documents plus concurrent op sets, together with the merged result that the Java `NoteMerge` produces. The fixtures are recorded from the Java implementation before it is deleted.
- **Shared concerns come from `libs/go`**: auth interceptor (JWKS, ES256), `rpc.Recover`/`Observe`, logger with request id, database pool and `InTx`, events with outbox relay, storage, Prometheus on `:9090`. Nothing is re-implemented per service.
- **The REST API is not ported.** It has no callers.
- **Side by side, then switch.** The Go code is built in `services/notes` next to the Gradle tree; the two layouts do not collide. The image switches in one commit, and the Java tree is deleted in a later one. Rollback before the delete is just redeploying the previous image, since the schema is unchanged.

## What gets removed after the cutover
`services/notes/{src,build.gradle,settings.gradle,gradle*,gradlew*,HELP.md,.java-version}`, the JVM Dockerfile, `sdk/java/`, `libs/proto/buf.gen.java.yaml` and its step in `just proto`, `just check-java` and its place in `just verify`, the `java` job in `.github/workflows/verify.yml` (and in the `needs` list), the Gradle entries in `.github/dependabot.yml`, `infra/observability/grafana/dashboards/notes-jvm.json` and its JVM alerts and probes, `notes-java`-specific env names in `infra/`, JVM service discovery in `tools/repo-graph/extract.mjs`, and the Java references in `docs/stack.md`, `docs/architecture.md`, `infra/README.md` and `docs/adr/README.md`.

## Non-goals
- No change to `notes.v1`. Any difference the port finds is fixed in Go, not in the contract.
- No new notes features, and no schema redesign beyond what the port needs.
- No change to Android native code. The widget classes under `apps/*/android` are Java, but they are app-platform code, not a backend.
- No production cutover by an unattended run.

## Acceptance
- [ ] The parity suite passes against the Java service, then passes against the Go service with no test changes.
- [ ] The merge golden fixtures pass in Go, including concurrent edits to the same block, where both versions must be kept.
- [ ] The Go service starts against a copy of the production `notes` database at Flyway `V17`. It applies its baseline as a no-op and serves existing notes, shares, versions and attachments.
- [ ] It starts against an empty database and creates the full schema.
- [ ] `notes.note.shared` and `notes.comment.added` arrive in `services/notifications` the same as before. A `family.member.removed` revokes access the same as before.
- [ ] `just impact service:notes` shows `service:notes` as a `gomod`/`go.work` service implementing all 35 rpcs. `just graph-check` passes and no `notes.v1` rpc is orphaned.
- [ ] `git ls-files '*.gradle' '*.java' | grep -v '^apps/.*/android/\|^packages/.*/android/'` prints nothing, and `sdk/java` does not exist.
- [ ] `just verify` is green with no Java toolchain installed.
- [ ] The Maestro notes flows and the 0013 two-person/offline flow (n31) pass against the Go service.

## Affected nodes
- `service:notes` (blast radius 344): 17 tables, 17 migrations, 35 rpcs.
- `proto:libs/proto/notes/v1/notes.proto` is consumed by `app:notes`, `app:finance`, `app:recipes`, `app:tasks` and `pkg:@fm/api`. These are unchanged if parity holds.
- Event peers: `service:notifications` consumes the notes events; `service:family` produces the member events.
- Infra: `docker-compose.services.yml`, `infra/docker-compose.prod.yml`, `infra/k8s`, `infra/postgres/init`, Prometheus and Grafana config, `.github/workflows/{verify,deploy}.yml`, `justfile`, `tools/repo-graph/extract.mjs`.

## Known gates
- The baseline migration, and later the `flyway_schema_history` drop: migrations on a database that holds production data.
- `infra/**`, the workflows and the production image switch: deploy.
- The cutover itself and the deletion of the Java tree are the owner's call, taken after the Go service has run in production.

## Dependencies on other briefs
- 0013/n31 writes its end-to-end test under `services/notes/src/test/`. It should land in the parity suite or in `.maestro` instead, or wait for this brief.
- 0013/n14 (private attachment storage) is blocked. The Go port must keep the current attachment behaviour, whatever state n14 is in.

## Open questions
- Should the baseline migration be one file that reproduces `V1`–`V17`, or 17 golang-migrate files that mirror them one to one? Suggested: one file, because the Flyway history adds nothing once it is gone.
- Does any client cache depend on Java-specific JSON details, such as default-value omission or `int64` as a string vs a number? The parity suite should compare raw JSON bodies, not only decoded messages, to catch this.
