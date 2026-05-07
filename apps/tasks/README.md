# Family Tasks

The family's shared tasks and birthdays: an Expo app for Android, the same app in a browser
(`expo export --platform web`), and a Tauri window around that web build on the desktop
([desktop/README.md](desktop/README.md)). All three talk to `services/tasks` over `tasks.v1`
through `@fm/api`; screens are built from `@fm/ui/tasks` and the app defines no UI of its own
([ADR 0021](../../docs/adr/0021-design-system.md)). Brief
[0014](../../docs/briefs/0014-tasks-everywhere.md) brought it to every client.

## A task

A task has a title, optional notes, assignees, an optional deadline (a date and an optional
time), a priority and, since 0014, an optional difficulty.

- **Priority** is low, medium, high or urgent. It is the brief's "criticality"; there is no second
  field.
- **Difficulty** is easy, moderate or hard, or not set. Existing tasks have none. The form offers
  "Not set" beside the three levels, so a difficulty can be cleared. An edit sends difficulty only
  when the member changed it, so saving an untouched form never clears it. In the app and the
  widget "medium" difficulty reads *Moderate* (*Помірно*) so it is not confused with the medium
  priority.
- Difficulty changes neither the sort order nor reminders, and it is not shown in Telegram,
  Google Calendar or the `fm` terminal client.
- Neither priority nor difficulty is told by colour alone. `DifficultyBadge` shows a three-step
  bar beside the level's name and `PriorityBadge` the priority's name. In the app medium
  priority, the default, shows no badge; the widget names every priority.

## Deadlines in a browser

The date and time fields come from `@fm/ui/pickers`. On Android they open the platform picker;
on the web and in the desktop window they are our own keyboard components:

- **Date**: the field opens a month calendar in a dialog. Arrow keys move a day or a week, Home
  and End go to the start and end of the week, Page Up and Page Down change the month, and with
  Shift the year. Enter or Space picks the day; Cancel or Escape closes without a change. The
  week starts on Monday in both languages, since the app's English is British English. An
  optional date has a clear button.
- **Time**: hours and minutes are two spin fields. Type the digits, or use Up and Down (Page Up and
  Page Down step 6 hours or 10 minutes); Left and Right move between hours and minutes.

Values are `YYYY-MM-DD` and `HH:mm`, as in `tasks.v1`.

Google Calendar can be connected only from the phone app, because Google sign-in is a native
module. On the web and in the desktop window settings show the connection, the calendar choice
and disconnect, and say to connect from the phone.

## Wide screens and shortcuts

Once the list and the open task fit next to each other (`tasksSideBySide` in `@fm/ui/tasks`:
from 866 px with the navigation rail, and at 1024 px and wider with the full sidebar), the app
swaps the phone tabs for `TasksWorkspace`: navigation on the left, the task list in the middle
and the open task or the new-task form beside it, with an empty state when nothing is open.
Birthdays and settings use the same shell without the list. Narrower windows keep the phone
layout. The desktop window cannot be made narrower than 1024 × 600, so it is always side by
side.

On the web and on the desktop:

| key | does |
|---|---|
| N | open a new task |
| D | mark the open task done, or open again |
| Ctrl+Enter / Cmd+Enter | save the task form, the one in an open dialog first |
| Escape | close the open task or the new-task form |

N and D do nothing while typing in a field or while a dialog is open. Ctrl/Cmd+Enter and Escape
work while typing. Shortcuts listen only on the screen in view.

The desktop window also has **Ctrl+Alt+Space**, registered with the system, which brings the
window forward and opens a new task. It does not clash with the notes window's
Ctrl+Shift+Space. See [desktop/README.md](desktop/README.md) and
[ADR 0009](../../docs/adr/0009-tauri-desktop.md).

## Widgets (Android)

| widget | sizes | shows |
|---|---|---|
| `TasksToday` — Today and overdue | 4x2, 4x3, 2x2 | tasks due today and overdue, with a done button |
| `TasksBirthdays` — Upcoming birthdays | 4x2, 2x2 | the next birthdays |
| `TasksList` — Open tasks | 2x1 to 4x4, resizable | open family tasks, described below |

`TasksList` lists the open tasks of the whole family: overdue, today, upcoming, then without a
deadline; equal deadlines sort by priority. Its layout follows its real size:

| size | content |
|---|---|
| 2x1 | open and overdue counts |
| 2x2 | counts and the next tasks: title and deadline |
| 4x1 | the next task with priority, difficulty, deadline and a done button |
| 4x2 | rows with priority, deadline, difficulty and a done button |
| 4x3, 4x4 | the same rows plus assignee initials, grouped by overdue, today, later and no deadline |

Tapping a row opens the task; the done button completes it through the same action as
`TasksToday` and the task leaves the widget. The snapshot (`tasksListWidgetSnapshot` in
`@fm/api`) holds the open counts and up to twelve rows with only what the widget draws: title,
priority, difficulty, deadline, group and up to three initials. The layouts come from the
adaptive tiles in `@fm/widgets` ([ADR 0019](../../docs/adr/0019-home-screen-widgets.md)).
Widgets already on a home screen keep working. There are no iOS widgets yet.

## Sessions

On Android the session is kept in the secure store. In a browser and in the desktop window it
lives in memory only ([ADR 0005](../../docs/adr/0005-auth.md)), so reloading the page or
closing the window signs the member out.

## Running

```sh
just up-all                            # local services
pnpm --filter @fm/app-tasks dev        # Metro; press w for the browser
just desktop-dev tasks                 # the desktop window, pointed at Metro
just test-android tasks                # Maestro flows on an emulator
```

## What is still open

0014 is not finished until these are settled:

- **Android check (0014/k10).** Not written yet: Maestro difficulty steps and a `TasksList` flow
  that places the widget, resizes it through every shape and marks a task done. An agent writes
  and runs them on an emulator in a separate session, in en and uk, light and dark (E62). After
  that the owner checks the widget by eye on a real phone: resize handles, real density and dark
  mode.
- **Desktop session (0014/k16).** Whether the desktop window keeps its session in the system
  keyring instead of memory. Until decided, nothing changes.
- **Web hosting (0014/k20).** Which address serves the web client, with its DNS and CORS origins.
  Nothing is hosted until the owner chooses, after reviewing E39.
- **CI hunks (0014/k19).** The desktop job's Rust cache and the Dependabot cargo entry for
  `apps/tasks/desktop/src-tauri` were added under an agent decision (E62). The owner reviews both
  hunks before anything is pushed.
