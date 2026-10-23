# 0012 — Full Ukrainian and English support

## Goal
A person picks Ukrainian or English once and everything follows: all apps, desktop, widgets, push notifications, Telegram bots, error messages, dates and money. No screen mixes languages, and a missing translation fails CI.

## Current state (2026-12-07)
| part | state |
|---|---|
| finance, recipes, tasks | uk and en catalogs exist; the provider is copied three times; some finance dates ignore the chosen language |
| notes | English only, a static string module not connected to the language setting |
| home | English text typed into components |
| terminal client `fm` | no catalog |
| `@fm/ui` | built-in labels are English; each app must override them |
| push notifications | English only, and task due times are printed in UTC |
| server errors | English text from the server can reach the screen |
| new finance household | default categories are always Ukrainian |
| widget names in the Android picker | English only |
| Telegram bots | uk and en with key parity tests |

The language setting already exists: `user_settings` in `services/family` (ADR 0011), also carried in the token as `locale`.

## Design
- `@fm/i18n` provides one app factory, one shared catalog and all date, number and money formatters.
- Services send error codes; clients own the wording. Text that a server must write itself (push, bots) uses the recipient's locale and time zone.
- Language order: account setting, then device choice, then system language. Anything other than Ukrainian or English falls back as ADR 0022 decides; today it is Ukrainian.
- Ukrainian plurals always have one, few and many forms.

## Non-goals
- No translation of user content: notes, tasks, recipes, categories the family already has.
- No third language, though adding one must need only new catalogs.
- No translation service or runtime download of strings. Logs stay English.

## Acceptance
- [ ] `just i18n-check` passes in CI with no exceptions: equal keys and placeholders, complete plurals, no text typed into components.
- [ ] Changing the language in one app changes the other apps on next open, plus push messages and bots.
- [ ] Every app, widget and push message is correct in both languages, with local date, time and money formats.
- [ ] No raw server text is shown to a user.
- [ ] Long Ukrainian text does not break layouts at 200 percent text size.
- [ ] A native speaker has reviewed the Ukrainian text.

## Affected nodes
`pkg:@fm/i18n` (4 dependents), `pkg:@fm/ui` (5), `pkg:@fm/api` (6), `golib:rpc` (276), `service:notifications` (275), `service:notes` (308), finance, telegram, all apps.

## Known gates
`services/auth` errors, shared Go dependencies, the lockfile, CI and compose. The text review is the owner's.

## Dependencies on other briefs
- l08 (notes) comes before the UI work of 0013.
- l04 provides the catalog that 0011/d35 later tests for every block.

## Decisions
- Ukrainian text addresses the user with the formal "ви", lowercase (owner, 2026-12-07). This covers apps, push messages, bots and errors.
