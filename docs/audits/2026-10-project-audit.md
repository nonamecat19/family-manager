# Project audit — October 2026

## Scope and execution

Audit the current working tree for concrete security, correctness, performance, and UI defects. Preserve the substantial changes already present at the start. The initial diff and status were recorded before editing; temporary snapshots were lost across an environment restart. Existing staged and unstaged changes were preserved. No deployment, migration application, or push is part of this audit.

Task graph: scope and graph extraction → parallel recipe backend, shared session, and UI reviews/fixes; coordinator owns Telegram runtime and capture lookup → targeted regression checks → full verification → independent review → report.

One writer per area. Public contracts remain stable. Compatible, published dependency patches are resolved separately; unavailable or incompatible upgrades are documented. Generated SQL bindings are produced by sqlc. The coordinator regenerates the knowledge graph.

## Impact and acceptance

| Node | Graph impact | Acceptance |
| --- | --- | --- |
| service:telegram | bot_offsets, chat_states, telegram_links and their two migrations | Runtime race tests: overload returns retryable failure, retry delivers once, shutdown rejects work |
| service:capture | 271 transitive nodes, including capture RPCs, its six tables, all Go services, all four Expo apps and @fm/api through generated SDK dependencies | Capture race tests; duplicate lookup preserves ownership/generation and uses existing unique key |
| pkg:@fm/auth | app:finance, app:notes, app:recipes, app:tasks, pkg:@fm/api | Deferred-promise regressions for load/logout/refresh/persistence ordering; package lint/typecheck/test |
| service:recipes | 271 transitive nodes through current SDK dependencies, including all apps and Go services | Authorization regressions and favorite transaction/count tests |
| pkg:@fm/ui, app:recipes | Shared UI reaches all four Expo apps; app:recipes has no dependents | Shared UI and recipe app lint/typecheck, focused behavior checks |
| golib:auth | 272 transitive nodes; direct auth, capture, family, finance, notifications, recipes, and tasks service dependencies | Race regressions for coalesced fetches, unknown keys, failed fetches, cancellation, rotation; independent review |
| golib:storage and Go build baseline | Storage reaches 272 nodes; Dockerized services generally reach 271 nodes, Telegram reaches five; workspace toolchain affects all Go modules | Patched-toolchain verification, lint, vulnerability scan, and independent build-configuration review |

## Fixed findings

