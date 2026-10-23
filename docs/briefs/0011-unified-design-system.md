# 0011 — One design system and component library for every app

## Goal
All apps look and behave like one product. Every visible component comes from `@fm/ui`, works on mobile, web and desktop, and can be seen, documented and tested in Storybook. Apps contain routes, data and navigation only; they define no UI components of their own.

## Current state (2026-12-07)
| | finance | notes | recipes | tasks | home |
|---|---|---|---|---|---|
| `.tsx` files importing `react-native` (widgets excluded) | 48/53 | 17/19 | 14/20 | 13/18 | 3/4 |
| raw `View` / `Text` / `Pressable` | 298/178/30 | 145/123/35 | 115/89/28 | 125/74/34 | 26/1/1 |
| `className=` uses | 552 | 321 | 264 | 235 | 20 |

- Apps hold 53 `.tsx` files (about 6,500 lines) outside their routes, and many more components inside screens.
- The same thing exists several times: `Sheet`, `ScrollSheet`, `PickerSheet`, `ActionSheet` and `Modal`; finance redefines `Card`, `Row` and `Fab`.
- `@fm/theme` carries two unrelated palettes: the old green `tokens.ts` and `organicTheme`. The organic values are also copied by hand into `packages/config/organic.preset.cjs`.
- Dark colours are declared but no screen uses them.
- `@fm/ui` has no tests and no Storybook. Desktop layout exists only inside the notes app.

## Design (to be fixed in ADR 0021, d01)
- **One package, three layers.** `@fm/ui` holds primitives (layout, text), components (button, sheet, list) and domain blocks under subpaths such as `@fm/ui/finance`. `TransactionRow` and `BlockEditor` live there too.
- **Library code is presentational.** Props and strings in, callbacks out. No `@fm/api`, no SDK, no router.
- **No styling from apps.** Public components accept token props and variants, never `className` or `style`. Layout uses `Stack`, `Inline`, `Grid` and `Screen`.
- **One token source** in `@fm/theme`; the Tailwind preset and widget colours are generated from it.
- **Platforms.** One implementation by default, with `.web.tsx` / `.native.tsx` only where behaviour differs. Desktop means the web build in Tauri: wide layout, mouse, keyboard and focus.
- **Storybook.** Stories sit beside components. Web uses `@storybook/react-native-web-vite`; phones use `@storybook/react-native` in a separate `apps/storybook`, so its native dependencies never enter product APKs.
- **Enforced by a tool.** `just ui-boundary` fails on forbidden code and has a per-app baseline that can only shrink, down to zero.

## What an app may still contain
- `app/**` route files whose default export composes `@fm/ui` components.
- Renderless providers and gates in `providers/` (session, query, push, widget sync).
- Hooks, formatting, translations and configuration.
- Non-visual React Native APIs from an allowlist, such as `Linking`, `AppState` and `Platform`.

## Non-goals
- No change of product behaviour or navigation structure.
- No new desktop shells: notes stays the only Tauri app, while every component becomes desktop-ready.
- The terminal client and Telegram bots are not covered.
- Home-screen widgets cannot render React Native views. Their renderers move to `@fm/widgets` and share tokens, not components.
- No third-party component kit.

## Acceptance
- [ ] `just ui-boundary` reports zero violations in all five apps, with no baseline file left.
- [ ] Every public visual component has stories for its variants and states, in light and dark; CI fails when one is missing.
- [ ] The same stories run in web Storybook and in the Storybook app on Android.
- [ ] Interaction, accessibility and visual tests run in CI on Chromium and WebKit, at phone and desktop widths.
- [ ] Text contrast meets WCAG AA; every control works by keyboard and has an accessible name.
- [ ] Switching the theme changes every app without editing app code.
- [ ] Maestro flows pass, and app size and cold start stay within the 0007 budgets.

## Affected nodes
`pkg:@fm/theme` (6 dependents), `pkg:@fm/ui` (5), `pkg:@fm/config` (12), `pkg:@fm/widgets`, all five apps, new `app:storybook`. No services or contracts.

## Known gates
`packages/config`, the lockfile and CI workflows STOP. Deleting app components may STOP if a graph node still points at them. The owner approves the visual direction (d02).

## Dependencies on other briefs
- 0008/v13 (Expo 58) before d07, d08 and the app migrations, so nothing is checked twice.
- 0008/v19 (NativeWind 5, Tailwind 4) after this epic: styling will then live in one package instead of five apps.
- 0007/p09–p11 should run after the matching app migration.

## Open questions
- Is the organic look the final direction for all apps, and should each app keep its own accent colour (d02)? Default: organic everywhere, one shared accent.
