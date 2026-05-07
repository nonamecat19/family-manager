# ADR 0019 — Home-screen widgets share snapshots and the app session

- Status: proposed
- Date: 2026-10-10
- Builds on: [0005](0005-auth.md) (auth), [0017](0017-terminal-client.md) (existing app boundaries)

## Context

Brief 0004 adds Android App Widgets and iOS WidgetKit extensions to the finance, notes, recipes,
and tasks apps. Widgets need a bounded snapshot to render without launching JavaScript, and actions
must use the member's existing authenticated service calls. They must not create a second backend
or an independent token lifecycle.

## Decision

- A shared `@fm/widgets` package owns declarations, platform size mapping, snapshot publication,
  refresh scheduling, and action dispatch. Apps provide domain-specific snapshot builders and
  actions; reusable widget behavior does not live in an app screen.
- Android uses App Widgets through `react-native-android-widget`. iOS uses WidgetKit. Platform
  renderers read the same versioned, minimized snapshot format from native shared storage.
- The iOS extension reads the existing session through an App Group keychain access group. It does
  not refresh tokens. If the session is absent or expired, the widget asks the user to open the app
  and sign in. Android actions use the app's existing secure session path.
- Background refresh runs no more frequently than every 15 minutes. App writes and successful
  widget actions may request an immediate snapshot refresh.
- Widgets call only existing RPCs through the generated SDK and `@fm/api`. A failed action shows
  an error state and does not enter an offline retry queue.
- Snapshots contain only the fields rendered by a widget. They contain no notification text,
  credentials, or unrelated family data.

## Consequences

- Each app owns its snapshot builder, translations, deep links, and action behavior; the shared
  package owns platform scheduling and rendering integration.
- iOS interactive actions use App Intents on iOS 17 and newer. Older versions open the app.
- An Apple Developer team and App Group identifier are signing inputs supplied during setup.
- Moving token access into a shared App Group is security-sensitive and remains behind the separate
  human review in backlog unit u08. This proposal does not authorize changing `@fm/auth` storage.

## Alternatives considered

- A new widget backend model was rejected because the existing domain RPCs already provide the
  data and actions.
- Independent widget authentication and token refresh were rejected because they would create a
  second credential lifecycle.
- Offline action queues were rejected because stale writes could apply after the user's data or
  permissions changed.

## Amendment, 2026-12-11: adaptive tiles and the tasks list widget

Brief 0014 adds a resizable widget, so a tile can now choose its layout from its real size
(0014/k07). A renderer opts in with the tile option `adaptive`; `layoutFor` in `@fm/widgets`
maps the width and height in cells to one of five layouts: count (narrow and one row), compact (narrow and taller),
a single row (wide and one row), a list (wide and two rows) and a grouped list (wide and three or
more rows), up to 4x4. Rows may carry text badges, assignee initials and a group label, and tall
sizes fit as many rows as the height allows. Widgets that do not opt in keep the old list and its
five-row cap at every size they declare.

The first user is `TasksList` in the tasks app (0014/k09). Its snapshot,
`tasksListWidgetSnapshot` in `@fm/api` (0014/k08), keeps this ADR's rule: the open counts and at
most twelve rows of what the widget draws, with no notes text. Its done button reuses
`TasksToday`'s action. Android only; iOS widgets stay with brief 0004. The device check is an owner
follow-up (0014/k10, E62).
