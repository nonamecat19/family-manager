# Failure drill

Breaks the stack on purpose and checks that an alert arrives and that the cause can be read from a
trace. Run it on a throwaway cluster, never on production.

## Setup

1. `just obs-up`, then `just k8s-up`.
2. Make Prometheus, Loki and Tempo reachable from the cluster, for a k3d cluster by connecting their
   containers to its Docker network.
3. `just k8s-monitoring up` with the three addresses, see
   [infra/README.md](../../infra/README.md#collecting-from-the-cluster).
4. `just k8s-smoke` to create traffic.

## Failures

All commands take `-n family-manager`.

| Break | Command | Undo |
|---|---|---|
| Kill a service | `kubectl scale deployment/family --replicas=0`, then sign in | `--replicas=1` |
| Fill a pool | `BEGIN; LOCK TABLE accounts IN ACCESS EXCLUSIVE MODE;` in the `finance` database, held for 15 minutes, with a dozen concurrent `ListAccounts` calls | end the session |
| Stop NATS | `kubectl scale statefulset/nats --replicas=0`, then create a recipe | `--replicas=1` |
| Failed rollout | `kubectl set image deployment/finance finance=<tag that does not exist>` | `kubectl rollout undo` |
| Crash loop | `kubectl set env deployment/capture CAPTURE_HTTP_PORT=not-a-port` | `kubectl rollout undo` |

## Result of 2026-12-08

Run on k3d with every alert read back from Alertmanager. Telegram delivery was not tested: the bot
does not exist yet.

| Failure | Alert | Fired after | What showed the cause |
|---|---|---|---|
| `family` stopped | `ServiceDown` | 226 s | the sign-in trace: `FamilyService/GetUserMembership` failed with `unavailable`, and its log line carries the trace id. Sign-in still succeeded, without a family id |
| finance pool full | `PoolSaturated` | 620 s | traces with a 14 s `db.ListVisibleAccounts` span ending in an error |
| NATS stopped | `NATSDown` | 131 s | `publish recipes.recipe.created` spans failing after 10 s |
| NATS stopped | `OutboxStale` | 628 s | the same spans and the `recipe event publish failed` log line |
| bad image | `RolloutFailed` | 402 s | the pod events |
| bad setting | `PodCrashLooping` | 336 s | the pod log |

`DiskSpaceLow` and `VolumeFull` also fired, correctly: the disk of the test machine was more than 85
percent full.

## What the drill found

- No alert reported a stopped NATS, because `up{job="nats"}` describes the exporter. `NATSDown` was
  added.
- Waiting for a free pool connection has no span of its own. A request that never got a connection
  shows one long RPC span and nothing under it, so read `PoolSaturated` and the pool panel with it.
- Scraping through a Service loses a pod that fails readiness, which a full pool causes. The cluster
  scrapes through headless Services that keep unready pods.

## Not covered

- The Compose stack. The drill ran on the cluster, and the collection checks of `just obs-smoke`
  against a Compose application network were not run.
- `PostgresDown` and `PostgresConnectionsHigh` in the cluster: no monitoring login was created.
- A restore from a real off-site copy. `bash infra/test-backup-encryption.sh` restores from an
  S3-compatible server with test keys and a stand-in dump, and it passed. A drill with production
  data waits for the off-site bucket.
