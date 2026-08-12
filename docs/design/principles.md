# Visual direction

The approved direction for every app, for brief [0011](../briefs/0011-unified-design-system.md).
The structure of the library is [ADR 0021](../adr/0021-design-system.md); the list of components is
[inventory.md](inventory.md).

## Decisions

Taken on 2026-12-07 (ESCALATIONS.md, E31).

1. **One look.** The organic look is used by every app: finance, home, notes, recipes and tasks.
2. **One accent.** All apps share one accent colour. An app is told apart by its name, icon and
   content, not by its colour. There is no per-app accent.
3. **Dark mode follows the system.** Light and dark are both first class.
4. **The preference belongs to the device.** A choice of light, dark or follow-system is stored on
   the device and is not synced to the account. No contract change is needed for it.

## The organic look

Values live in `@fm/theme` and nowhere else. This section names roles, not numbers.

- **Ground and surfaces.** A warm cream page with lighter surfaces on it. Never pure white or pure
  black as a ground.
- **Ink.** Warm near-black for text, a warm grey for secondary text.
- **Accent.** Terracotta. It marks the primary action, the selected item and links. One primary
  action per view.
- **Second accent.** Olive, for supporting highlights and tags. It never competes with the primary
  action.
- **Neutrals.** A warm grey ramp for borders, dividers, fills and disabled states.
- **Danger.** Brick red, for destructive actions, errors and spending over a limit.
- **Money.** Income, expense and transfer each have a semantic role. Meaning is also carried by a
  sign, a label or an icon, never by colour alone.
- **Shape.** Large soft corners on surfaces; fully round buttons and chips.
- **Depth.** Mostly flat. A faint shadow on cards and a stronger one on floating actions and
  overlays.
- **Type.** Alegreya ExtraBold for headings and large figures, Nunito Sans for everything else.
  Both must show Ukrainian text in every weight used (unit d06).
- **Space.** The shared spacing scale. A missing step is added to the scale, not typed into a
  screen.

## Rules

- **Tokens, then roles.** Components use semantic roles (`bg`, `surface`, `fg`, `muted`, `primary`,
  `danger`, `income`), not ramp steps, wherever a role exists. Dark mode changes what a role points
  at, not the component.
- **One component per job.** One sheet, one list row, one card, one button with tones and variants.
- **One field style.** Filled fields are the shared style. finance and tasks override it with
  underlined fields today; the override is removed when each app moves to the new controls (d26,
  d33), and that difference is listed in the migration commit.
- **Accessibility.** Text contrast meets WCAG AA in light and dark. Touch targets are at least 44.
  Every control has an accessible name and works by keyboard on web and desktop, with a visible
  focus ring.
- **Both languages.** Layouts hold long Ukrainian strings and 200 percent text size.
  [../i18n/glossary.md](../i18n/glossary.md) is binding for built-in labels.
- **Motion.** Short and functional. Reduced motion is respected.
- **Desktop.** The wide layout starts at 1024 ([ADR 0009](../adr/0009-tauri-desktop.md)).

## Where the apps differ today

| difference | where | resolved by |
|---|---|---|
| underlined instead of filled fields | finance, tasks | d26, d33 |
| `userInterfaceStyle` is `light` | finance, home, notes, tasks | d05 and the app migrations |
| `userInterfaceStyle` is `automatic` with no dark screens | recipes | d05 and d31 |
| dark colours declared and unused | all apps | d05 |
| muted text on the page background fails AA (3.61) | all apps | d42, waiting for the owner ([E33](../../ESCALATIONS.md)) |
| fallback screen of `ErrorBoundary` is dark and outside the look | all apps | d21 |

A change of look is made in the library and the tokens, so that it reaches every app at once. A
screen that needs something these rules do not cover changes the library first.
