# npm advisories — December 2026

Scope: `pnpm audit --prod` on the Expo SDK 57 dependency tree (backlog 0008 v22).

Before: 1 critical, 16 high, 16 moderate, 7 low. Now: 0 critical, 2 high, 6 moderate, 0 low. The
eight left are listed under `audit.ignore` in `pnpm-workspace.yaml`.

Fixed within the existing ranges: cross-spawn 7.1.2, node-forge 1.4.4, ws 7.5.14 and 8.23.1,
glob 13.0.7, terser 5.51.4, postcss-selector-parser 6.1.6. The metro overrides moved from 0.84.3 to
0.84.5, which no longer depends on image-size and closes two high advisories.

Removed overrides: shell-quote, @xmldom/xmldom, js-yaml, brace-expansion, source-map-js and
compression. The `semver` override stays because it fixes hoisting.

## Ignored advisories

The decode-uri-component entries have no fix their parent accepts. The others have a partial or full
fix in later SDK 57 patches that were not taken: zod, glob and minimatch through `@expo/cli`; glob and
minimatch also through `@expo/config` and `@expo/config-plugins`; uuid through
`@expo/config-plugins` 57.0.11 and later, which moves to `xcode` 4 without uuid. They belong to one
SDK 57 patch update, described below.

| Advisory | Severity | Package and parent | Reachability |
| --- | --- | --- | --- |
| GHSA-qr28-fpjm-wq7f, GHSA-vcc3-ghjq-m6fr | high, moderate | decode-uri-component 0.2.2, via query-string in expo-router | The code is in the app bundles. It runs only in `query-string` `parse`. Expo Router parses incoming URLs with its own `getStateFromPath`, which uses `URLSearchParams`, and uses `query-string` there only to `stringify`. The copy of React Navigation's `getStateFromPath` that does call `parse` is a fallback for a container without that function, which the apps do not create. If it were reached, the effect is a frozen app or tab on the device that opened the link. Releases from 0.4.0 are ESM only and `query-string` 7 loads it with `require`. |
| GHSA-mrhx-c7xc-m3w5 | high | zod 3.25.76, via @expo/cli | Command line code on the build machine. It validates development tool plugin declarations and their output from installed packages, and the arguments of MCP client calls when the experimental MCP development server is on. It is not part of an app or a service. |
| GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 | moderate | minimatch 10.2.6, via glob and @expo/fingerprint | Build tooling that matches patterns written in the project and its installed packages. |
| GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g | moderate | glob 13.0.7, via Expo configuration packages | Build tooling with patterns and paths from the project and its installed packages. |
| GHSA-w5hq-g745-h8pq | moderate | uuid 7.0.3, via xcode | `xcode` calls only `uuid.v4()` with no buffer. The advisory covers v3, v5 and v6 with a caller buffer. |

## The zod fix that was not taken

`@expo/cli` 57.0.33 and later has no zod dependency and uses glob 14. Refreshing only `@expo/cli`
within its range was tried: it installs a second `@expo/log-box` native module, which expo-doctor
rejects, and leaves an unmet `expo-font` peer. Taking it needs an SDK 57 patch update of the Expo
packages across all apps, with native builds, which changes `package.json` files outside this unit.

## Review again

The Expo SDK 58 upgrade (0008 v13) replaces the parents of several of these. Its tree reported no
decode-uri-component, image-size or zod advisory when audited in this session. Remove each ignore
entry that no longer matches when it lands.
