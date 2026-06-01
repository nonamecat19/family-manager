# Moving production from Compose to Kubernetes

Owner-run. Nothing here is automated, and no step has been run against production. The cluster
must exist first (0010/k17).

Names used below: `kc` is `kubectl --context fm-prod -n family-manager`; "the server" is the
Compose host.

## Before the day

1. Create the age key for cluster secrets, put its public recipient in `.sops.yaml`, and keep the
   identity off both hosts and off the repository.
2. Copy `infra/k8s/secrets/prod.template.yaml` to a directory outside the repository, fill the
   copy, and encrypt it into `infra/k8s/secrets/prod.enc.yaml` with
   `sops --encrypt --filename-override infra/k8s/secrets/prod.enc.yaml <copy>`. Delete the copy.
   `just k8s-secrets-check` must pass.
   `POSTGRES_USER` must be the same name as on the server, and `BACKUP_OFFSITE` must be set:
   the cluster's backup job refuses to run without an off-site copy.
3. Copy these three values from the server unchanged. A new value is not a fresh start, it is data
   loss:

   | Server file under `secrets/` | Secret in the cluster | If it differs |
   |---|---|---|
   | `auth-signing-key.pem` | `auth-signing-key` | every user is signed out |
   | `capture-seal-key` | `capture-seal-key` | stored captures cannot be read |
   | `telegram-token-key` | `telegram-token-key` | Telegram links cannot be read |

   `TASKS_TOKEN_KEY` follows the same rule when Google sync is configured.
4. Set the real `ACME_EMAIL` in `infra/k8s/overlays/prod/apps/kustomization.yaml`.
5. Make sure every service, `capture` included, has an image published for the release commit.
6. Create the namespace, then as cluster administrator:
   `kubectl --context fm-prod apply -k infra/k8s/overlays/prod/cluster`.
7. Apply the secrets:
   `KUBECTL="kubectl --context fm-prod" bash infra/k8s/secrets/apply.sh infra/k8s/secrets/prod.enc.yaml family-manager`.
8. Create the `production-k8s` GitHub environment with required reviewers, its
   `K8S_DEPLOY_KUBECONFIG` secret (a token for the `deployer` service account) and the
   `K8S_CONTEXT` variable.
9. Rehearse: `just k8s-up`, `just k8s-smoke`, `just k8s-backup-drill`, `just k8s-deploy-test`.
10. Rehearse the restore below with a real production archive on a throwaway cluster, and write
    down how long each step took. That sum is the downtime to announce.
11. Lower the DNS TTL of all eight hosts to 60 seconds at least one old TTL before the day.
12. Install k3s with its public address on the node's own interface and without
    `--node-external-ip`, and keep network policies enabled. Behind the built-in load balancer
    anything else hides client addresses, so every user shares one sign-in rate limit, and with
    policies off any pod can forge its address. After DNS points at the cluster, check that auth
    logs your real address.

## Cutover

Record the clock time at steps 1 and 9: the difference is the measured downtime.

1. **Stop writers on the server.** Disable the automatic deploy first by setting the repository
   variable `PRODUCTION_PLATFORM=kubernetes`. Wait for, or cancel, every `deploy` run that
   is queued or in progress: it was admitted before the variable changed and would restart the
   writers. Then stop Caddy and every application service, and
   leave `postgres` and `nats` running:
   `docker compose -f docker-compose.prod.yml stop caddy auth family finance recipes notes notifications tasks capture telegram`.
2. **Stop the Telegram poller for good.** Only one may run. Confirm `telegram` is stopped and will
   not be restarted by a timer or a reboot (`docker compose ... rm -f telegram`).
3. **Drain the outboxes.** Events not yet delivered are not in any database dump. Start only the
   publishers and consumers again with Caddy still stopped, so no new writes arrive:
   `docker compose -f docker-compose.prod.yml start family finance recipes notes notifications tasks capture`.
   Repeat until all four counts are 0:

   ```sh
   for db in family:family_event_outbox finance:finance_event_outbox recipes:recipe_event_outbox notes:note_event_outbox; do
     docker compose -f docker-compose.prod.yml exec -T postgres \
       sh -c "psql -U \"\$POSTGRES_USER\" -d ${db%%:*} -tAc 'SELECT count(*) FROM ${db##*:} WHERE published_at IS NULL'"
   done
   ```

   Then check that every JetStream consumer has nothing pending or unacknowledged:
   `docker compose -f docker-compose.prod.yml exec -T nats wget -qO- 'http://127.0.0.1:8222/jsz?consumers=true'`
   (`num_pending` and `num_ack_pending` are all 0). NATS state is not copied to the cluster.
   Stop the services again.
4. **Take the final dump** on the server: `systemctl start family-manager-backup.service`, and note
   the archive name. Keep this archive; it is the way back.
5. **Prepare the cluster** with the release commit checked out. Apply the data layer only:

   ```sh
   export KUBE_CONTEXT=fm-prod
   source infra/k8s/lib.sh
   kc create namespace family-manager --dry-run=client -o yaml | kc apply -f -
   k8s_apply_data prod <release sha>
   ```
6. **Restore.** Copy the archive into the `backups` volume under `archives/`, and run
   `restore.sh <database>` for each of the nine databases from a pod that uses the backup image,
   with `PG_ACCESS=direct`, `PGHOST=postgres`, the label
   `app.kubernetes.io/component=backup`, and the age identity mounted from a temporary Secret.
   `infra/k8s/backup-drill.sh` holds a working pod specification. Delete the temporary Secret
   afterwards.
7. **Check rows.** For every database and table, compare `SELECT count(*)` on the server and in the
   cluster. The writers are stopped, so any difference stops the cutover.
8. **Start the services:** `k8s_migrate prod <release sha>`, then `k8s_apply_apps prod <release sha>`
   and `k8s_wait_apps`. Check each service's logs for errors, and that exactly one `telegram` pod
   runs.
9. **Switch DNS** for all eight hosts to the cluster. Caddy obtains certificates once the names
   resolve to it. Then check `https://<host>/readyz` (notes:
   `/actuator/health/readiness`), sign in with an existing session, open a capture, and send one
   bot a message.

## Going back

**Before the point of no return:** stop the application Deployments in the cluster
(`kc scale deployment --all --replicas=0`), point DNS back, remove
`PRODUCTION_PLATFORM`, and start Compose with `docker compose ... up -d`. The server's database
was never modified after the final dump.

**Point of no return: the first write accepted by the cluster.** That is any request after the DNS
switch in step 9, and the first Telegram update the cluster's poller consumes. From then on the
server's database is stale, and going back means:

1. Stop all application Deployments in the cluster.
2. Drain the cluster's outboxes as in step 3.
3. `kc create job final-backup --from=cronjob/backup`, wait for it, and copy the archive out of the
   `backups` volume.
4. On the server, with writers stopped, `restore.sh <database> <archive>` for every database.
5. Check rows, point DNS back, start Compose, and remove `PRODUCTION_PLATFORM`.

Both directions use the same archive format and the same `restore.sh`.

## After a week

Keep the server stopped but intact, with its final archive, until the cluster has produced and
drilled backups of its own off-site. Raise the DNS TTL again.

## Releases in the cluster

`deploy-k8s` rolls back Deployments and the backup image when a release fails. It does not roll
back migrations (the previous images run against the newer schema), network policies, ConfigMaps
or the Postgres and NATS objects. The `deployer` account cannot read Secrets through the API, but
anyone who can create a pod in the namespace can mount them, so treat its token as sensitive as the
secrets themselves.
