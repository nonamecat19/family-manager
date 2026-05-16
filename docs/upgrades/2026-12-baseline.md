# Pre-upgrade baseline, 2026-12-07 (0008 v01)

Everything here was measured on `master` before any 0008 upgrade commit.

## RELEASE_SHA

```
RELEASE_SHA=b23bf2856d686fa6edc5376215661e57e0f71018
```

This is `b23bf28`, `fix(notes): give a new note a fallback title so the server accepts it`, the
parent of the commit that adds this file. The owner releases it first, as a fast-forward:

```
git push origin b23bf2856d686fa6edc5376215661e57e0f71018:master
```

Nothing has been pushed or deployed. Read the next section before pushing.

## Before releasing

- **The CI `lint-go` job is expected to fail on RELEASE_SHA.** golangci-lint 2.12.2 under
  Go 1.26.9 reports one finding (see below). `deploy.yml` runs only after a successful `verify`, so
  the push would not deploy until this is fixed or the owner dispatches `deploy` by hand.
- **Unpushed range.** `origin/master..RELEASE_SHA` is 244 commits, 891 files, +87872 / -9438.
  `origin/master` is `4db43e134f6f03ae4cd24d8b4fb57c79823b928c`, confirmed with `git ls-remote`.
- **E16 range review is open.** `just gate-check-range` on `origin/master..RELEASE_SHA` exits 3 with
  31 STOP findings: workflows, `go.work`, `pnpm-lock.yaml`, compose, `infra/**`, `libs/go/auth`,
  `services/auth`, and destructive statements in family, finance, notifications and recipes
  migrations.
- **Capture is not deployed (E29).** It is missing from the `deploy.yml` build matrix and from
  `infra/deploy.sh`, and the VPS keeps its own compose copy (first-deploy steps in
  `infra/README.md`). Pushing `master` deploys the other services.
- **Finance migrations 3 and 4 are unapplied in production (E26).** Production recorded versions
  1, 2, 5 and 6 on 2026-10-15. Deploying finance runs the pending 3 and 4. E26 was written when
  000004 could not apply; the predicate was fixed on 2026-12-06 (E16 follow-up). Production was not
  rechecked for this baseline.
- **The performance budget can block the deploy (E32).** The `perf` job is part of `verify`, has
  never run on GitHub, and its export sizes have not been reproduced on `ubuntu-latest`. It was not
  run for this baseline.

## Verification at RELEASE_SHA

`just verify` was not run as one command: the host has no JDK 26. Its four parts were run
separately.

| part | how | result |
|---|---|---|
| `check-go` | host, `just check-go`, go1.27.4-X:nodwarf5 | passed, 17 modules, 0 failed |
| `check-java` | `./gradlew --no-daemon test` in `eclipse-temurin:26-jdk` (docker socket, host network) on a `git archive` copy of RELEASE_SHA; the recipe's version-pin greps run on the host | passed, 125 tests, 0 failed, 0 skipped, 21 suites |
| `check-ts` | host, `just check-ts`, Node 22.23.3, pnpm 11.5.0 | passed, 43/43 tasks, all from the turbo cache |
| `check-ts`, uncached | `pnpm turbo run test --force` and `pnpm turbo run lint typecheck --force` | passed, 15/15 and 29/29 tasks; lint prints warnings |
| `graph` | `just graph`, `just graph-check` | passed, 890 nodes, 2946 edges, 0 dropped |
| `just vuln` | host, govulncheck 1.7.0, DB of 2026-12-04, go1.27.4 | passed, 17 modules, no called vulnerability; some required modules have uncalled advisories |

The govulncheck run used the host Go 1.27.4, not the 1.26.9 that CI and the images use.

Not run: `check-integration`, `check-desktop`, `proto-check`, `proto-clean`, `sqlc-clean`,
`perf-check`, end-to-end and on-device tests.

## golangci-lint

`GOTOOLCHAIN=go1.26.9`, golangci-lint 2.12.2 (binary built with go1.27.0), `golangci-lint run ./...`
in each of the 17 modules. **Red:** 16 modules report 0 issues, `services/notifications` reports 1:

```
services/notifications/internal/dbtest/fake.go:176:3: QF1001: could apply De Morgan's law (staticcheck)
```

