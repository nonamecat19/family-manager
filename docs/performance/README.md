# Performance harness

This harness defines deterministic workload fixtures, captures a host or optional Android device profile, and checks versioned metric results against a provisional budget manifest. It does not benchmark production code by itself. Results remain comparable only when the baseline and candidate use the same profile key and workload.

## Commands

From the repository root:

```sh
python3 tools/perf/perf.py smoke
python3 tools/perf/perf.py check baseline
python3 tools/perf/perf.py profile --output /tmp/perf-profile.json
python3 tools/perf/perf.py profile --android --output /tmp/perf-android-profile.json
python3 tools/perf/perf.py compare baseline-result.json candidate-result.json
```

`smoke` validates the checked-in deterministic small, representative, and stress datasets and validates the baseline result against the manifest. `check baseline` checks the illustrative checked-in sample. The `just perf-smoke` and `just perf-check baseline` recipes can invoke these commands directly once wired by the repository task runner.

The fixtures contain 10, 100, and 1,000 seeded task-like records. They are harness input data, not a claim that a given service or app has been benchmarked. Regenerate a fixture only by changing the deterministic generator and reviewing the resulting checked-in JSON.

## Go runtime telemetry

`just perf-check telemetry-go` runs the telemetry tests in the shared Go modules. Services expose the series on their existing `/metrics` listener.

| series | labels | source |
|---|---|---|
| `db_pool_connections`, `db_pool_max_connections` | `state` | `libs/go/database` pool statistics |
| `db_pool_acquires_total`, `db_pool_acquire_duration_seconds_total`, `db_pool_empty_acquires_total`, `db_pool_empty_acquire_wait_seconds_total`, `db_pool_canceled_acquires_total` | none | `libs/go/database` pool statistics |
| `db_query_duration_seconds` | `result` | pgx query tracer, including transaction control statements; batch and copy are not traced |
| `rpc_client_requests_total`, `rpc_client_request_duration_seconds` | `procedure`, `code` | `rpc.ObserveClient` on tasks, notifications and telegram clients |
| `worker_batch_duration_seconds`, `worker_items_total`, `worker_batch_errors_total`, `worker_oldest_pending_age_seconds` | `worker`, `result` | outbox relays, reminders, calendar sync, push receipts, telegram tasks scheduler |
| `events_handle_duration_seconds`, `events_handled_total`, `events_redelivered_total`, `events_delivery_age_seconds` | `subject`, `result` | JetStream consumers, labelled by the subscribed subject |

Label values come from code constants and generated procedure names. No series is labelled by user, family, SQL text, event id or URL.

The oldest pending age is the age of the oldest item in the batch just read. Rows waiting out a retry delay are not claimable and do not count. The recipes outbox claim does not return a creation time, so it has no age. Finance schedulers, the finance member projection poller and capture workers have no `worker_*` series yet.

Acquire wait and saturation derive from the pool series. These numbers feed architecture unit A14; pool sizes are unchanged.

## Background worker catch-up

`just perf-check workers` runs the `TestBacklog*` tests and compares each reported 10,000-item drain with `worker_backlog_10000_seconds` and `worker_errors_per_10000`. The stores and external APIs are in-memory fakes, so the timings prove bounded control flow, not production throughput. Errors are injected by the tests.

The JetStream case needs a disposable broker and is skipped without one:

```sh
docker run -d --rm --name fm-perf-nats -p 127.0.0.1:14229:4222 nats:2.10-alpine -js
NATS_TEST_URL=nats://127.0.0.1:14229 just perf-check workers
docker stop fm-perf-nats
```

The consumer buffer was chosen from a local 10,000-event drain: one buffered message took 35 to 155 s, 16 took 1.4 s and 64 took 1.2 s. Heartbeat subscribers wait on slow external APIs, where a buffered message would outlive its 30 s acknowledgement window unheartbeated, so they keep one.

| worker | batch | per pass | concurrency | retry and memory bound | on shutdown |
|---|---|---|---|---|---|
| JetStream consumers | 16 buffered messages, 1 for heartbeat subscribers | continuous | 1 per durable | 1000 unacknowledged, 5 deliveries | waits up to 5 s for the running handler (notifications stops its consumers together), unacknowledged messages are redelivered |
| tasks reminders | 100 | 100 batches, within a 30 s tick | 1 | a failing reminder is attempted once per pass | stops between reminders, a published reminder is still acknowledged |
| push receipts | 1000 | 10 batches, stops when a batch removes less than half | 1 | tickets expire after 24 h | stops between batches |
| calendar sync | 1 connection | all connections, 64 retries | 1, single owner | 10000 queued pushes, further new items are dropped, logged and counted as `worker_items_total{result="dropped"}`; a dropped item reaches Google only when it changes again | stops between connections, the in-memory queue is abandoned |
| telegram tasks | 50 reminders per user | all linked users | 1 | next tick | stops between messages, a sent message is still acknowledged |
| recipes outbox | 1 | continuous | 1 | 10 s publish timeout | stops between events, rows stay queued |
| family outbox | 50 | continuous | 1 | 10 s publish timeout, 5 min maximum delay | stops between events, rows stay queued until the lease ends |

