# 0014 — Tasks on every client, with difficulty and detailed widgets

## Goal
A family member can manage the same tasks on the phone, in a browser and in a desktop app. Every task can have a deadline, a criticality and a difficulty. On Android, a detailed, resizable home-screen widget shows the open tasks with all of this and lets the member mark one done.

## What exists
Built by 0003 and 0004: the tasks service, the Expo app, deadlines (date and optional time), priority (low, medium, high, urgent), assignees, a "Today and overdue" Android widget with a done button, and a birthdays widget. `expo export --platform web` succeeds for `apps/tasks`.

## What is missing
- Tasks have no difficulty.
- The widget shows only the title, "overdue" and the time, for tasks due today or overdue. A task without a deadline never appears. Every size has the same layout.
- The date and time picker has no web version, so a deadline cannot be set in a browser.
- Google sign-in in settings uses a native module.
- There is no wide layout, no desktop shell for tasks, and no host that serves a web client.

## Decisions
Answered by the owner, 2026-12-08:
1. Difficulty is optional, with three levels: easy, medium, hard.
2. Desktop is a separate Tauri app for tasks, built like the notes one (ADR 0009).
3. The widget to build is the detailed list. Calendar, progress and focus widgets were not chosen.
4. Widgets are Android first. iOS widgets stay in 0004 (t08, t09) until macOS is available.

Chosen while planning, the owner may reverse:
5. Criticality is the existing priority field. No second field is added.
6. The detailed list is a new widget, `TasksList`. Widgets already placed on home screens keep working.
7. It lists open family tasks: overdue, today, upcoming, then without a deadline. Equal deadlines sort by priority.
8. Difficulty does not change the sort order or reminders.

## Widget shapes
| size | content |
|---|---|
| 2x1 | open and overdue counts |
| 2x2 | counts and the next tasks: title and deadline |
| 4x1 | the next task with priority, deadline and a done button |
| 4x2 | rows with priority, deadline, difficulty and a done button |
| 4x3, 4x4 | the same rows plus assignees, grouped by overdue, today, later and no deadline |

## Non-goals
- No iOS widgets, and no calendar, progress, focus or quick-add widget.
- No difficulty in Telegram, Google Calendar or the `fm` terminal client.
- No recurring tasks, subtasks, points or time estimates.
- No offline editing.

## Acceptance
- [ ] Difficulty can be set, changed and cleared. Existing tasks have none and still work.
- [ ] A task with a deadline, priority, difficulty and assignees can be created and edited on Android, in a browser and in the desktop app.
- [ ] `TasksList` can be resized through every shape above, in light and dark, in both languages. Marking a task done removes it from the widget.
- [ ] Priority and difficulty are never shown by colour alone.
- [ ] At 1024 px and wider, the task list and the open task are side by side.
- [ ] The desktop app opens a new task from a global shortcut that does not clash with the notes one.
- [ ] New components live in `@fm/ui` or `@fm/widgets`, and `just ui-boundary` does not grow.
- [ ] `just verify` and `just check-desktop` pass.

## Affected nodes
From `just impact`: `tasks.proto` and `service:tasks` (275 each, because every service and app shares the SDK; the change is additive), `pkg:@fm/api` (6), `pkg:@fm/ui` (5), `pkg:@fm/widgets` (4), `app:tasks` (0).

## Known gates
`pnpm-lock.yaml` (k11), `.github/**` (k19), `infra/**`, DNS and CORS origins (k20), session storage (k16), an Android device or emulator (k10). The migration is additive and runs on the local database only.

## Dependencies on other briefs
- 0011/d16, d19, d32 and d33 cover the same UI. Components here go into the folders those units name, so they extend this work instead of repeating it. This brief does not wait for them.
- 0013/n27 also adds fields to `tasks.proto`. Whichever lands second takes the next free numbers.
- E39 must be reviewed by the owner before any push. Browser and desktop sign-in depend on it.

## Open questions
- ADR 0005 keeps web and desktop sessions in memory only, so closing the desktop app or reloading the page signs the member out. Should the desktop app keep its session in the system keyring? Default: no change (k16).
- Which address serves the web client? Nothing is hosted until the owner chooses (k20).
- Should the widget show the whole family's tasks or only mine? Default: the whole family's.
