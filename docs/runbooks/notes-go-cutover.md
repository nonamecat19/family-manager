# Cutting notes over from Spring to Go

Status: pending

Owner-run. Nothing here is automated, and no step has been run against production. Decision:
[ADR 0026](../adr/0026-notes-in-go.md); backlog `docs/backlog/0015-notes-in-go.json` (g41 switches
the image, g45 is this cutover, g48 deletes the Java tree, g53 drops `flyway_schema_history`).

The Go service uses the same `notes` database, the same tables and the same `NOTES_*` environment.
Its baseline migration creates nothing on a database where Flyway is at V17. Until the Java tree is
deleted (g48), rolling back is redeploying the previous image.

Names used below: "the server" is the Compose host; `dc` is
`docker compose -p family-manager -f /opt/family-manager/docker-compose.prod.yml`; `psql-notes` is
`dc exec -T postgres psql -U "$POSTGRES_USER" -d notes`. `<java-sha>` is the commit the server runs
now, `<go-sha>` the first commit whose notes image is the Go one.

## Before the day

1. Every unit the switch depends on is done on master: g34 (baseline), g35 (parity suite green
   against Go with no test changes), g36, g39, g40, g41, and g42, g43, g44 below.
2. **Parity in compose (g42).** The parity suite passes against the Go image built from `<go-sha>`,
   started by `just up-all`.
3. **Maestro (g43).** The notes flows and the 0013 two-person offline flow pass against the Go
   image on a device or emulator.
4. **A copy of production (g44).** Restore last night's `notes` backup into a throwaway Postgres
   with `infra/restore.sh`, never into the production one. Start the Go image against it:
   - the log shows the baseline applied as a no-op and no other migration;
   - `SELECT max(version::int) FROM flyway_schema_history WHERE success` is still `17`, and no
     table, column, index or trigger changed: `pg_dump --schema-only` before and after are equal;
   - existing notes, notebooks, shares, comments, versions, trash, the change feed with an old
     cursor, and attachment links all answer as they did from Java (run the parity read checks
     against the copy);
   - write the time the Go service took to become ready. That is the switch's downtime.
5. **Schema check.** On the server, Flyway is at V17 and nothing is pending:
   `psql-notes -Atc "SELECT version, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1"`
   prints `17|t`. If the Java service gained a V18, stop: the baseline must follow it first.
   `psql-notes -Atc "SELECT to_regclass('schema_migrations') IS NULL"` prints `t`: the migrator
   skips a version already recorded there, so a leftover `schema_migrations` with a version 1 row
   would bypass the baseline's Flyway check. If it prints `f`, stop and find out who created it.
   `psql-notes -Atc "SELECT type, count(*) FROM flyway_schema_history GROUP BY type"` prints only
   `SQL|17` (and possibly a `SCHEMA` row): the baseline pins the 17 scripts and their checksums and
   refuses any other row, such as `BASELINE` or `DELETE` left by a manual `flyway baseline` or
   `repair`.
6. **Outbox drained.** `psql-notes -Atc "SELECT count(*) FROM note_event_outbox WHERE published_at IS NULL"`
   is small and falling. A growing number means NATS or the relay is unhealthy; fix that first.
7. Note `<java-sha>` and the notes image digest the server runs now:
   `dc images notes`. This is the rollback target.
8. Prometheus scrapes notes at `/actuator/prometheus` on `:8080` today; the Go service serves
   `/metrics` on its internal listener `:9090`. The Alloy target, the dashboard and the notes
   alerts must already accept both (g40, g50 removes the JVM ones later).

## The switch

1. **Backup.** Start `family-manager-backup.service` and wait for a new run in `backup.prom`.
   `deploy.sh` also refuses to deploy without one. Keep this archive until the hold period ends.
2. Announce a short notes outage (the number from step 4 above). Other apps keep working.
3. Deploy `<go-sha>` through the `deploy` workflow, as for any release. `deploy.sh` pulls, starts
   the new image, waits for `/healthz` and rolls back on its own if the health check fails.
4. Confirm in the notes log: `migrations applied` lists only the baseline version, or nothing, and
   the `listening` lines name `:8080` and `:9090`.
5. Smoke test with a real account in the notes app, web and Android: list notebooks, open a note,
   edit a block, tick a checklist item, share with a family member, comment, open an attachment,
   search, move a note to the trash and restore it. The Telegram notes bot answers `Блокноти`.

## What to watch, first hour and first week

| signal | where | healthy | act when |
|---|---|---|---|
| Error codes and reasons | `rpc_server_requests_total{job="notes"}` by `code`; the `HighErrorRate` alert | the same mix as Java's last week | any `internal`, or a reason code that Java never sent |
| Latency | `rpc_server_request_duration_seconds` p95 | below Java's | above 1 s for 10 minutes |
| Outbox lag | `SELECT count(*), min(created_at) FROM note_event_outbox WHERE published_at IS NULL` | near 0, oldest under a minute | growing, or `attempts` rising |
| Notifications | `services/notifications` log; a share and a comment produce a push | push arrives as before | no push for a share or a comment |
| Member removal | remove a test member in family; their shares vanish and their next call answers `membership_stale` | as before | the member still reads shared notes |
| Change feed | the app's background sync log; `ListNoteChanges` with an old cursor | no full resync | clients resync from the start |
| Client errors | app error reports with a request reference | none new | a new reason or a generic error with a `ref` |

Search the notes log by the `ref` a user reports: every `internal` error logs it once.

## Rollback

Valid until g48 deletes the Java tree and g53 drops `flyway_schema_history`. After that a rollback
is a fix forward.

1. Deploy `<java-sha>` through the `deploy` workflow, or `/opt/family-manager/deploy.sh <java-sha>`
   if the workflow is unavailable.
2. The schema is unchanged, so Flyway finds V17 and applies nothing. Data written by the Go
   service is in the same tables and the Java service reads it.
3. If the Go baseline recorded itself in `schema_migrations`, leave that table: Flyway ignores it,
   and the Go service will find it again on the next attempt.
4. If the Go service is suspected of writing bad data, compare against the backup from step 1 of
   the switch before anything else, and restore only with the owner's decision.
5. Write down what failed in `ESCALATIONS.md`, with the time window and the request references.

## Hold period

Keep the Java image and `<java-sha>` deployable for two weeks of normal use with no rollback. Then
the owner decides g45 done, and the removals run in order: g46 (CI job), g47 (justfile), g48 (the
Spring tree and `sdk/java`), g49 to g51, and last g53, the separately gated migration that drops
`flyway_schema_history`. Change the status line of this file to `Status: done <date>` when g45 is
done, or `Status: rolled back <date>` with the reason.
