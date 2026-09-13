# npm advisories — December 2026

Scope: `pnpm audit --prod` on the Expo SDK 58 dependency tree (backlog 0008 v22).

Before the audit work: 1 critical, 16 high, 16 moderate, 7 low. On SDK 57 after it: 2 high and 6
moderate ignored. On SDK 58: 0 critical, 0 high, 2 moderate, 0 low. The two left are listed under
`audit.ignore` in `pnpm-workspace.yaml`.

Fixed within the existing ranges on SDK 57: cross-spawn 7.1.2, node-forge 1.4.4, ws 7.5.14 and
8.23.1, glob 13.0.7, terser 5.51.4, postcss-selector-parser 6.1.6. Removed overrides then:
shell-quote, @xmldom/xmldom, js-yaml, brace-expansion, source-map-js and compression. The `semver`
override stays because it fixes hoisting.

The Expo SDK 58 upgrade (0008 v13) removed the metro overrides and closed six of the eight ignored
advisories: both decode-uri-component entries (GHSA-qr28-fpjm-wq7f, GHSA-vcc3-ghjq-m6fr), zod
(GHSA-mrhx-c7xc-m3w5), both glob entries (GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g) and uuid
(GHSA-w5hq-g745-h8pq). Their ignore entries are gone. This holds for the production tree only: the
development dependency `@bacons/apple-targets` still brings glob 13.0.7. Reverting v13 also needs the
entries back.

## Ignored advisories

| Advisory | Severity | Package and parent | Reachability |
| --- | --- | --- | --- |
| GHSA-c859-jr93-m5j4, GHSA-g3hv-75wg-m249 | moderate | minimatch 10.2.6, via @expo/fingerprint | Build tooling that matches patterns written in the project and its installed packages. |

## Review again

The fix is minimatch 11. `@expo/fingerprint` 0.22.0, the latest release on 2026-12-08, still requires
`^10.2.6`, so no patch update closes these. Remove the entries when it moves.
