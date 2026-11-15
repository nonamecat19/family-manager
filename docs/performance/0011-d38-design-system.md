# 0011/d38 — performance after the design-system migration

Measured 2026-12-11 on the tree at 26ff57a7 ("before") and at 62bc1844 ("after"), against the
app export baseline recorded at ad114794 in [app-baseline-v1.json](app-baseline-v1.json). The
baseline and the budgets in [budgets-v1.json](budgets-v1.json) were not changed.

Commands, with a stub `adb` that reports no device first in `PATH`:

```sh
just perf-check baseline
just perf-check app-finance   # and app-home, app-notes, app-recipes, app-tasks
pnpm turbo run build --filter='./apps/*'
```

`perf-check baseline` only validates the illustrative checked-in sample in `baseline-v1.json`
and writes nothing; it passed. `perf.py record` was not run. The build of all five apps passed.

## JS export size

Single exports (n=1), production mode, `EXPO_PUBLIC_*` stripped. The limit is +5% over the
recorded baseline (`release_export_mb.max_regression_percent`).

| app | metric | baseline (ad114794) | before (26ff57a7) | after (62bc1844) | after − before | after vs baseline |
|---|---|---:|---:|---:|---:|---:|
| finance | Android hbc | 5,725,454 | 5,846,012 | 5,843,171 | −2,841 | +2.06% |
| finance | web JS | 2,411,856 | 2,469,317 | 2,466,990 | −2,327 | +2.29% |
| home | Android hbc | 3,984,747 | 3,966,882 | 3,966,882 | 0 | −0.45% |
| home | web JS | 1,298,334 | 1,351,385 | 1,351,385 | 0 | +4.09% |
| notes | Android hbc | 5,534,907 | 5,783,919 | 5,783,921 | +2 | +4.50% |
| notes | web JS | 2,213,834 | 2,246,524 | 2,246,524 | 0 | +1.48% |
| recipes | Android hbc | 5,474,421 | 5,521,483 | 5,480,544 | −40,939 | +0.11% |
| recipes | web JS | 2,224,722 | 2,279,218 | 2,252,955 | −26,263 | +1.27% |
| tasks | Android hbc | 5,445,154 | 5,555,526 | 5,514,456 | −41,070 | +1.27% |
| tasks | web JS | 2,175,687 | 2,263,081 | 2,236,818 | −26,263 | +2.81% |

All five apps pass. Home and notes import nothing that changed; the +2 bytes on notes Android is
export jitter, and one home run made while another Turborepo job ran in parallel came out 3,431 web
bytes larger, then matched "before" exactly on two quiet reruns. Notes Android (+4.50%) and home
web (+4.09%) are the closest to the limit and were not reduced by this unit.

## Cross-app bundling

Per-module bytes were attributed from `expo export --source-maps` output for every app and
platform.

The notes editor is bundled only by notes. `BlockEditor`, `RichBlockInput` and
`react-native-enriched-html` appear in no other app, and no `packages/ui/src/notes` module
appears outside notes. Home bundles no other domain block either. Finance, recipes and tasks
bundle only their own domain subpath. The date-time picker appears only in tasks, which uses it.

There was a leak through the root barrel. Metro does not tree-shake here. Every app that
imports from `"@fm/ui"` therefore bundled everything the root index re-exported. That included
the finance charts, the family management cards and `Image`, which recipes and tasks never use and
finance used only in part:

| group (web bytes before) | finance | recipes | tasks |
|---|---:|---:|---:|
| `charts/` | 17,659 used | 17,659 unused | 17,659 unused |
| `family/` | 3,883 used | 3,883 unused | 3,883 unused |
| `media/` | 1,791 unused | 1,791 unused | 1,791 unused |

The fix in 62bc1844 moves these three groups to the `@fm/ui/charts`, `@fm/ui/family` and
`@fm/ui/media` subpaths and drops them from the root index. Finance's two importers now use the
new subpaths. The groups contain no side-effect statements, so `sideEffects` metadata would
not help: Metro ignores it while tree shaking is off. After the fix, the source maps show no
`charts/`, `family/` or `media/` module in recipes or tasks, and no `media/` module in finance.

