# ADR 0027 — Shared libraries: one copy of what services and apps repeat

- Status: accepted
- Date: 2026-12-09
- Keeps: [0005](0005-auth.md) (`libs/go/auth` is the only token verifier), [0008](0008-rpc-interceptors.md)
  (interceptor order, `rpc.Internal`), [0018](0018-capture-data-at-rest.md) (sealed capture data),
  [0021](0021-design-system.md) (no app-local UI), [0026](0026-notes-in-go.md) (notes in Go)
- Brief: [0016](../briefs/0016-shared-libraries.md), backlog `docs/backlog/0016-shared-libraries.json`

## Context

Nine Go services and four Expo apps were each built by copying the previous one. The brief measured
170 exact Go clones (3.9% of lines) and 108 TypeScript clones (2.9%), and a larger amount of the same
logic written slightly differently: server start-up and shutdown in every `cmd/server/main.go`, viper
env config, `store.InTx`, the caller and stale-membership checks, the member-revision projection, the
event outbox relay, the Postgres test fixture, sealed boxes, and in the apps the session bootstrap,
sign-in, family gate, onboarding, widget runtime and the endpoint table.

Every copy has drifted a little. Some drift is deliberate (family's ReadCommitted transactions, request
limits from 64 KiB to 16 MiB), some is not (capture's public mux has no `RejectNUL`; notes answers
`FailedPrecondition` for a token without a subject where finance answers `Unauthenticated`). A fix made
in one copy is not made in the others, and a new service starts as a tenth copy.

## Decision

### Libraries are layered by what they depend on

- **A helper that needs only one existing module goes into that module.** No `go.work` change is
  needed, and the module's dependencies do not grow.
  - `libs/go/database`: `database.InTx` (generic over the sqlc `Querier`, with an isolation option)
    and `database/pgtest` (the Postgres test fixture). pgx only.
  - `libs/go/rpc`: `rpc.Invalid`, `rpc.Reject`, `rpc.RequireRunes`, and `rpc/rpctest.WantReason`.
    connect only.
- **Composition goes into one new module, `libs/go/service`.** It combines auth, rpc, database,
  events and viper, with the packages `config`, `serve`, `caller`, `membership`, `outbox` and
  `servicetest`.
- **Sealed boxes go into a small module, `libs/go/seal`.** Putting them in `service` would pull viper
  and pgx into code that encrypts.
- Both new modules are registered in `go.work` in one gated commit (s07). Until then they are built
  and tested with `GOWORK=off`, as 0015/g02 did.
- No unit bumps a dependency of a shared module. The new modules reuse the versions already in the
  workspace.

### `libs/go/auth` is never edited

`service/caller` and `service/servicetest` call the existing `fmauth.Require` and `fmauth.WithClaims`.
Changing the verifier or the interceptor stays a hand-reviewed change under ADR 0005.

### Differences are options, never normalized

A library takes what differs between services as an option: request size limit, interceptor list,
isolation level, worker metric name, refusal codes and messages, the subject-to-message registry, the
sealing domain. If two services behave differently today, they behave differently afterwards. Each
difference the pins find is recorded as an escalation for the owner, with the pin that shows it.

### Pin, then move

Every adoption unit depends on a characterization unit that records today's behaviour as a test:

- **wiring** (s14): a protected rpc without a token, a NUL in a string field where `RejectNUL` is
  installed and where it is not, the maximum body, probes on both listeners, `/metrics` only on the
  internal one, h2c prior knowledge;
- **env** (s15): every default, every key, the exact error text for a missing or invalid value;
- **refusals** (s16): code, reason and message for each caller and membership case;
- **outbox** (s17): the retry ladder, the dead-letter threshold, unsupported subjects, lenient decode,
  publish id, trace parent, metric names.

A pin passes before and after its adoption unit without being edited, and stays as a regression test.
One service per adoption unit, so `cmd/server/main.go` has one writer at a time.

### TypeScript: headless logic in packages, visuals with 0011

Hooks and pure helpers go into `@fm/api` (`createSessionRefresher`, `sessionRedirect`, `useFamilyGate`,
`useSignInForm`, `useCreateFamilyFlow`, `useApproveDevice`, `useConnectedAccounts`, `appExtra`) and
`@fm/widgets` (`createAppWidgetRuntime`). They take callbacks and translated strings, and never import
`expo-router` or a component. 0011/d21 builds the visual blocks; route files combine the two.

Build config every app repeats (the slim Metro resolver, the endpoint table) goes into `@fm/config`.
Each is a STOP under `packages/config` and gets one gated unit. E43 still holds: no preset or colour
diff.

### A ratchet keeps the result

`tools/dup-report` counts each repeated pattern from the brief's table by a fixed rule, with no
dependency. It stores a baseline in `tools/dup-report/baseline.json`, fails when any count grows, and
can only lower the baseline. It works the way `just ui-boundary` does: a tenth copy of `newServer`
fails the check.

## Open questions, answered with defaults the owner may reverse

1. **Unify the differences the pins find?** No, not in this brief. Each is recorded as an escalation
   with its pin. Adding `RejectNUL` to capture is a security fix the owner can approve separately, as
   E48 did for auth.
2. **One new Go module or several?** Two: `libs/go/service` for composition and `libs/go/seal` for
   crypto, registered in a single `go.work` commit.
3. **Who rewrites the route files first, 0011 or 0016?** 0011, as planned. If 0011 has not started its
   app migrations when 0016 reaches them, the owner may let 0016 go first; each file is still rewritten
   once.
4. **Keep notes' hand-written Java-compatible event parser?** Yes, behind the shared `membership`
   interface, while the parity suite exists. After the Java tree is deleted, an escalation may propose
   the generated decoder with a fixture proving identical results.
5. **Require every service's test database in `check-integration`?** Yes, with one naming rule
   (`<SERVICE>_TEST_DATABASE_URL`, found from `pgtest` users). It needs the gated CI hunk in s40.
6. **Run the duplication ratchet in CI?** Yes, as a `just dup-report` check that `just verify` can
   call. A separate `verify.yml` job would be a gated change and is not proposed.

## Alternatives

- **One module for everything shared.** Rejected: crypto would depend on viper and pgx, and every
  helper would need the `go.work` gate.
- **Normalize while moving.** Rejected: it mixes behaviour changes into refactors that are verified by
  "nothing changed", and some differences (auth codes, isolation levels) are access-control decisions
  for the owner.
- **jscpd as the ratchet.** Rejected: it adds a dependency and finds only copy-paste, not the same
  logic written differently.

## Consequences

- A new service starts on `libs/go/service`; the `new-service` skill scaffolds that.
- A behaviour fix in a shared helper reaches every adopter at once; a per-service option is the only
  way to make one service differ.
- The pins add tests to every service and keep the differences visible until the owner rules on them.
- `libs/go/database` and `libs/go/rpc` gain packages but no dependencies.
