# ADR 0022 — Ukrainian and English everywhere, with one catalog layer and codes for errors

- Status: accepted
- Date: 2026-12-07
- Amends: [0011](0011-user-settings.md) (resolution order, fallback, notes, and who reads
  `timezone`)

## Context

[0011](0011-user-settings.md) put the language setting in `services/family` and on the token. It did
not make the product bilingual. As of this date:

- finance, recipes and tasks each have `uk` and `en` catalogs and three copies of the same provider.
  recipes falls back to English; finance, tasks and the bots fall back to Ukrainian.
- notes is a static English string module not connected to the setting. home types English into
  components. `fm` has no catalog.
- `@fm/ui` carries English default labels that each app has to override.
- Push notifications are English, with due times in UTC. Server error text can reach the screen.
- Default finance categories are always Ukrainian. Widget names in the Android picker are English.
- Only the Telegram bots test that the two catalogs have the same keys.

## Decision

### Two languages
`uk` and `en`. Adding a third must need only new catalogs and a plural rule.

### Order of resolution
1. the account setting (`user_settings.locale`),
2. the choice made on this device,
3. the system language.

A tag matches on its language subtag. **Anything that is neither Ukrainian nor English falls back to
Ukrainian**, in every app, widget, push message, bot and the terminal client.

### One layer for catalogs and formats
`@fm/i18n` provides one app factory, one shared catalog for words every app uses (including the
`@fm/ui` labels), and every date, number and money formatter. An app keeps only its own domain
strings. No `toLocale…` call without an explicit locale, and no hand-written month or weekday names
in an app.

Go keeps typed catalogs beside the code that writes the text. `services/telegram/internal/i18n` is the
model: both locales in code, with key and placeholder parity under test.

### Formats
Dates and numbers use the tags `uk-UA` and `en-GB`: day before month, 24-hour clock, week starting on
Monday. Money is formatted with the locale and the currency of the amount; the currency never follows
the language.

### Plurals
A pluralized key in Ukrainian has `one`, `few` and `many`, and `other` as the type requires. English
has `one` and `other`.

### Errors are codes
A service returns a reason code and parameters. The client owns the wording. Raw server text is never
shown to a user; an unknown reason shows a generic localized message with the request reference.

### Text a server must write
Push notifications and bot messages are rendered with the recipient's locale and time zone from
`user_settings`. With no time zone the default is `Europe/Kyiv`. This makes `timezone`, which 0011
stored and nobody read, part of the behaviour.

### Tone and terms
Ukrainian addresses the user with the formal **«ви», lowercase** (owner decision, 2026-12-07), in
apps, push messages, bots and errors. Terms, quotes, apostrophes and the rest of the tone rules are
in [../i18n/glossary.md](../i18n/glossary.md), which is binding for new strings.

### Not translated
User content (notes, tasks, recipes, categories a family already has) and logs. There is no
translation service and no runtime download of strings.

### Enforced by a tool
`just i18n-check` compares keys, placeholders and plural forms, and finds text typed into components.
Existing findings are recorded in a baseline that can only shrink, to zero.

## Alternatives

- **Fall back to English.** The usual choice for a public product. This one is a Ukrainian family's,
  and three of the four existing catalog sets already fall back to Ukrainian.
- **i18next or FormatJS.** More features, but a second message format and a migration of every
  existing key. `@fm/i18n` already does plurals and interpolation for two languages.
- **Translate errors on the server.** Every service would need catalogs, and a client could not
  re-render when the language changes.
- **A translation platform.** Process for translators the project does not have.

## Consequences

- recipes changes its fallback from English to Ukrainian.
- Existing Ukrainian strings that differ from the glossary are corrected app by app (backlog l04 to
  l10, l19 and l21).
- Services need an error reason contract, which is an additive change to the contracts.
- A new string costs two strings. A missing one fails the check.
- A native speaker still has to review the Ukrainian text; no tool does that.
