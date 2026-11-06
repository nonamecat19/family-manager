# Glossary and tone guide

Binding for new user-facing strings in apps, widgets, push messages, bots, errors and the terminal
client. The decision behind it is [ADR 0022](../adr/0022-localization.md). Code identifiers, protobuf
names and logs are not covered: `family.v1` and `household.*` keys stay as they are.

## Terms

One concept, one word in each language.

| concept | English | Ukrainian | do not use |
|---|---|---|---|
| the shared group of people | family | родина | household · сім’я, домогосподарство |
| a person in it | member | учасник | |
| invitation | invitation | запрошення | |
| notebook (notes) | notebook | блокнот | folder · записник, нотатник |
| note | note | нотатка | |
| comment on a note | comment | коментар | |
| second text kept when two edits collide | version | варіант | conflict, copy · конфлікт, копія |
| shopping basket | basket | кошик | cart · корзина |
| shopping list | shopping list | список покупок | |
| deleted items (notes) | trash | смітник | кошик |
| budget | budget | бюджет | |
| capture (the feature) | capture | захоплення сповіщень | захват |
| a captured notification | captured notification | захоплене сповіщення | захвачене |
| what capture proposes | suggestion | пропозиція | |
| queue of suggestions | Inbox | Вхідні | |
| where the money went to | merchant | продавець | мерчант |
| money account | account | рахунок | |
| sign-in account | account | акаунт | обліковий запис |
| transaction | transaction | операція | транзакція |
| income | income | дохід | |
| expense | expense | витрата | |
| transfer | transfer | переказ | |
| category | category | категорія | |
| task | task | завдання | задача |
| reminder | reminder | нагадування | |
| birthday | birthday | день народження | |
| recipe | recipe | рецепт | |
| push or bank notification | notification | сповіщення | повідомлення, нотифікація |
| home-screen widget | widget | віджет | |
| light controller (home) | controller | контролер | |
| settings | Settings | Налаштування | |
| sign in / sign out | Sign in / Sign out | Увійти / Вийти | log in · залогінитися |
| connect an account or service | connect | підключити | |
| connect a Bluetooth device (home) | connect | під’єднати | підключити |
| sign-in session | session | сеанс | сесія |
| the application | app | застосунок | додаток |
| network connection | connection | зв’язок | з’єднання |
| deadline, when a task is due | due date · deadline | строк | термін, кінцевий термін |
| how long something stays valid | expires | термін дії | |
| starred note | starred | із зірочкою | позначений |
| first tab of an app | Home | Головна | Дім |
| app preferences | Preferences | Налаштування | Уподобання |

Product names are not translated: Telegram, Commonplace, family-manager.

A new concept gets a row here before its first string.

## Tone

- Plain, short and calm. Say what happened and what the person can do.
- No exclamation marks in errors, no blame, no jargon, no internal names or codes in a sentence.
- Sentence case in both languages. Capitals for emphasis are a style, not part of the string.
- Buttons and menu items are short verbs. English: imperative ("Save"). Ukrainian: infinitive
  («Зберегти»).
- A retry button is «Спробувати ще раз»; the sentence after an error is «Спробуйте ще раз».
- An error says what failed, then what to try: "Could not save. Try again." / «Не вдалося зберегти.
  Спробуйте ще раз.»

### Ukrainian address

- Formal **«ви»**, written in lowercase: «ви», «вас», «вам», «ваш». A capital only where the word
  starts a sentence. Never «Ви» mid-sentence and never «ти».
- Instructions use the matching plural imperative: «Натисніть», «Оберіть».
- Avoid gendered past forms about the user. Prefer «Збережено» to «Ви зберегли».

## Typography

| | English | Ukrainian |
|---|---|---|
| quotes | “…”, nested ‘…’ | «…», nested „…“ |
| apostrophe | ’ (U+2019) | ’ (U+2019): сім’я, з’єднання, об’єм |
| ellipsis | … (one character) | … (one character) |
| dash between clauses | — | — with a space on each side |
| ranges | en dash without spaces: 3–5 | the same |

Straight `'` and `"` are not used in user-facing text. Existing strings are corrected when their app
is translated.

## Dates, numbers and money

Always through the shared formatters, with `uk-UA` or `en-GB`.

| | English | Ukrainian |
|---|---|---|
| date | 7 December 2026 | 7 грудня 2026 р. |
| short date | 7 Dec | 7 груд. |
| time | 14:05 | 14:05 |
| number | 1,234.50 | 1 234,50 |
| money | formatter output for the amount's currency | the same |

Month names after a day use the genitive in Ukrainian (грудня), alone as a heading the nominative
(Грудень). Never assemble a date from translated fragments.

## Plurals

| form | Ukrainian example | English |
|---|---|---|
| one | 1 день, 21 день | 1 day |
| few | 2 дні, 23 дні | — |
| many | 5 днів, 11 днів | — |
| other | днів | days |

Use a plural key for every sentence that contains a count. Do not write «(ів)» or "day(s)".

## Placeholders

Named, in braces: `{count}`, `{name}`. Both languages carry the same set. Do not glue a sentence from
several keys; word order differs.

A name or a counted phrase goes into a Ukrainian sentence in the nominative, so the sentence must not
need another case: write «Сьогодні день народження: {name}» or «Приватні рахунки · {name}», not
«у {name}» or «рахунки {name}».
