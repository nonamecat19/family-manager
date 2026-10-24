# npm advisories — December 2026

Scope: `pnpm audit --prod` on the Expo SDK 57 dependency tree (backlog 0008 v22).

Before: 1 critical, 16 high, 16 moderate, 7 low. After the lockfile refresh: 0 critical, 4 high,
6 moderate, 0 low. The ten left are listed under `audit.ignore` in `pnpm-workspace.yaml`.

Fixed within the existing ranges: cross-spawn 7.1.2, node-forge 1.4.4, ws 7.5.14 and 8.23.1,
glob 13.0.7, terser 5.51.4, postcss-selector-parser 6.1.6.

Removed overrides: shell-quote, @xmldom/xmldom, js-yaml, brace-expansion, source-map-js and
compression. The `semver` override stays because it fixes hoisting.

## Ignored advisories

None of these has a fix inside the range its parent accepts.

| Advisory | Severity | Package and parent | Reachability |
| --- | --- | --- | --- |
| GHSA-qr28-fpjm-wq7f, GHSA-vcc3-ghjq-m6fr | high, moderate | decode-uri-component 0.2.2, via query-string in expo-router | The code is in the app bundles. It runs only in `query-string` `parse`. Expo Router parses incoming URLs with its own `getStateFromPath`, which uses `URLSearchParams`, and uses `query-string` there only to `stringify`. The copy of React Navigation's `getStateFromPath` that does call `parse` is a fallback for a container without that function, which the apps do not create. If it were reached, the effect is a frozen app or tab on the device that opened the link. Releases from 0.4.0 are ESM only and `query-string` 7 loads it with `require`. |
| GHSA-5p2g-fcmc-qvqq, GHSA-w3rx-r6r6-pgpr | high | image-size 1.2.1, via metro | Bundler code on the build machine and the development server. It reads the dimensions of image assets that belong to the project and its installed packages. It is not part of an app or a service. The fix is a new major. |
| GHSA-mrhx-c7xc-m3w5 | high | zod 3.25.76, via @expo/cli | Command line code on the build machine. It validates development tool plugin declarations and their output from installed packages. It is not part of an app or a service. The fix is a new major. |
| GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 | moderate | minimatch 10.2.6, via glob and @expo/fingerprint | Build tooling that matches patterns written in the project and its installed packages. |
| GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g | moderate | glob 13.0.7, via Expo configuration packages | Build tooling with patterns and paths from the project and its installed packages. |
| GHSA-w5hq-g745-h8pq | moderate | uuid 7.0.3, via xcode | `xcode` calls only `uuid.v4()` with no buffer. The advisory covers v3, v5 and v6 with a caller buffer. |

## Review again

The Expo SDK 58 upgrade (0008 v13) replaces the parents of several of these. Its tree reported no
decode-uri-component, image-size or zod advisory when audited in this session. Remove each ignore
entry that no longer matches when it lands.
