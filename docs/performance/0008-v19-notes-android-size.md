# 0008/v19 prerequisite — notes Android bundle size (E67)

NativeWind 5 (0008/v19) adds about 150 KB of Hermes bytecode to every Android app and took notes
to +7.23% over the recorded baseline (limit +5%). The owner chose to shrink notes first (E67).
The baseline in [app-baseline-v1.json](app-baseline-v1.json) and the budgets in
[budgets-v1.json](budgets-v1.json) were not changed and `perf.py record` was not run.

Measured 2026-12-11 with `just perf-check app-<name>` (single production export, n=1,
`EXPO_PUBLIC_*` stripped) and a stub `adb` that reports no device.

## Where the bytes were

A non-bytecode Android export of notes (`expo export --platform android --no-bytecode
--source-maps`) was attributed per source file from the source map. Minified JavaScript, before:

| group | bytes |
|---|---:|
| `react-native-reanimated` | 628,739 |
| `react-native` | 612,232 |
| `expo-router` | 481,311 |
| `packages/ui` | 170,068 |
| `@bufbuild/protobuf` | 153,016 |
| `apps/notes/components` | 147,292 |
| `react-native-svg` | 110,247 |
| `react-native-worklets` | 97,401 |
| whole bundle | 3,680,013 |

No package was bundled twice. Notes imports neither Reanimated nor Worklets. Both arrive through
NativeWind: `react-native-css-interop` (NativeWind 4) and `react-native-css` (NativeWind 5)
`require` Reanimated inside the functions that run animation and transition styles, and for the
`cubic-bezier()` and `steps()` timing functions. Metro bundles a `require` wherever it appears,
so all of Reanimated and its Worklets runtime shipped, but none of it ran. The compiled
stylesheet in the notes bundle holds no animation, transition or keyframes rule on either
NativeWind version. No notes or `@fm/ui` source uses an `animate-`, `transition`, `duration-`,
`ease-`, `delay-` or `will-change-animation` utility.

## Change

`apps/notes/metro.config.js` resolves `react-native-reanimated` on Android and iOS to
`apps/notes/metro/reanimated.js`. That module throws a named error on first `require`, so a
future animation or transition style fails loudly instead of silently doing nothing.
`apps/notes/metro/reanimated.test.mjs` fails when one of those utilities appears in the notes
sources or in `@fm/ui`. The web bundle resolves Reanimated as before. The
native Reanimated module is still autolinked and is left as it was.

## Result

| tree | notes Android hbc | vs baseline 5,534,907 | notes web JS | vs baseline 2,213,834 |
|---|---:|---:|---:|---:|
| before (3e6ac15f) | 5,782,641 | +4.48% | 2,245,812 | +1.44% |
| after (this change) | 4,781,507 | −13.61% | 2,244,948 | +1.41% |
| v19 branch (1fd7b27f) | 5,935,249 | +7.23% | 2,239,661 | +1.17% |
| v19 branch + this change | 4,934,548 | −10.85% | 2,238,754 | +1.13% |

The cut is 1,001,134 bytes of Hermes bytecode. Notes JavaScript fell from 3,680,013 to 2,937,788
bytes. Reanimated and Worklets no longer appear in the source map. The v19 rows were measured on
a copy of the v19 branch with this change applied, where the notes tests also pass. The web
difference of −864 bytes comes from the shared module ids of a two-platform export: fewer
Android modules give the web modules shorter ids. Two exports of the change gave identical web
sizes and Android sizes 3 bytes apart.

Other apps are unaffected, as no shared file changed:

| app | Android hbc | vs baseline | web JS | vs baseline |
|---|---:|---:|---:|---:|
| finance | 5,841,810 | +2.03% | 2,466,656 | +2.27% |
| home | 3,964,725 | −0.50% | 1,354,206 | +4.30% |
| recipes | 5,479,905 | +0.10% | 2,253,834 | +1.31% |
| tasks | 5,514,515 | +1.27% | 2,236,919 | +2.81% |

## Finance

Finance reaches +4.82% on the v19 branch. The same stand-in in a scratch copy of the v19 branch
brought finance Android to 4,952,979 bytes (−13.49%), web 2,459,956 (+1.99%). This lane did
not commit it. Finance would need the same stylesheet check. If more apps take it, the stand-in
and the test belong in `@fm/config` as an opt-in `createMetroConfig` option, added after v19,
which rewrites `packages/config/metro.config.cjs`.

## Not pursued

These are smaller and each would change shared code: `descriptor_pb` from
`@bufbuild/protobuf` (33,874 bytes), the expo winter stream and URL polyfills (62,513 and
30,150), and `expo-router`'s navigation layouts (481,311 in all, notes uses tabs and stacks).
