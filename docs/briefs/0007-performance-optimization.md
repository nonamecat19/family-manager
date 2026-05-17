# 0007 — Establish and enforce performance budgets

## Goal

Turn performance from an assumption into a measured property across backend runtime, Expo apps, Docker builds, local verification, and CI. Establish repeatable fixtures and budgets first, remove confirmed unbounded work, then optimize only where profiles and query plans show material benefit.

## Non-goals

- No production capacity choice without representative load and architecture unit A14.
- No removal of race tests, correctness checks, access-control checks, or generated-artifact verification to make pipelines look faster.
- No hand-edits to generated SDK or sqlc output.
- No speculative cache, index, concurrency, or precomputation changes without comparable before-and-after evidence.
- No duplicate implementation of architecture-audit units A03, A04, A05, A10, A13, or A14.

## Acceptance

- [ ] A checked-in performance harness seeds deterministic small, representative, and stress datasets and records the machine/device profile with every result.
- [ ] Runtime budgets cover RPC latency/errors, query count, database wait/saturation, worker backlog recovery, and memory.
- [ ] Mobile budgets cover release cold start, mounted-row growth or frame rate for long lists, retained query-cache size, and release export size.
- [ ] Delivery budgets cover Docker context size, warm and cold local verification, Turborepo cache behavior, and CI duration.
- [ ] Recipes, tasks, and notes primary lists have stable end-to-end continuation; no list performs work proportional to all historical rows, and recipe list query count is constant per page.
- [ ] Confirmed mobile virtualization defects are removed and validated on a reference Android release build.
- [ ] Finance aggregates and background workers are tuned only from recorded query plans or throughput profiles.
- [ ] Docker contexts exclude irrelevant dependencies and generated/native outputs.
- [ ] Build and verification changes preserve the existing correctness inventory.
- [ ] CI publishes a performance comparison and blocks only deterministic budget violations.
- [ ] `just verify`, `just graph-check`, and the final performance budget command pass.

## Affected nodes and blast radius

- `pkg:@fm/api`: four app dependents.
- `pkg:@fm/ui`: four app dependents.
- `app:finance`, `app:notes`, `app:recipes`, `app:tasks`: zero inbound dependents.
- `service:recipes`: 30 nodes; its additive pagination contract must walk API and app consumers.
- `service:tasks`: 48 nodes; its additive pagination contract must walk API and app consumers.
- `service:notes`: 29 nodes; its additive continuation contract must walk API and app consumers.
- `service:finance`: 94 nodes; query-plan work stays within existing contracts unless evidence requires an additive change.
- `golib:rpc` and `golib:database`: 230 nodes each; telemetry changes require broad verification.
- `infra:postgres`: 260 nodes; production capacity remains outside this brief.

The graph currently collapses same-named tables across logical databases, so service counts are conservative. Architecture unit A10 owns correction of that limitation.

## Known gates

- Changes under `.github/workflows/**`, `infra/**`, or deployment surfaces require human review.
- Any dependency addition or bump in a shared `libs/go/*` module requires human review.
- Additive migrations may run only against the local development database; destructive or non-local migration work stops.
- Additive proto fields are allowed, but each contract → codegen → service → package/app slice remains sequential with one owner.
- Performance cache tuning in `@fm/api` waits for architecture unit A03.
- Worker throughput tuning waits for architecture unit A05.
- Infrastructure connection and resource budgets remain coordinated with architecture unit A14.

## Evidence source

The source-backed findings and provisional measurement contract are in `docs/audits/2026-10-09-performance-audit.md`. That audit is the rationale; `docs/backlog/0007-performance-optimization.json` is the executable task graph.
