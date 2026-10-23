# 0008 — Refresh every toolchain and dependency

## Goal
Bring Go, Node, Java, Rust, Expo, container images, CI actions and code generators to current supported versions, one ecosystem per commit, so security patches apply again and upgrades become routine instead of a yearly event.

## Non-goals
- No product changes and no redesign while upgrading.
- No prerelease versions. NativeWind 5 was still `5.0.0-rc.2` on 2026-12-07, so Tailwind 4 waits (v19).
- No TypeScript 7: `typescript-eslint` 8.74.0 requires `<6.1.0`, and Expo 58 recommends `~6.0.3`.
- No production deploy. The undeployed work on `master` should be released from the sha recorded by v01, before any upgrade commit: `git push origin <sha>:master`.

## Target versions (checked 2026-12-07; recheck when a unit starts)
| area | now | target |
|---|---|---|
| Go | 1.26.9 | 1.27.4 |
| golangci-lint / buf / sqlc | 2.12.2 / 1.72.0 / 1.31.1 | 2.15.0 / 1.76.0 / already latest |
| pgx / connect-go / nats.go | 5.10.0 / 1.21.0 / 1.53.1 | 5.13.0 / 1.21.1 / 1.56.0 |
| jwt / minio-go / client_golang / x/crypto | 5.3.1 / 7.3.0 / 1.24.1 / 0.57.0 | 5.4.0 / 7.4.1 / 1.25.0 / 0.60.0 |
| bubbletea / lipgloss | 2.0.9 / 2.0.3 | 2.2.0 / 2.1.1 |
| Expo / React Native / React | 57 / 0.86.3 / 19.2.8 | 58.1.1 / 0.88.1 / 19.3.0 (the Expo 58 pair, not 19.3.1) |
| TypeScript | 5.9.3 | 6.0.3 |
| pnpm | 11.5.0 | 12.26.0 |
| Spring Boot / Gradle | 4.1.1 / 9.7.1 | 4.2.0 / 9.9.3 |
| Testcontainers / minio-java | 1.21.3 / 8.6.0 | 2.0.5 / 9.0.4 |
| NATS / Prometheus images | 2.10 / 3.5.0 | 2.15.3 / 3.16.0 |
| MinIO image | `latest` | upstream repository is archived: replace (v18) |

## Acceptance
- [ ] `just verify`, `just lint-go`, `just vuln` and `just check-desktop` pass on the new toolchain.
- [ ] Release APKs of all five apps build and launch on Android.
- [ ] `pnpm audit --prod` has no high or critical advisory without a written reason.
- [ ] No image uses `latest`; every Go module, the Java service, Cargo and Docker are covered by Dependabot.
- [ ] The superseded Dependabot PRs are closed.

## Affected nodes
Every service and app. `golib:rpc`, `golib:database` and `golib:events` reach 276 nodes each, `golib:logger` 278, `service:auth` 275, `pkg:@fm/config` 12, `pkg:@fm/ui` 5.

## Known gates
Lockfile, `go.work`, shared `libs/go/*`, auth, workflows, compose and `infra/**` changes all STOP, so most units need human review. v15 needs an Android device, v19 needs a stable NativeWind 5.

## Open questions
- Which S3 server replaces MinIO in development (v18)?
