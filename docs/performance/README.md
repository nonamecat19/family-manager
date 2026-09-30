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

## Result format

Results use `result_version: 1`, a `profile` object, and `samples`, where each metric maps to an array of numeric observations. The profile must include `comparison_key`; create a machine profile with the `profile` command and copy it into the result. Collect at least 10 observations for meaningful median and p95 comparisons. Metric names, units, statistic selection, absolute limits, and allowed regressions live in [budgets-v1.json](budgets-v1.json).

`compare` reports baseline, candidate, absolute and percentage delta, candidate sample count, and candidate profile for every metric. It rejects a different profile key, missing metrics, excessive relative regression, or an absolute budget violation. Lower-is-better metrics compare positive candidate deltas as regressions; higher-is-better metrics reverse that direction.

The manifest covers RPC latency and error rate, query count at three fixture sizes, database wait and saturation, worker recovery and errors, process memory, Android cold start and list behavior, query-cache size, release export size, Docker context, warm/cold local verification, Turborepo cache hit rate, and CI duration. Collection adapters for those systems are intentionally separate from this shared format.

## Interpreting budgets

The thresholds are provisional guardrails transcribed from the 2026-10-09 performance audit. `baseline-v1.json` is illustrative validation data so the CLI can prove its schema and budget behavior without claiming local or production measurements. Replace it with measured data and a captured profile before using comparisons to justify an optimization or production capacity decision. Machine-local results are not production SLOs.

The Android profile avoids storing the device serial; it stores only a short one-way serial hash along with model, manufacturer, Android release, and SDK. An unavailable device is recorded explicitly, allowing host-only smoke checks.
