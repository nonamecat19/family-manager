---
name: new-expo-app
description: Scaffold a new Expo app under apps/ wired to the shared packages (ui, auth, api, theme, config) and the generated TypeScript SDK, registered with pnpm workspaces and Turborepo, then verified against the repo knowledge graph. Use when adding a mobile app or a shared TS package in this monorepo.
---

# new-expo-app

## Scaffold

```sh
pnpm create expo-app apps/<name> --template blank-typescript
cd apps/<name>
```

Then make it a workspace citizen:

- `package.json` name: `@fm/<name>`, `"private": true`
- add scripts Turborepo expects: `dev` (`expo start`), `build`, `lint`, `typecheck`
  (`tsc --noEmit`), `test`
- depend on shared packages with `workspace:*`:
  ```json
  {
    "dependencies": {
      "@fm/ui": "workspace:*",
      "@fm/auth": "workspace:*",
      "@fm/api": "workspace:*",
      "@fm/theme": "workspace:*"
    },
    "devDependencies": { "@fm/config": "workspace:*" }
  }
  ```
- extend presets from `@fm/config`: `tsconfig.json`, eslint, babel (`babel-preset-expo` only),
  `metro.config.js` calling `createMetroConfig` from `@fm/config/metro.config.cjs`,
  `postcss.config.mjs` re-exporting `@fm/config/postcss.config.mjs`, and a `global.css` copied
  from `apps/finance/global.css` (Tailwind layers, `nativewind/theme`, `@fm/config/theme.css`,
  `@source` for the app's own folders). There is no `tailwind.config.js`. `app.config.js` takes service URLs from
  `resolveEndpoints` in `@fm/config/endpoints.cjs`. Do not fork configs into the app —
  a diverging metro/babel config is the usual cause of "works in one app only".
- navigation is **expo-router** (file-based, `app/` directory); no react-navigation config by
  hand.
- the rest of the app plumbing (session bootstrap, `appExtra`, family gate, account flows, metro
  `{ slim: true }`) comes from packages, as listed under "App plumbing" in AGENTS.md.

`apps/*` is already covered by `pnpm-workspace.yaml` and `turbo.json` — no registration edit
needed. Run `pnpm install` from the repo root, never from inside the app.

## Boundaries

- Apps hold **routes, data and navigation only** (ADR 0021). Every visible component comes from
  `@fm/ui`; the design system guide is the "Guide" section of the `@fm/ui` Storybook
  (`packages/ui/docs`, `just storybook-build`).
- An app may contain `app/**` route files whose default export composes `@fm/ui` components,
  renderless providers in `providers/`, hooks, formatting, translations and configuration. Nothing
  else returns JSX.
- No `className`, no `style`, no colour literal, no visual React Native import (`View`, `Text`,
  `Pressable`, …), no `react-native-svg`, no date picker module. Non-visual APIs from the allowlist
  in `tools/ui-boundary/lib.mjs` (`Platform`, `Linking`, `AppState`, …) are fine. Lay screens out
  with `Screen`, `Stack`, `Inline`, `Grid` and their token props. A missing variant is added in
  `packages/ui` first, with a story.
- Wrap the root layout in `ThemeProvider theme={appTheme}` from `@fm/ui`; colour comes from the
  theme, never from the app. Leave `preference` at `"light"` until the app's migration unit is
  done; earlier needs the owner's written approval (E43).
- Words: `en.ts` and `uk.ts` catalogs, the provider from `createAppI18n` (or `createDeviceI18n`
  from `@fm/i18n/device` for an app without an account), given
  `labels: { Provider: UiLabelsProvider, fallback: defaultUiTranslate }`;
  add the app to `tools/i18n-check/targets.mjs`.
- No app imports another app.
- All service calls go through `packages/api`, which wraps generated `sdk/typescript` with
  `createClient` (ConnectRPC) + TanStack Query hooks. An app never imports `sdk/typescript`
  directly and never hand-writes a fetch to a service.
- Tokens/sessions live in expo-secure-store via `@fm/auth` — never AsyncStorage, never a store.

### Start at zero violations

Add the app name to `APPS` in `tools/ui-boundary/lib.mjs`. There is no baseline: any violation
fails. Run `just ui-boundary <name>` after every screen; it must print `0 violation(s)`. If it does
not, the fix is in `@fm/ui`, never an exemption.

## New shared package instead

Same rules, in `packages/<name>`: `@fm/<name>`, `"main": "src/index.ts"` (source-first, Metro
transpiles), a single public entry point, no deep imports from consumers.

## Verify

```sh
pnpm install
just graph          # app:<name> node + DEPENDS_ON edges to each @fm/* package must appear
just check-ts       # turbo lint + typecheck + test
just ui-boundary    # 0 violations, every app
just i18n-check     # catalogs in step, no literal text
just impact pkg:@fm/ui    # sanity: the new app shows up as a dependent
```

If the app node appears with no `DEPENDS_ON` edges, the shared deps are not `workspace:*` —
fix that before writing screens.

## Parallelism

Screens/navigation and API integration run in parallel **only if the contract is unchanged**.
If this app needs a new rpc, that is a contract change: sequential, one agent, see the
`contract-change` skill.