## App export budgets

```sh
just perf-check app-tasks
just perf-record app-tasks
```

`check app-<name>` runs a clean production `expo export` for Android and web and compares the total Hermes bytecode size and web JavaScript size with [app-baseline-v1.json](app-baseline-v1.json). Growth beyond `release_export_mb.max_regression_percent` in the manifest fails. This is the only blocking app budget. `EXPO_PUBLIC_*` variables are stripped, `.env` files are ignored and `EXPO_PUBLIC_API_ENV` is pinned to `production`, so results depend on the tree and the installed dependencies. Repeated exports differed by at most one byte. Dependencies must be installed with Node 22, the CI version.

Android cold start is the median `TotalTime` of ten `adb shell am start -W` launches. It is printed and never fails the check. It is skipped with a reason when `adb`, a device or the installed package is missing, and it measures whatever build is installed.

Record a new baseline only with a reviewed change that explains the size difference.

## Local verification

`just perf-check verify` is deterministic and checks two things: `check-go` still runs build, vet and race plus shuffle tests for every module and reports every failing module, and Turborepo hashes miss and hit as expected across nine kinds of change in a temporary copy of the tree. It needs installed dependencies. Timings are recorded here and are not blocking.

`just check-go` checks four modules at a time (`CHECK_GO_JOBS` overrides it) and no longer stops at the first failing module. Measured on a 16-core machine that was also running other work (load average 11 to 40), three samples each, with `python3 tools/perf/verify/bench_go.py`:

| path | one module at a time, median | four modules, median |
|---|---|---|
| cold build cache | 165.2 s | 109.0 s |
| warm build cache | 36.8 s | 14.0 s |

`check-ts` on the same machine took a 12.8 s median with `--force` and 0.30 s fully cached.

Turborepo inputs, before and after:

| change | before | after |
|---|---|---|
| `libs/proto` without regeneration | every task misses | every task hits; generated `sdk/typescript` is what invalidates |
| root `.env` | every task misses | every task hits |
| `@fm/config` or another workspace dependency | `lint` served stale results | dependents miss |
| an app's `tailwind.config.js` | `@fm/theme` test served a stale result | it misses |
| an app's `.env*` file | `build` served a stale result | that app's `build` misses |

The median hit rate across the nine scenarios rose from 0.57 to 0.89. `EXPO_PUBLIC_*` variables still invalidate every task of the Expo apps through Turborepo framework inference.

## Budgets in CI

```sh
just perf-check all
```

`all` runs every check even after a failure and exits non-zero only when a blocking one fails. `PERF_REPORT_DIR` writes `budgets.json` and `budgets.md`. A blocking check is stopped after 900 s and a reported one after 300 s, so a hung reported check cannot fail the run.

| check | blocks | why |
|---|---|---|
| `smoke` | yes | checked-in fixtures and manifest |
| `telemetry-go` | yes | tests with no timing threshold |
| `verify` | yes | module inventory and Turborepo hashes |
| `docker-context` | yes | size of the context Docker receives from a checkout, against `docker_context_mb.max` only, not its regression percentage; needs BuildKit |
| `app-<name>` | yes | production export size |
| `workers` | no | wall-clock timings on a shared runner |
| Android cold start | no | needs a device; skipped in CI |

The `perf` job in `.github/workflows/verify.yml` runs `all` and uploads the report. The `ts` job uploads the Turborepo run summary and `job-durations` uploads per-job timings. None of the three uploads can fail the workflow. `deploy` runs only after a successful `verify`, so a blocking budget failure on `master` also stops the deploy.

Warm and cold image rebuild behaviour is not measured. Java checks stay in the `java` job.

## Result format

Results use `result_version: 1`, a `profile` object, and `samples`, where each metric maps to an array of numeric observations. The profile must include `comparison_key`; create a machine profile with the `profile` command and copy it into the result. Collect at least 10 observations for meaningful median and p95 comparisons. Metric names, units, statistic selection, absolute limits, and allowed regressions live in [budgets-v1.json](budgets-v1.json).

`compare` reports baseline, candidate, absolute and percentage delta, candidate sample count, and candidate profile for every metric. It rejects a different profile key, missing metrics, excessive relative regression, or an absolute budget violation. Lower-is-better metrics compare positive candidate deltas as regressions; higher-is-better metrics reverse that direction.

The manifest covers RPC latency and error rate, query count at three fixture sizes, database wait and saturation, worker recovery and errors, process memory, Android cold start and list behavior, query-cache size, release export size, Docker context, warm/cold local verification, Turborepo cache hit rate, and CI duration. Collection adapters for those systems are intentionally separate from this shared format.

## Interpreting budgets

The thresholds are provisional guardrails transcribed from the 2026-10-09 performance audit. `baseline-v1.json` is illustrative validation data so the CLI can prove its schema and budget behavior without claiming local or production measurements. Replace it with measured data and a captured profile before using comparisons to justify an optimization or production capacity decision. Machine-local results are not production SLOs.

The Android profile avoids storing the device serial; it stores only a short one-way serial hash along with model, manufacturer, Android release, and SDK. An unavailable device is recorded explicitly, allowing host-only smoke checks.