| Area | Defect and fix | Evidence |
| --- | --- | --- |
| Recipe authorization | Subcategory reads and favorite lists lacked family scope. Taxonomy writes accepted foreign category/subcategory IDs. Queries now filter the caller's family; writes validate ownership and matching parent. | `services/recipes/internal/handler/security_test.go` |
| Recipe consistency | Favorite row and count changes could diverge under failures or concurrency. A transaction now locks the recipe before reading/toggling; raw transaction errors are sanitized. | Rollback, concurrent transaction, and begin/commit error regressions |
| Recipe performance/reuse | Favorites issued two detail queries per recipe. The normal recipe list and favorites now share batched detail loading: three queries for a nonempty favorites list instead of `1 + 2N`. | Batch call-count regression |
| Shared session | Delayed loads/refreshes could revive an ended session or clear a newer login; overlapping persistence could leave stale credentials stored. Guarded loads/results and serialized persistence fix these races. | Deferred-promise regressions in `packages/auth/src/session.test.ts` |
| Logout | A cleanup hook refreshing tokens incremented the generation and canceled logout. Session identity is now tracked separately from token rotation; logout revokes the latest token while preserving a superseding login. | 53 auth tests passed; separate reviewer passed |
| Signing-key fetches | Unknown JWT key IDs and simultaneous cache misses caused unbounded repeated JWKS fetches. A cancelable refresh gate and bounded cooldown coalesce requests and limit retries. | Five race regressions and separate reviewer passed; E23 hand review pending |
| Capture performance | Duplicate notification retries paged through the entire capture history. A SQL lookup now uses the existing unique key while retaining family/user/membership-generation scope. | Duplicate submission regression asserts one lookup and zero history-list calls |
| Telegram reliability | A full webhook worker pool acknowledged and dropped updates. Capacity failures now return 503 before acknowledgement; a canceled root context also rejects admission. | Saturation/retry and cancellation regressions; [Telegram retry contract](https://core.telegram.org/bots/api#setwebhook) |
| Recipe editing | Clearing a title reset the draft; save/upload errors were hidden and navigation preceded upload completion. Initialization is once per route; save/upload is awaited with visible errors, duplicate-submit protection, and retained created ID for retries. | Lint/typecheck and independent source review |
| Cooking timer | Counting timer ticks lost elapsed time during background suspension. A deadline plus foreground refresh tracks elapsed time and preserves fractions on pause. | Three countdown regressions |
| Shared accessibility | Settings switches lacked accessible labels/states; the device-denial control appeared enabled when invalid or busy. Shared controls now expose and enforce these states. | Shared UI and all consuming apps typecheck |
| Cleanup | Unused capture encryption helper/test key and formatting violations failed lint. Removed dead code and formatted affected files using Go 1.25. | Linter results below |

## Additional findings fixed during verification

- Release checks panicked on every readable migration because Go regex does not support negative lookahead. Replaced it with supported matching and explicit default detection; unreadable migration SQL now requires review. Manifest paths are resolved relative to the services directory and failures include the service name. Regression tests cover nullable/required/defaulted columns, multiple columns, unreadable files, and service-relative paths.
- Finance cleanup removed unreferenced wrappers, propagated publisher failures in transaction fakes, handled profiling output errors, and preserved context values during bounded shutdown cleanup.
- Tasks cleanup logs calendar-sync errors, checks event type assertions, removes unused helpers, and resolves formatter/static-analysis findings.
- Telegram emulator cleanup preserves request context where applicable, avoids unsafe error assertions, handles wrapped multipart errors, and checks response cleanup. These are separate from the webhook admission fix.
- Recipe outbox failures now wrap both causal errors, so callers can inspect either cause.

Additional impact: `service:finance` and `service:tasks` each reach 271 graph nodes through generated contracts; no contract/schema changes were made. The release Go module has no graph dependents. Acceptance for these slices is module lint/race tests and release regression tests.

## Verification

- Final `just verify`: passed after dependency installation with Node 24 and patched Go 1.26.9; Go build/vet/race tests, Java tests, all 37 TypeScript tasks, graph rebuild. Exit status: `tmp/project-audit/verify-patched-go.exit` = 0. The earlier Go 1.25.6 run also passed.
- Graph: 881 nodes, 2,881 edges, zero dropped edges.
- Targeted race suites: shared Go auth, recipes, capture handler/database, Telegram runtime passed.
- Shared TS auth: 53 tests passed; recipes countdown: 3 tests passed.
- Independent reviews passed for JWKS refresh safety, session/logout interleavings, recipe authorization/transactions, capture scope, webhook overload, and recipe editor/timer behavior.
- Independent Go release-baseline review passed: CI and all nine builder stages agree; storage and recipes resolve the patched dependencies with `GOWORK=off` and `-mod=readonly`. The [Go 1.26.9 Alpine image](https://hub.docker.com/v2/repositories/library/golang/tags/1.26.9-alpine) was confirmed in Docker Hub, including amd64 and arm64 manifests. Container images were not rebuilt in this audit.
- `just vuln` with Go 1.26.9 and the patched module graph: passed across all 17 modules with zero reachable vulnerabilities. The earlier Go 1.25.6 scan found 26 distinct reachable advisories in the standard library and `golang.org/x/net` 0.58.0. The remaining module-level advisory is [GO-2026-5932](https://pkg.go.dev/vuln/GO-2026-5932), concerning the unmaintained `golang.org/x/crypto/openpgp` package; the scan reports no affected imported packages or called symbols. Exit status: `tmp/project-audit/vuln-patched-go.exit` = 0; detail in `vuln-module-detail.log`.
- Aggregate `just lint-go`: all 17 modules passed with zero issues on Go 1.26.9. Exit status: `tmp/project-audit/lint-patched-go.exit` = 0.
- `pnpm install --frozen-lockfile`: passed after the security overrides; installed package versions confirmed.
- Production dependency audit: 31 → 11 advisories (critical 1 → 0; high 21 → 5; moderate 9 → 6).
- Durable local command logs: `tmp/project-audit/` (ignored by git).

## Review gate and limits

Shared Go auth changes are prepared but require human review before committing under `docs/autonomy.md`; tracked as E23 in `ESCALATIONS.md`. Dependency and Go release-baseline changes are tracked as E24 and E25. The full working-tree gate check also flags pre-existing CI, infrastructure, dependency, and auth Dockerfile edits. No commits, pushes, deployment, or migration application occurred.

The final gate check reports 11 STOP rules across auth, dependencies, CI, and infrastructure; see `tmp/project-audit/gates-final.log`. This is a review requirement, separate from the successful build/test/lint/vulnerability checks.

This audit fixes the concrete defects found; it does not establish that every possible defect is eliminated. Recipe concurrency tests use a transactional fake, not a live PostgreSQL contention test. UI changes were checked with tests/typechecking and source review, not a physical device or browser interaction run. The webhook fix addresses admission overload, not durable delivery after a process crash. Previously stored inconsistent recipe taxonomy/favorite data was not repaired. Existing cached signing keys remain valid until cache TTL expiry; discovery of new keys can be delayed up to five seconds. Initial recipe-create response loss and navigation away from an unsaved draft remain outside the upload-retry fix. Release SQL analysis remains heuristic, not a complete PostgreSQL parser; the release manifest also has pre-existing placeholder checksums and incomplete contract comparison, so it does not replace buf checks or migration review.


## Dependency patches and remaining work

Go builds now use 1.26.9 consistently in `go.work`, all nine Docker builder stages, and the deployment workflow's release-manifest builder; other Go CI jobs read `go.work`. Storage and recipes require `golang.org/x/net` 0.60.0, with its required `x/crypto` 0.57.0, `x/sys` 0.48.0, and `x/text` 0.42.0. Recipes also resolves `x/sync` 0.23.0. Those two module minima are 1.26.0 because the upgraded dependencies require it. The supported release baseline is documented in `docs/stack.md`.

Installed compatible versions: `shell-quote` 1.11.0, `@xmldom/xmldom` 0.9.12 (only its >=0.9 branch), `js-yaml` 4.3.2, `brace-expansion` 5.0.12 (only >=4 branches), `source-map-js` 1.2.2, and `compression` 1.8.2. Overrides preserve unaffected older branches and existing workspace changes.

The 11 remaining audit advisories span seven packages:

| Package | Remaining problem | Why not force-upgraded / next action |
| --- | --- | --- |
| `decode-uri-component` 0.2.2 | [Malformed URI decoding can exhaust CPU](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr) | Runtime-priority follow-up: Expo Router uses query-string 7's callable CommonJS import; current fixed package changes to ESM. Upgrade the consuming stack or review a compatible backport with deep-link regression tests. |
| `image-size` 1.2.1 | [JXL/HEIF](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) and [ICNS](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) parser loops | Metro's callable require differs from fixed 2.x exports. Upgrade Metro with its integration tests or use a reviewed adapter/backport. Build/asset-processing exposure. |
| `langsmith` 0.3.87 | Four advisories: [tracing SSRF](https://github.com/advisories/GHSA-v34v-rq6j-cj6p), [prototype pollution](https://github.com/advisories/GHSA-fw9q-39r9-c252), [redaction bypass](https://github.com/advisories/GHSA-rr7j-v2q5-chgv), [prompt deserialization](https://github.com/advisories/GHSA-3644-q5cj-c5c7) | Fixed versions cross the old LangChain parent's range. Review/update the local orchestrator's LangChain dependency family together. No prompt-pull/tracing use was identified in this audit; that is not proof of unreachability. |
| `uuid` 7/9/10 | [Buffer bounds checks](https://github.com/advisories/GHSA-w5hq-g745-h8pq) | Fixed >=11.1.1 crosses parent major ranges. Upgrade affected consumers together and test buffer-based calls. |
| `postcss-selector-parser` 6.1.4 | [Selector CPU exhaustion](https://github.com/advisories/GHSA-rj75-hqrm-r3gf) | Fixed 7.x crosses Tailwind 3/postcss-nested ranges. Review the styling toolchain upgrade or compatible backport. |
| `braces` 3.0.3 | [Nested-pattern stack exhaustion](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | Registry has no advertised patched 3.0.4 at check time; installing it failed. Recheck publication or review an upstream fix for backport. |
| `node-forge` 1.4.0 | [RSA signature verification issue](https://github.com/advisories/GHSA-86w9-cpqp-85rv) | Registry has no advertised patched 1.4.1 at check time. Recheck publication or review an upstream fix for backport. |

Advisory counts describe the dependency graph; they do not establish exploitability in a deployed application. Full initial and final audit JSON is retained under `tmp/project-audit/`. Dependency changes and remaining follow-ups are tracked in E24.

## Approved production follow-up — 2026-10-15

After the audit, the human explicitly approved applying Finance migrations `000005_event_outbox.up.sql` and `000006_member_revisions.up.sql` to production. Both committed successfully in a single guarded transaction after a verified Finance backup. The ledger now contains clean versions 1, 2, 5, and 6 with exact repository checksums. No application image was deployed or restarted. E26 in `ESCALATIONS.md` records the approval, backup path, preflight, independent review, and execution evidence.

Versions 3 and 4 remain unapplied. They are independent of the two approved table additions; version 4's pre-existing invalid partial-index predicate must be addressed before a future deployment runs all missing migrations. Production schema preparation does not activate the audit's application-code changes.

The human subsequently approved committing the two migration files: `54e9b0d`. Commit `702c9c5` contains their graph generated from the committed tree, excluding unrelated working changes. Existing staged changes were preserved byte-for-byte, and the working-tree graph was refreshed afterward. Neither commit was pushed; application-code and other audit changes remain uncommitted.
