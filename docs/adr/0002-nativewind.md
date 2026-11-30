# ADR 0002 — NativeWind for packages/ui

- Status: accepted
- Date: 2026-08-06

## Context

Three Expo apps share one design system. The styling layer decides how `packages/ui`,
`packages/theme` and per-app build config look, and it is expensive to change later.

## Decision

NativeWind (Tailwind class names compiled to React Native styles). Tokens — colors, spacing,
radii, typography — live in a Tailwind preset exported by `packages/theme`; each app's
`tailwind.config.js` extends that preset through `packages/config`. `packages/ui` exports
components that accept `className`.

## Alternatives

- **Tamagui** — better list performance and a real theming runtime, but requires a babel plugin
  and metro config in every app, and its compiler is another moving part in the Turborepo cache.
  Revisit if profiling shows style cost in long lists.
- **Plain StyleSheet + token objects** — zero dependencies, but every component re-implements
  variants by hand.

## Consequences

- One token source; a hard-coded color in an app is a review reject.
- Metro/babel config for NativeWind lives in `packages/config` only. Forking it per app is the
  usual cause of "styles work in one app".
- Web support (if an app ever ships to web) comes free from Tailwind semantics.

## Amendment 2026-12-11 — NativeWind 5 and Tailwind 4

Owner decision E66 moves every app and `packages/ui` to the NativeWind 5 release candidate now
rather than waiting for a stable release. Versions are pinned exactly: `nativewind` 5.0.0-rc.2,
`react-native-css` 4.0.0-rc.1, `tailwindcss` and `@tailwindcss/postcss` 4.3.5, `postcss` 8.5.34.

- Configuration is CSS-first. `packages/theme` still owns the tokens; `just theme-presets` now
  renders them as Tailwind 4 `@theme` blocks, `@fm/config/tailwind.theme.css` and
  `@fm/config/organic.theme.css`, instead of the old `*.preset.cjs` files. `@fm/config/theme.css`
  imports both and adds `@source` for `packages/ui/src`, so every app scans the shared components.
  Each app's `global.css` imports the Tailwind layers, `nativewind/theme` and
  `@fm/config/theme.css`, then adds `@source` for its own folders. `tailwind.config.js` is gone.
  Theme keys that held a dot use an underscore (`--spacing-0_25`), as Tailwind 4 requires; the
  class names (`mt-0.25`) are unchanged and the token values were proven identical by a dump.
- `app.config.js` reads splash and launcher colours from `@fm/config/theme-colors.cjs`, which
  parses the generated organic theme.
- Babel is `babel-preset-expo` alone. `createMetroConfig` wraps `withNativewind`, which rewrites
  React Native imports to `react-native-css/components`. It also forces every
  `react-native-css` file to its ES module build, so the CommonJS and ES copies are not both
  bundled, and narrows `colorjs.io/fn` to the colour spaces `color-mix()` uses
  (`packages/config/metro/css-runtime.js`, tested against the installed runtime).
- `react-native-css` compiles with the `lightningcss` that `@expo/metro-config` loads; releases
  after 1.30.1 fail to deserialise its selectors, so `pnpm-workspace.yaml` pins
  `@expo/metro-config>lightningcss` to 1.30.1. Drop the override when a release fixes it.
- Storybook for web runs `nativewind/babel` through Vite and also passes
  `react-native-safe-area-context` through it, so `SafeAreaView` accepts `className` on web.
- Renamed utilities: `shadow-sm` → `shadow-xs`, `outline-none` → `outline-hidden`,
  `flex-shrink` → `shrink`. `styled()` from `nativewind` replaces `cssInterop` for third-party
  components.
- On native, `shadow-*` now resolves to React Native `boxShadow` instead of NativeWind 4's
  `elevation`/`shadow*` emulation. Web is pixel-identical; Android cards and the FAB need a
  look on a device.
- Bundles grow by the `react-native-css` runtime and the `colorjs.io` subset in place of
  `react-native-css-interop`: about +150 KB of Hermes bytecode per Android app. That keeps
  finance, home, recipes and tasks inside the +5% budget but takes notes to +7.2%, which is
  open with the owner.
