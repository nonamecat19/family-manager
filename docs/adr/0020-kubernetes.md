# ADR 0020 — Kubernetes as a second deployment target, with Kustomize

- Status: accepted
- Date: 2026-12-07
- Amends: [0004](0004-compose-vps.md) (Compose on a VPS stays supported, but is no longer the only
  target)

## Context

[0004](0004-compose-vps.md) chose Compose on one VPS and rejected Kubernetes because the control
plane cost more attention than the application. Brief 0010 asks for the whole stack on a cluster:
rollouts that keep the previous version serving, restart on failure, and network rules between
services. The consequence 0004 recorded, that Compose services map one to one onto Deployments, is
now being used.

Facts about the system that constrain the design, as of this date:

- Nine services: auth, family, finance, notes, notifications, recipes, tasks, telegram and capture.
  Eight are Go, notes is Java with Flyway. Each owns one Postgres database.
- family, finance, recipes, tasks and capture serve a second, internal listener on `:9090`. It must
  never be reachable from outside.
- The `/healthz` of every Go service pings Postgres (`database.HealthHandler`).
- `database.Migrate` takes no lock. It runs at boot in all eight Go services.
- auth keeps its sign-in throttle in process memory. telegram receives updates by long polling in
  production. The tasks reminder and calendar workers read due rows without claiming them.
- auth trusts `X-Forwarded-For` from its peer (`AUTH_TRUST_PEER_XFF`), so its limits are only as
  good as the client address the ingress sees.
- Production object storage is Cloudflare R2 ([0007](0007-object-storage.md)), outside either target.

## Decision

### Kustomize, not Helm
One base and two overlays, `local` (k3d) and `prod` (k3s), applied with the Kustomize built into
`kubectl`. Nine similar services and two environments do not need a templating language, a chart
repository or release state in the cluster. Manifests stay readable as YAML and the overlays state
only what differs.

### Caddy stays the ingress
Caddy runs as a Deployment with the existing Caddyfile and a persistent volume for certificates.
It keeps the behaviour production already depends on: h2c to upstreams, 404 for `/metrics` and
`/actuator/prometheus`, no route to any `:9090`, and its own ACME issuance. Its Service uses
`externalTrafficPolicy: Local` so that auth sees real client addresses. Only Caddy is reachable from
outside the cluster; NetworkPolicies limit each `:9090` to its known callers.

### Postgres and NATS are single-replica StatefulSets
No Postgres operator and no NATS clustering. One database server and one JetStream node match what
runs today. Backups stay `pg_dump` encrypted with `age`. NATS keeps the store limits of
`infra/nats.conf`.

### Secrets are SOPS files encrypted with age
Encrypted secret files live in the repo; the age identity does not. The apply step decrypts with
`sops` and pipes to `kubectl`, so no controller or Kustomize plugin is needed. Backups already use
`age`, so this adds one tool and no second key system. The cluster identity is separate from the
backup identity.

### Migrations run before the rollout
On the cluster a migration step runs to completion before the new pods start, instead of replicas
racing at boot. This needs a lock with a timeout in `database.Migrate` and a migrate-only mode
(backlog k03). Migrating at boot stays the default behaviour, which Compose keeps using. Migrations
keep their gate, and a rollback still does not reverse them.

### Images are tagged with the commit SHA
Manifests never name `latest`. A deploy is a SHA and a rollback is the previous SHA.

### Probes
Liveness must not depend on Postgres: restarting every pod during a database outage helps nothing.
Liveness and readiness become separate checks before any probe is configured (backlog k02).
`/healthz` keeps its path and meaning, which Compose and `deploy.sh` rely on.

### One replica
Every workload starts at one replica. auth, telegram and tasks are held there, with the `Recreate`
strategy, because two instances would be wrong: auth would split its throttle counts, two telegram
pollers would compete for the same updates, and two tasks workers could send one reminder or sync one
calendar twice. Raising any other service above one replica first needs its background work checked
for that. There is no autoscaling.

### Resource needs
The current VPS (1 vCPU, 1.6 GiB RAM, 20 GB disk) is too small for k3s plus this stack: the Compose
memory limits alone already total about 2.2 GiB. The production target is one node with 4 vCPU and
8 GiB RAM. Provisioning it, its credentials, DNS and the cutover are the owner's.

### When Compose is retired
Production Compose is retired only by the owner, after all of the following:

1. the cutover (backlog k19) has happened,
2. a backup taken on the cluster has been restored in a drill,
3. the cluster has run production for 30 days without a rollback to Compose.

Until then `infra/docker-compose.prod.yml` and `infra/deploy.sh` are maintained, and a change to one
target is made to the other. Retiring it is a new ADR that supersedes 0004. The development
`docker-compose.yml` used by `just up` is not affected.

## Alternatives

- **Helm.** Packaging and release history nobody consumes: there is one operator and one install.
- **Another ingress (Traefik, which k3s bundles, or ingress-nginx).** The proxy rules would be
  rewritten in a second dialect and the two targets would drift. Bundled Traefik is disabled.
- **Postgres and NATS operators.** Failover and replication this single node cannot use.
- **Sealed Secrets or External Secrets.** An in-cluster controller or an outside secret store for a
  handful of values.
- **Staying on Compose only.** Cheapest, and still the right answer if the larger node is not worth
  paying for. This is why it stays supported.

## Consequences

- Two deployment targets must be kept in step. A new service now touches Compose, the Caddyfile, the
  deploy workflow and the manifests.
- A single node is not highly available. Pod restarts recover; losing the node is a restore.
- `.github/workflows/deploy.yml` and `deploy.sh` do not list capture yet, so its image is not
  published. The base manifests cannot run all nine services from the registry until it is.
- The `local` overlay can run without object storage, because recipes disables image upload when no
  endpoint is set.
