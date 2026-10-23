# ADR 0021 — One component library, no app-local UI

- Status: accepted
- Date: 2026-12-07
- Amends: [0002](0002-nativewind.md) (`packages/ui` components no longer accept `className` from
  apps; NativeWind stays)

## Context

[0002](0002-nativewind.md) gave the apps one token preset and a `packages/ui` whose components
accept `className`. That left every app free to build its own UI, and they did. Brief 0011 measured
it: finance, notes, recipes, tasks and home use raw React Native views and `className` in most of
their `.tsx` files, the same sheet, card and row exist several times, `@fm/theme` carries two
unrelated palettes, `packages/config/organic.preset.cjs` copies the organic values by hand, and
`@fm/ui` has no tests and no catalogue. A visual change means editing five apps, and nothing says
which of two similar components is the right one.

## Decision

### One package, three layers
`@fm/ui` is the only source of visible components.

| layer | holds | imported as | may import |
|---|---|---|---|
| primitives | layout (`Stack`, `Inline`, `Grid`, `Screen`) and text | `@fm/ui` | tokens, React Native |
| components | buttons, inputs, sheets, lists, cards, states | `@fm/ui` | primitives |
| domain blocks | pieces that know a domain's shape, such as `TransactionRow` or `BlockEditor` | `@fm/ui/finance`, `@fm/ui/notes`, … | components and primitives |

A lower layer never imports a higher one, and one domain subpath never imports another.

### Library code is presentational
Data and strings come in as props, user intent goes out as callbacks. `packages/ui` imports no
`@fm/api`, no generated SDK and no router. A block that needs data declares the shape it renders;
the app maps its query result to it. Built-in labels come from props or the labels provider, never
from literals ([0022](0022-localization.md)).

### Props style
Public components take token props and variants (`tone`, `size`, `gap`, `align`), and expose
neither `className` nor `style`. Layout is done with the layout primitives. A value a caller needs
and no variant expresses is a missing variant, added in the library. NativeWind classes, arbitrary
values included, are written only inside `packages/ui`.

### What an app may still contain
- `app/**` route files whose default export composes `@fm/ui` components.
- Renderless providers and gates in `providers/` (session, query, push, widget sync). They return
  their children, a redirect, a context or `@fm/ui` elements, and draw nothing of their own.
- Hooks, formatting, translations and configuration.
- Non-visual React Native APIs from an allowlist, such as `Linking`, `AppState` and `Platform`. The
  list lives in `tools/ui-boundary`.

An app contains no other component that returns JSX, no `className`, no `style`, no colour literal,
and imports no visual React Native, `react-native-svg` or date picker module.

### Platform files
One implementation per component by default, in `Name.tsx`. Where behaviour differs, add
`Name.web.tsx` or `Name.native.tsx` beside it; Metro picks it, and every variant exports the same
props type. Desktop is the web build inside Tauri ([0009](0009-tauri-desktop.md)): wide layout,
mouse, keyboard and focus are requirements of the web implementation, not a fourth platform.

### One token source
Tokens live in `@fm/theme`. The Tailwind preset and the widget colours are generated from them, not
copied. Home-screen widgets cannot render React Native views, so their renderers live in
`@fm/widgets` and share tokens, not components.

### Stories
Every public visual component has stories beside it for its variants and states, in light and dark.
Web Storybook uses `@storybook/react-native-web-vite`. Phones use `@storybook/react-native` in a
separate `apps/storybook`, so its native dependencies never enter a product APK.

### How a new component is proposed
1. Look in `@fm/ui` and its stories for a component or variant that already does it.
2. If a variant is enough, add the variant and its story.
3. Otherwise name the layer, write the props type, and add the component with stories and tests in
   `packages/ui`, in its own commit ahead of the app that uses it.
4. A domain block enters when a screen needs it. A component becomes shared by moving down a layer
   when a second domain needs it, never by copying.

A third-party component kit is not an option here; that would be a new ADR.

### Enforced by a tool
`just ui-boundary` reads the source and fails on the forbidden code above. Existing violations are
recorded in a per-app baseline that can only go down, to zero, after which the baseline is deleted.

## Alternatives

- **Keep `className` on public components.** Flexible, and the reason five apps look different.
- **One UI package per app domain.** Smaller packages, but the shared look has no owner and sheets
  get duplicated again.
- **A third-party kit (Tamagui, gluestack, React Native Paper).** Replaces the look and the styling
  layer to get components the repo already mostly has.
- **A lint rule per app.** `no-restricted-imports` cannot express "no component that returns JSX" or
  a baseline that shrinks.

## Consequences

- A screen that needs something new needs a library change first. That is slower for one screen and
  is the point.
- `@fm/ui` becomes a larger package with five dependents; its blast radius is every app.
- Apps keep violating the rule until their migration units land. The baseline makes that visible
  and stops it growing.
- The desktop breakpoint recorded in [0009](0009-tauri-desktop.md) is defined in the notes app today.
  When the shared shell takes it over, the Tauri window minimum has to follow the new constant.
- NativeWind remains, confined to one package, which makes a later NativeWind or Tailwind upgrade a
  change in one place.
