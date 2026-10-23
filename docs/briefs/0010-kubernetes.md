# 0010 — Deploy the whole stack to Kubernetes

## Goal
`just k8s-up` runs all nine services with Postgres, NATS and ingress on a local cluster, and the same manifests with a production overlay run on any conformant cluster. Compose on the VPS stays supported until the owner chooses to cut over.

## Design (to be fixed in ADR 0020, k01)
- **Kustomize**: one base, `local` (k3d) and `prod` (k3s) overlays. It is built into `kubectl`, and nine similar services do not justify a Helm chart.
- **Caddy stays the ingress**, as a Deployment with the existing Caddyfile and a certificate volume. It keeps h2c upstreams, the `/metrics` block and the ban on exposing `:9090`. `externalTrafficPolicy: Local`, because auth rate limits depend on the real client address.
- **Postgres and NATS are single-replica StatefulSets.** No operator at this size; encrypted `pg_dump` remains the backup.
- **Secrets**: SOPS with age, which backups already use.
- **Migrations** run as a step before rollout, not from every replica.
- **Image tags are commit SHAs**, never `latest`.

## What must change in the code first
- `/healthz` pings the database. As a liveness probe it would restart every pod during a database outage, so liveness and readiness must be split (k02).
- `database.Migrate` takes no lock, so two starting pods can race (k03).
- auth keeps its sign-in throttle in memory, telegram uses long polling, and the tasks reminder and calendar workers have no cross-replica claim. These three stay at one replica with the `Recreate` strategy.

## Non-goals
- No autoscaling, service mesh, managed cloud or HA database.
- No removal of the Compose deployment.
- No production cutover by an unattended run.

## Acceptance
- [ ] `just k8s-check` validates both overlays in CI.
- [ ] `just k8s-smoke` on a fresh k3d cluster registers a user, creates a family and writes one record in each domain.
- [ ] Only Caddy is reachable from outside; NetworkPolicies limit `:9090` to its known callers.
- [ ] Killing any pod, Postgres included, recovers without data loss.
- [ ] A bad image fails the rollout and the previous version keeps or resumes serving.
- [ ] A production backup restores into the cluster, and the cutover and rollback runbooks are rehearsed.

## Affected nodes
`golib:database` (276), all services, `infra/`, workflows. No contract changes.

## Known gates
`infra/**`, workflows, `services/auth`. The cluster, its credentials, DNS and the cutover are the owner's.

## Dependencies on other briefs
- 0009/o01 (private auth listener) before k05.
- 0009/o06–o09 (collector and monitoring config) before k14.
- 0008/v16 and v17 (pinned images) before k06 and k07, or the images are changed twice.

## Open questions
- Where does the cluster run? The current 1.6 GiB VPS is too small for k3s plus this stack. Suggested: one node with 2–4 vCPU and 8 GiB (k17).