What remains shared through the root barrel is used by all three apps: shell, forms, overlays,
settings, account, preferences, surfaces and chrome.

## Cold start and long-list scrolling

| measurement | 0007 budget | result |
|---|---|---|
| Android cold start, p95 | `android_cold_start_p95_ms` max 3,500 ms, +10% | emulator, n=10: tasks 283, finance 320, notes 461, recipes 462, home 405 ms (medians 229, 231.5, 261, 226, 251); within the max |
| Long-list mounted rows, p95 | `list_mounted_rows` max 80, +10% | still missing: a release build exposes only on-screen rows to `uiautomator` (tasks 11, notes 8, recipes 7); needs a profiling build |
| Long-list frame rate, p05 | `list_fps` min 55, −5% | emulator, approximated as 1000 / p95 frame time over three runs: tasks 43-62, notes 62, finance 42-62, recipes 34 fps; janky frames 0.1-0.9% |

`perf-check app-<name>` printed `android_cold_start: skipped: no Android device or emulator` for
all five apps. No device numbers were assumed.

Emulator numbers were added afterwards by the Android regression lane
([2026-12-10-android.md](../regression/2026-12-10-android.md)), on release APKs of the local
variant built from `a875c0e6`, which contains 18f0e594. Device: AVD `rec35`, Android 15 x86_64,
software GPU (swiftshader), headless, host load about 1-2 during the measurements. Cold start is
`perf-check`'s own `cold_start` (ten `am start -W` launches after `force-stop`, `TotalTime`), run
with `ANDROID_ADB_SERVER_PORT=5038`; with ten samples the p95 is the slowest launch. Scrolling is
`dumpsys gfxinfo <package>` after a reset and 16 swipes (8 down, 8 up) over 150 seeded rows:
the tasks list ("Mine"), the notes list, the recipes list and finance transactions (year view).

| list | janky frames | frame time p50 / p95 / p99 | approx. fps at p05 |
|---|---|---|---|
| tasks | 0.24-0.25% | 8-16 / 16-23 / 16-25 ms | 43-62 |
| notes | 0.12% | 7 / 16 / 16 ms | 62 |
| finance transactions | 0.12-0.92% | 9-16 / 16-24 / 16-26 ms | 42-62 |
| recipes | 0.35-0.47% | 19-25 / 29 / 31 ms | 34 |

Recipes is the only list whose median frame time is above 16 ms in every run, and it would miss
`list_fps` if the emulator numbers held on a device. With a software GPU these numbers only rank
the lists against each other; the budget check itself still needs a physical device.
`list_mounted_rows` stays open.

### Recipes list scrolling (0011/d44)

A frame breakdown (`dumpsys gfxinfo framestats`) of the recipes list put the UI thread at about
3 ms per frame and the swap/GPU stage at 16-24 ms. With `debug.hwui.overdraw` on, every list row
drew an extra layer for its `shadow-card` box shadow. `RecipeRow` in `@fm/ui/recipes` now drops
that shadow on Android; iOS and web keep it. The row's background against the screen background
still marks the card, and the list looks the same otherwise.

Same method as above (release APK of the local variant, 150 seeded recipes, `gfxinfo` reset,
16 swipes, three runs per set). The two builds were measured alternately in one session, host
load 3-10:

| build | set | janky frames | frame time p50 / p95 / p99 |
|---|---|---|---|
| before | 1 | 0.35-0.71% | 24-25 / 29-32 / 30-36 ms |
| after | 1 | 0.12-0.24% | 9-20 / 16-25 / 23-26 ms |
| before | 2 | 0.00-0.36% | 20-25 / 29 / 31-32 ms |
| after | 2 | 0.12-0.24% | 9-19 / 16-24 / 16-27 ms |

The median frame drops below 16 ms in four of six runs, against none before. The p95 frame time
improves from 29-32 ms to 16-25 ms, or from about 31-34 to 40-62 fps at p05. Software rendering
still keeps that under `list_fps` min 55 in some runs, so the budget check still needs a device.
`perf-check app-recipes` against the parent commit: android hbc 5,481,194 -> 5,481,081 bytes
(-113), web js 2,253,554 -> 2,253,554 bytes (0). Only recipes imports `@fm/ui/recipes`.
