# Failure drill

Breaks the stack on purpose and checks that an alert arrives and that the cause can be read from a
trace. Run it on a throwaway Compose stack or cluster, never on production.

## Setup on Compose

1. Start `infra/docker-compose.prod.yml` under its own project name, with
   `infra/observability/compose.traces.yml` and an override that publishes no public port and renames
   the `pgdata` volume, which the file names `family-manager_pgdata18`.
2. `OBS_APP_NETWORK=<project>_default OBS_APP_PROJECT=<project> just obs-up`.
3. `bash infra/observability/monitoring-role.sh <project>-postgres-1`.
4. `OBS_APP_NETWORK=<project>_default just obs-smoke`.

## Setup on a cluster

1. `just obs-up`, then `just k8s-up`.
2. Make Prometheus, Loki and Tempo reachable from the cluster, for a k3d cluster by connecting their
   containers to its Docker network.
3. For Postgres alerts, create the monitoring login, then `just k8s-monitoring up` with the three
   addresses, see [infra/README.md](../../infra/README.md#collecting-from-the-cluster).
4. `just k8s-smoke` to create traffic.

## Scripted drill on Compose

After the Compose setup, `just obs-drill <project>` stops `family`, `nats` and `postgres` one at a
time, waits for `ServiceDown`, `NATSDown` and `PostgresDown` in Alertmanager, starts the container
again and waits for the alert to clear. It prints how long each alert took and exits non-zero when
one did not fire or did not clear within `DRILL_TIMEOUT` seconds (default 900). Name failures to
run only some, for example `just obs-drill fm-drill nats`. It refuses the production project
`family-manager`. Pool, connection and cluster failures stay manual, as below, and reading the
cause from a trace is still done by hand in Grafana.

## Failures

On Compose, `docker compose` takes the files and project of the setup. On a cluster, `kubectl` takes
`-n family-manager`.

| Break | Compose | Cluster | Undo |
|---|---|---|---|
| Kill a service | `docker compose kill family`, then sign in | `kubectl scale deployment/family --replicas=0`, then sign in | `start family`, `--replicas=1` |
| Fill a pool | the lock below with a dozen concurrent `ListAccounts` calls | the same | end the session |
| Stop NATS | `docker compose stop nats`, then create a recipe | `kubectl scale statefulset/nats --replicas=0`, then create a recipe | `start nats`, `--replicas=1` |
| Use up connections | hold idle sessions until more than 85 percent of `max_connections` are open | the same | end the sessions |
| Stop Postgres | `docker compose stop postgres`, then sign in | `kubectl scale statefulset/postgres --replicas=0` | `start postgres`, `--replicas=1` |
| Failed rollout | | `kubectl set image deployment/finance finance=<tag that does not exist>` | `kubectl rollout undo` |
| Crash loop | | `kubectl set env deployment/capture CAPTURE_HTTP_PORT=not-a-port` | `kubectl rollout undo` |

The lock is `BEGIN; LOCK TABLE accounts IN ACCESS EXCLUSIVE MODE;` in the `finance` database, held
for 15 minutes.

## Result of 2026-12-08 on Compose

Production Compose file, images built from commit `237963b4`, before the CORS allowlist was added, with
the monitoring stack and `obs-smoke` passing against the application network, collection checks
included. Every alert was read back from Alertmanager, and all but `DiskSpaceLow` were gone by the end
of the run. No alert was delivered: there is no Telegram bot, and none was configured.

Differences from production: Caddy published on one loopback port only, a local S3-compatible server
instead of R2, `tgemu` instead of the Telegram API, and each service pinned to one CPU so that a
default pool holds 4 connections as on a one-CPU host. The host was a 16-CPU workstation.

| Failure | Alert | Fired after | What showed the cause |
|---|---|---|---|
| `family` killed | `ServiceDown` | 193 s | the sign-in trace: `FamilyService/GetUserMembership` and `GetUserSettings` failed with `unavailable`, and their log lines carry the trace id. Sign-in still succeeded |
| finance pool full | `PoolSaturated` | 624 s | `ListAccounts` traces of 15 s ending in `internal`, some with a 15 s `db.ListVisibleAccounts` span |
| finance pool full | `HighErrorRate`, `HighLatency` | about 11 min, just after the undo | not queried separately |
| NATS stopped | `NATSDown` | 161 s | `publish recipes.recipe.created` spans failing after 10 s in the trace of `CreateRecipe` |
| NATS stopped | `OutboxStale` | 624 s | the same spans and the `recipe event publish failed` log line, which has no trace id |
| 45 of 50 connections open | `PostgresConnectionsHigh` | 619 s | sessions by database. No trace is involved |
| Postgres stopped | `PostgresDown` | 136 s | the failed sign-in trace has no database span; its log line, joined by trace id, names the failed lookup of `postgres` |

`DiskSpaceLow` also fired, correctly: the disk of the test machine was more than 85 percent full. It
fired once for each of four mounts of that one disk.

## Result of 2026-12-08 on a cluster

Run on k3d with every alert read back from Alertmanager.

| Failure | Alert | Fired after | What showed the cause |
|---|---|---|---|
| `family` stopped | `ServiceDown` | 226 s | the sign-in trace: `FamilyService/GetUserMembership` failed with `unavailable`, and its log line carries the trace id. Sign-in still succeeded, without a family id |
| finance pool full | `PoolSaturated` | 620 s | traces with a 14 s `db.ListVisibleAccounts` span ending in an error |
| NATS stopped | `NATSDown` | 131 s | `publish recipes.recipe.created` spans failing after 10 s |
| NATS stopped | `OutboxStale` | 628 s | the same spans and the `recipe event publish failed` log line |
| bad image | `RolloutFailed` | 402 s | the pod events |
| bad setting | `PodCrashLooping` | 336 s | the pod log |

`DiskSpaceLow` and `VolumeFull` also fired, correctly, for the same full disk.

A second k3d cluster, later the same day, checked the two Postgres alerts. The `fm_monitor` role was
created with the SQL of `monitoring-role.sh` and its connection string put in `monitoring-secret`,
then `just k8s-monitoring up` ran and `pg_up` read 1.

| Failure | Alert | Fired after | Cleared after the undo |
|---|---|---|---|
| 45 of 50 connections open | `PostgresConnectionsHigh` | 633 s | 20 s |
| `statefulset/postgres` scaled to 0 | `PostgresDown` | 150 s | 30 s |

## Restore from off-site, 2026-12-08

Two complete runs, the first on the databases of the Compose drill and the second on a fresh stack
after the `restore.sh` fix below, with the real `backup.sh`, `restore.sh`, `age` and `pg_dump`. The off-site store was a local SeaweedFS S3 server with a write-only and a read-only
identity, and the age key was generated for the run.

1. Services stopped. `backup.sh` with `BACKUP_OFFSITE=s3` dumped 9 databases, encrypted them and
   uploaded the archive.
2. Every local archive deleted.
3. `restore.sh --drill --offsite <database>` for each of the 9, without `--allow-drift`. All passed.
4. The Postgres volume destroyed and an empty one started, so `init-services.sh` created the roles and
   databases.
5. `restore.sh --offsite <database>` for each of the 9.
6. All 92 tables matched the state before step 1 in owner, row count and a digest of their content.
7. Every service started healthy on the restored data, and auth, family, finance, notes, tasks and
   recipes accepted new writes.

`bash infra/test-backup-encryption.sh` passed as well.

## What the drills found

- No alert reported a stopped NATS, because `up{job="nats"}` describes the exporter. `NATSDown` was
  added.
- Waiting for a free pool connection has no span of its own. A request that never got a connection
  shows one long RPC span without a long query under it, so read `PoolSaturated` and the pool panel
  with it.
- Scraping through a Service loses a pod that fails readiness, which a full pool causes. The cluster
  scrapes through headless Services that keep unready pods.
- The recipes outbox backs off up to an hour between attempts. After NATS had been down for 10
  minutes, its events were published 7 minutes after NATS returned, and `OutboxStale` stayed until
  then.
- A first start of Postgres reports healthy while it still initialises, because the healthcheck uses
  the Unix socket that the temporary server of the image listens on. A `restore.sh` run into a rebuilt
  volume failed with `the database system is shutting down`. It now waits for a TCP connection, which
  only the real server accepts. The healthcheck in the Compose files is unchanged.
- A rebuilt Postgres has no `fm_monitor` role, because `restore.sh` does not restore roles.
  `pg_up` read 0 after the rebuild; create the role again.

## Not covered

- Delivery to Telegram.
- A restore from a real off-site bucket, of production data, on the production host.
- A restore of sealed capture text: the drill databases held no captured notification.
  `test-backup-encryption.sh` covers it with a stand-in dump.
- The production cluster or host. Every run was on one workstation with throwaway data.
