# Performance optimization audit design

## Goal

Produce a source-backed performance audit and an executable backlog for runtime and delivery performance without changing production code in this pass.

## Outputs

- `docs/audits/2026-10-09-performance-audit.md` records evidence, confidence, impact, and recommended treatment.
- `docs/briefs/0007-performance-optimization.md` defines the optimization program and its completion conditions.
- `docs/backlog/0007-performance-optimization.json` expresses the work as dependency-aware, acceptance-tested units.

## Method

The audit distinguishes confirmed scaling defects, structural risks, and measurement gaps. Static findings must cite a source line. Local observations may establish build-context size and repository shape, but they do not stand in for production traces or representative load tests. Optimization units begin with a reproducible baseline harness, then address confirmed hot paths, then tune measured risks, and finally establish regression gates.

The backlog keeps vertical contract changes sequential within a unit. Independent app, service, and delivery units may run in parallel only after the baseline unit. Every optimization must preserve correctness coverage and report before-and-after results on the same fixture and hardware profile.

## Scope

Runtime scope includes RPC latency, SQL plans and query counts, database pool pressure, background-worker throughput, application startup, rendering, query-cache retention, memory, and bundle size. Delivery scope includes Docker contexts and layers, Turborepo invalidation, Go verification structure, CI duration, and performance regression reporting.

## Boundaries

This audit does not declare production latency from static inspection, choose infrastructure capacity without load data, weaken race or correctness checks, apply migrations, edit generated files by hand, or implement any optimization. Existing architecture-audit units remain authoritative for cache isolation, release safety, Java test enforcement, durable events, graph semantics, and infrastructure capacity planning.

## Completion

The documentation is complete when findings are evidence-classified, all high-impact findings map to a backlog unit or an explicit existing dependency, each unit has files, graph nodes, dependencies, a gate, and a command-based acceptance check, and the JSON backlog passes parsing and dependency validation.
