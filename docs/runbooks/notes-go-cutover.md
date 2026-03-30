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

**Recorded shas.** The last master commit whose notes image is the Spring one is
`3c7951b17f8e4acff102d681260dcbfc06aa9b51` (`docs(backlog): close 0015 g33 g35`). The next commit
on master that touches `services/notes/Dockerfile`, the g41 commit (`(0015/g41)` in its subject),
is `<go-sha>`: once it is on master, the owner's next push of master is the production cutover. If
the server runs an older commit than `3c7951b1`, `<java-sha>` is the one it runs (step 7), not this
one; either is a valid Java-only rollback target. The JVM image can still be built from any later
commit with `docker build -f services/notes/Dockerfile.jvm .` until g48 deletes it.

## Before the day

1. Every unit the switch depends on is done on master: g34 (baseline), g35 (parity suite green
   against Go with no test changes), g36, g39, g40, g41, and g42, g43, g44 below.
2. **Parity in compose (g42).** The parity suite passes against the Go image built from `<go-sha>`,
   started by `just up-all`. Done locally on 2026-12-09 against the g41 image: 54/54, with
   `TestAttachmentsStorageOff` run against a second Go container started without `NOTES_STORAGE_*`
   on the same database (`NOTES_PARITY_REQUIRE_NO_STORAGE=1`, `NOTES_PARITY_NO_STORAGE_URL`). In
   the same stack `services/notifications` consumed and acked every `notes.note.shared` and
   `notes.comment.added` message (no redeliveries, new `processed_events` rows for both subjects),
   `TestEventsMemberRevocation` showed `family.member.removed` revoking access, Prometheus scraped
   `notes:9090/metrics` as up, and the 29 rules in `infra/prometheus/rules` loaded and evaluated
   with no notes alert firing. Repeat it from `<go-sha>` itself if master moves before the push.
3. **Maestro (g43).** The notes flows and the 0013 two-person offline flow pass against the Go
   image on a device or emulator. Done locally on 2026-12-09 against the Go image built from
   `89d5a7ac`, on an API 35 x86_64 emulator with the local release APK, in en and uk: the four
   flows in `flows/notes/`, the 17 cases of `just test-android-share`, including offline, and
   `just test-android-pair`, the closest equivalent of n31 (two members edit one shared note; it
   is unshared while the device is offline). No Go change was needed, and the notes log held no
   `ERROR` line. A physical device is still needed for real senders such as Google Photos and
   camera HEIC files, several photos in one share, and real network loss.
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
   prints `17|t`. If the Java service gained a V18, stop: the baseline must follow it first. If it prints a
   lower version, deploy the last Java-only commit `3c7951b1` first so Flyway reaches V17.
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
8. Prometheus scrapes notes at `/actuator/prometheus` on `:8080` today. From `<go-sha>` the
   Prometheus and Alloy targets (Compose and k8s) scrape `/metrics` on the internal listener
   `:9090`, so a rollback to `<java-sha>` with the `<go-sha>` scrape config leaves `job="notes"`
   down until the config is rolled back too. The overview dashboard's two notes panels read
   `rpc_server_*{job="notes"}` and keep the JVM `http_server_requests_seconds_*` query beside it;
   the `HighErrorRate` and `HighLatency` alerts already cover Go notes through their
   `rpc_server_*` half and keep the JVM half. g50 removes the JVM queries after the hold.

## The switch

1. **Backup.** Start `family-manager-backup.service` and wait for a new run in `backup.prom`.
   `deploy.sh` also refuses to deploy without one. Keep this archive until the hold period ends.
2. Announce a short notes outage (the number from step 4 above). Other apps keep working.
3. Deploy `<go-sha>` through the `deploy` workflow, as for any release. `deploy.sh` pulls, starts
   the new image, waits for Docker to report it healthy and rolls back on its own if it does not.
   The health check lives in the image, not in `docker-compose.prod.yml`: the Go image runs
   `/server -healthcheck`, which asks `/healthz` on `:8080` and fails while the database does not
   answer, like the Spring image's `/actuator/health` did. Rolling back restores the Spring
   image's own check. The Compose file still sets `JAVA_TOOL_OPTIONS` for that rollback; Go
   ignores it. On k8s, `deploy.sh` runs the `notes-migrate` Job (the baseline) before the
   rollout, the pods start with `NOTES_MIGRATE_MODE=verify`, liveness asks `/livez` and
   readiness and the post-release smoke ask `/readyz`.
   **The push does not move the scrape.** Compose `deploy.sh` ships only the prod Compose file,
   the Caddyfile, `nats.conf` and the Postgres init script, and k8s `deploy.sh` never applies
   `infra/k8s/observability/`. Right after the deploy, update the monitoring checkout to
   `<go-sha>` and recreate Alloy with `docker compose --project-directory . -f
   docker-compose.observability.yml -f infra/observability/compose.apps.yml up -d
   --force-recreate alloy` (plain `just obs-up` is not enough: `collect.alloy` is a single-file
   bind mount that keeps the old file after `git pull`), then also copy
   `infra/prometheus/prometheus.yml` wherever a Prometheus scrapes notes directly; on k8s run `infra/k8s/monitoring.sh up`, which applies the `notes-scrape`
   `:9090` port and the Alloy network policies. Until then `up{job="notes"}` is 0 and
   `ServiceDown` fires once the deploy mute ends. On a rollback, do the same with `<java-sha>`.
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
