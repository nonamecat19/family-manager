# Alert runbooks

Rules live in [alerts.yml](../../infra/prometheus/rules/alerts.yml), their tests in
[alerts_test.yml](../../infra/prometheus/tests/alerts_test.yml). Dashboards are in Grafana, see
[infra/README.md](../../infra/README.md#monitoring-stack).

## ServiceDown

Critical. A service has stopped answering scrapes.

Check: `docker compose -p family-manager ps` and `logs --tail 100 <job>` on the application host.

Fix: Restart the container. If a deploy caused it, redeploy the previous tag. A service that is not deployed on this host also fires this alert. In the cluster the jobs `kube-state`, `containers` and `kubelet` mean the crash loop, rollout, container memory and volume alerts are blind.

## PostgresDown

Critical. Postgres cannot be queried.

Check: The `postgres` container state and log, and disk space. If the database is fine, check the `fm_monitor` role.

Fix: Free disk space or restart Postgres. Re-run `monitoring-role.sh` if only the monitoring login fails.

## CollectionStopped

Critical. No host metrics are arriving, so most other alerts cannot fire.

Check: The Alloy container on the application host, its log, and the network path to Prometheus.

Fix: Start Alloy with `just obs-up` or its unit on the application host. A host that is down looks the same.

## ProbeFailed

Critical. A public health endpoint is failing over HTTPS.

Check: `curl -v` the address in the `instance` label, then Caddy logs and DNS.

Fix: Restart the service or Caddy. Fix DNS or the certificate if the TLS handshake fails.

## HighErrorRate

Warning. More than 5 percent of requests to a service fail with a server error.

Check: The Overview dashboard for the failing service, then its error logs.

Fix: Check Postgres, NATS and upstream services. Roll back if it started with a deploy.

## HighLatency

Warning. Requests to a service are slow.

Check: Query latency and pool waits on the Postgres dashboard, and CPU and memory on the Host dashboard. Notes is judged by its mean.

Fix: Remove the pressure that the dashboards show, or roll back the deploy that added it.

## OutboxStale

Warning. Domain events have waited more than five minutes to be published.

Check: NATS health and the publishing service log.

Fix: Restore NATS. The outbox publishes on its own once NATS accepts messages. Recipes backs off up to an hour between attempts, so its events and this alert can stay that long after NATS returns. Do not delete outbox rows.

## RemindersStale

Warning. Task reminders are more than fifteen minutes late.

Check: Tasks and Telegram logs, and the worker panels on the NATS and outbox dashboard.

Fix: Fix the failing delivery channel. A reminder that always fails can hold back later ones.

## WorkerFailing

Warning. A background worker keeps failing whole batches.

Check: The service log for the worker named in the alert.

Fix: Fix the dependency it reports, usually Postgres or an external API.

## CalendarPushDropped

Warning. Calendar pushes were dropped because the retry queue is full.

Check: Tasks logs and the Google Calendar API status.

Fix: Fix the push failure. A dropped edit reaches Google only when the item changes again.

## FailedDeliveries

Critical. A consumer keeps failing to handle events.

Check: The consuming service log for the subject, and redeliveries on the NATS and outbox dashboard.

Fix: Fix the handler or its dependency before the delivery attempts run out. Exhausted events must be replayed from the stream.

## ConsumerBacklog

Warning. Events are piling up in front of a consumer.

Check: Whether the consuming service is running and how fast it handles events.

Fix: Restart the consumer if it is stuck.

## NATSStorageHigh

Warning. JetStream is close to its file store limit.

Check: Stream sizes and consumer backlogs on the NATS and outbox dashboard.

Fix: Clear the consumer backlog. Purge a stream only after checking that every consumer has processed it.

## PostgresConnectionsHigh

Warning. Postgres is close to max_connections.

Check: Connections by database on the Postgres dashboard.

Fix: Restart the service holding idle connections, then lower its pool size.

## PoolSaturated

Warning. A service uses nearly its whole connection pool.

Check: Pool waits and query latency on the Postgres dashboard.

Fix: Find the slow or stuck queries. Raise the pool size only within max_connections.

## DiskSpaceLow

Warning. Less than 15 percent of a filesystem is free.

Check: `df -h`, `docker system df` and the backup directory.

Fix: Prune unused images and old logs. Never prune volumes.

## HostMemoryLow

Warning. The host has less than 10 percent of memory available.

Check: Container memory on the Host dashboard.

Fix: Restart the container that grew. Lower limits or resize the host if it recurs.

## ContainerMemoryHigh

Warning. A container uses more than 85 percent of its memory limit.

Check: Whether usage grows without bound on the Host dashboard.

Fix: Restart the container, then investigate the leak or raise the limit.

## ContainerOOMKilled

Warning. A container was killed for running out of memory.

Check: The container log just before the kill and its memory graph.

Fix: Raise the limit or fix the allocation that grew.

## CertificateExpiring

Warning. A TLS certificate expires within fourteen days.

Check: Caddy logs for ACME errors, and that the hostname still resolves to the host.

Fix: Fix DNS or the rate limit, then restart Caddy.

## BackupTooOld

Critical. The last successful backup is more than 25 hours old.

Check: `systemctl status family-manager-backup.service` and its journal.

Fix: Fix the failure and run the backup by hand.

## BackupNeverReported

Warning. Production is probed but no backup has ever reported success.

Check: That `backup.sh` can write `/var/lib/family-manager/metrics` and has run at least once.

Fix: Install the current `backup.sh` and run it.

## DeployInProgress

Not sent anywhere. While it fires, ServiceDown, ProbeFailed, HighErrorRate and HighLatency are muted.

Check: `deploy.prom` in `/var/lib/family-manager/metrics` on the application host.

Fix: nothing to do. It ends five minutes after `deploy.sh` exits, or fifteen minutes after it
started if it was killed.

## BackupNotOffsite

Warning. Backups are not being copied off the host.

Check: `systemctl cat family-manager-backup.service` for the `EnvironmentFile` drop-in, and
`BACKUP_OFFSITE` in `/etc/family-manager/backup.env`.

Fix: follow Off-site copy in `infra/README.md`, then run the backup by hand.

## DeliveriesExhausted

Critical. An event used its last delivery attempt and will not be redelivered.

Check: the consuming service log for the subject.

Fix: repair the handler or its dependency, then replay the event from the stream. Nothing redelivers
it on its own.

## PodCrashLooping

Critical. Cluster only. A pod keeps crashing and is being restarted with backoff.

Check: `kubectl -n family-manager describe pod` and `logs --previous` for the pod of the `service` label.

Fix: Roll the deployment back with `kubectl rollout undo`, or fix the configuration or secret the log names.

## RolloutFailed

Warning. Cluster only. A rollout did not finish within its deadline, so the previous pods may still be serving.

Check: `kubectl -n family-manager rollout status deployment/<service>` and the events of its newest pod.

Fix: `kubectl -n family-manager rollout undo deployment/<service>`, or deploy a tag whose image exists.

## VolumeFull

Warning. Cluster only. Less than 15 percent of a persistent volume is free. On the local-path storage of k3s the figures are those of the node disk behind the claim, so it fires together with `DiskSpaceLow`.

Check: Which claim is in the label, then the data it holds.

Fix: Grow the volume or free space inside it. Never delete a claim to make room.

## NATSDown

Critical. NATS does not answer its exporter. `ServiceDown` does not cover this, because the scrape of the exporter still succeeds.

Check: The `nats` container or pod, its log and the disk under its volume.

Fix: Restart NATS. Events wait in the outboxes and are published when it returns.

## Watchdog

Not sent to Telegram. It fires all the time while Prometheus evaluates rules and at least one
scrape succeeds, and Alertmanager sends it every five minutes to the external dead-man check in
`ALERT_HEARTBEAT_URL`. The external service alerts when those pings stop, which covers a dead
Prometheus, Alertmanager, Alloy or host, where no alert from inside could arrive.

Check: the external service shows when the last ping arrived. On the monitoring host,
`docker compose -p fm-observability ps` and the Alertmanager log for `webhook` errors.

Fix: start whatever stopped. If the stack is healthy, check `ALERT_HEARTBEAT_URL` in `.env` and
recreate `alertmanager`.
