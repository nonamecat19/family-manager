# 0009 — Observability and infrastructure hardening

## Goal
Know that production is broken before the family does, and find out why in minutes: metrics, logs and traces in one Grafana, alerts in Telegram, backups that leave the box, and a deploy path that does not log in as root. Works with Compose today and is reused by Kubernetes (0010).

## Current state
- Prometheus runs only in local compose, and its config does not scrape tasks or capture.
- Alert rules exist only as a table in `infra/README.md`; several name metrics nobody exports.
- Tracing (ADR 0006) was decided and never built. Production logs are `docker compose logs`.
- The README says backups never leave the box. `backup.sh` has an off-site branch, but its `s3` mode has no endpoint option, which R2 needs.
- Documented pool sizes are not applied: services never set `MaxConns`.
- `RedeemLinkToken` is reachable from the internet (E1).
- The VPS has 1 vCPU and 1.6 GiB RAM, and container limits already total about 2.2 GiB. **The monitoring stack does not fit there.**

## Design
- Services emit OTLP traces, Prometheus metrics and JSON logs. An Alloy agent collects all three and is the only monitoring process on the application host.
- Prometheus, Loki, Tempo, Grafana and Alertmanager live in a separate compose file that runs on a laptop, a second host or in Kubernetes.
- Labels stay bounded: never user, family, SQL text, event id or URL. Logs and traces never carry tokens, note text, amounts or raw bank notifications.

## Non-goals
- No service mesh, no multi-region, no paging rotation.
- No duplicate of 0007/p02: its Go metrics landed in 3423e80, so o04 only fills gaps.

## Acceptance
- [ ] One request can be followed app → service → database → NATS event → consumer in Grafana, and its log lines open from the trace.
- [ ] Every service has RPC, pool and worker metrics, and dashboards are provisioned from git.
- [ ] Each alert has a `promtool` test and a runbook; a test alert reaches Telegram.
- [ ] An external check notices when the whole VPS is down.
- [ ] A backup restored from off-site storage passes the drill.
- [ ] `RedeemLinkToken` and auth metrics are not reachable through Caddy.

## Affected nodes
`golib:logger` (278), `golib:rpc`, `golib:database`, `golib:events` (276 each), `service:auth` (275), every service, `infra/`, workflows.

## Known gates
`services/auth`, shared Go dependencies, `infra/**`, workflows and compose files. Credentials and hosting are the owner's.

## Open questions
- Where does the monitoring stack run: second small VPS, resized VPS, or Grafana Cloud (o20)?
- Is a third-party crash reporter acceptable for family data, or self-hosted only (o16)?