It was left unfixed here, because v01 changes documentation only.

## Test counts

| suite | passed | skipped | failed |
|---|---|---|---|
| Go, `go test -json -count=1`, including subtests (1016 top-level) | 1333 | 7 | 0 |
| Java, notes | 125 | 0 | 0 |
| TypeScript | 393 | 0 | 0 |

Go skips: capture 3, events 1, family 1, finance 1, tasks 1. No integration database URLs were set.

| Go module | passed | TS package | passed |
|---|---|---|---|
| services/capture | 313 | @fm/api | 180 |
| services/tasks | 234 | @fm/auth | 77 |
| services/telegram | 161 | @fm/widgets | 41 |
| services/finance | 154 | @fm/i18n | 29 |
| services/auth | 140 | @fm/app-notes | 24 |
| services/recipes | 70 | @fm/theme | 16 |
| services/family | 53 | @fm/app-home | 16 |
| services/notifications | 52 | @fm/app-recipes | 10 |
| apps/tui | 49 | | |
| libs/go/rpc | 26 | | |
| libs/go/database | 24 | | |
| libs/go/events | 19 | | |
| libs/go/auth | 15 | | |
| libs/go/storage | 10 | | |
| tools/release | 10 | | |
| libs/go/logger | 3 | | |
| sdk/go | 0 | | |

## `pnpm audit --prod`

Exit 1. 44 advisories: 1 critical, 17 high, 19 moderate, 7 low.

| package | critical | high |
|---|---|---|
| cross-spawn (locked 7.0.6) | 1 (GHSA-ghv9-86vm-4v8m) | 2 |
| node-forge | | 8 |
| image-size (locked 1.2.1) | | 2 |
| ws | | 2 |
| langsmith (locked 0.3.87, via `packages/orchestrator`) | | 1 |
| zod | | 1 |
| decode-uri-component | | 1 |

## Release APK sizes

All five were freshly built from RELEASE_SHA on 2026-12-07 with
`just build-apk-release production <app>` (JDK 17, Node 22.23.3). None was reused, installed or
launched.

| app | bytes | MiB |
|---|---|---|
| finance | 108270062 | 103.3 |
| home | 106506026 | 101.6 |
| notes | 108096720 | 103.1 |
| recipes | 108480278 | 103.5 |
| tasks | 109082268 | 104.0 |

## Versions

| area | version |
|---|---|
| Go (`go.work`, CI, build images) | 1.26.9 (host: 1.27.4) |
| golangci-lint / buf / sqlc | 2.12.2 / 1.72.0 / 1.31.1 |
| govulncheck (local; CI installs `@latest`) | 1.7.0 |
| connect-go | 1.20.0 in 9 `go.mod`, 1.21.0 in 3 |
| golang.org/x/crypto | 0.55.0 in 7 `go.mod`, 0.57.0 in 2 |
| pgx / nats.go / jwt | 5.10.0 / 1.53.1 / 5.3.1 |
| minio-go / client_golang / protobuf-go | 7.3.0 / 1.24.1 / 1.36.12 |
| bubbletea / lipgloss | 2.0.9 / 2.0.3 |
| Java / Spring Boot / Gradle | 26 / 4.1.1 / 9.7.1 |
| Testcontainers / minio-java / protobuf-java | 1.21.3 / 8.6.0 / 4.36.2 |
| Node (CI) / pnpm / turbo | 22 / 11.5.0 / 2.10.12 |
| TypeScript / ESLint / typescript-eslint | 5.9.3 / 10.9.1 / 8.68.0 |
| Expo / expo-router | 57.0.18 / 57.0.17 |
| React Native / React / react-native-screens | 0.86.3 / 19.2.8 / 4.26.2 |
| NativeWind / Tailwind CSS | 4.2.6 / 3.4.19 |
| connect-es and connect-web / protobuf-es / TanStack Query | 2.1.2 / 2.14.0 / 5.102.8 |
| Rust / Tauri | 1.95.0 / 2.11.5 |
| Postgres / NATS / Prometheus images | `18-alpine` / `2.10-alpine` / `v3.5.0` |
| Caddy / MinIO images | `2-alpine` / `latest` |
| Go runtime image | `distroless/static-debian12:nonroot` |
