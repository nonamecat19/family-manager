# ADR 0018 — `services/capture` keeps bank notifications sealed, private to their owner, and short-lived

- Status: accepted
- Date: 2026-10-06
- Builds on: [0005](0005-auth.md) (auth), [0016](0016-notifications-service.md) (a separate
  push service)

## Context

Brief 0005 lets the Android finance app forward the notifications that the member's banking apps
post, so `services/capture` can turn them into suggested transactions. A bank notification is
personal financial data: amounts, merchants, transfer counterparties' names, card digits and
balances. Until now the repo stored no raw third-party text. Finance transactions are entered on
purpose and shared with the household; a captured notification is neither of those.

## Decision

### Ownership
Every capture row (captured notification, suggestion, prefill rule, settings, deletion tombstone)
is keyed by (family_id, user_id). Both come from the caller's token through `fmauth.Require`, never
from request fields. Every caller-facing query filters by both. Other members of the same household cannot list,
confirm, dismiss or delete another member's rows. A notification becomes household data only when
its owner confirms the suggestion into a finance transaction through
`FinanceService.CreateTransaction`.
When `family.member.removed` arrives, capture deletes that member's notifications, suggestions,
prefill rules, settings and tombstones for the former family. The consumer is idempotent and uses
both ids from the event; retries cannot affect another member or family. Every row carries the
membership generation that wrote it, and cleanup covers the removed generation and older ones, so a
removal processed after a rejoin still deletes the ended membership's rows and leaves the new ones.
The membership record itself (`capture_memberships`) is kept, marked inactive, to refuse stale
tokens and late events.

### Sealed in the service
The notification `title` and `text` are encrypted with AES-256-GCM under one service key,
`CAPTURE_SEAL_KEY` (base64, 32 bytes, read from the environment or from the file named by
`CAPTURE_SEAL_KEY_FILE`, never committed). Boot fails without it. The scheme is the one `services/tasks` uses for Google refresh tokens: a version byte, a
random 12-byte nonce, and additional data bound to the domain, family id, user id, notification
row id and field name (`title` or `text`). A row or field copied to another owner, notification or
column fails to open. The service allocates the row id before sealing. The code is copied into
`services/capture/internal/crypto` rather than imported, because services never import each other.

### Stored in clear, and why
These fields are stored unencrypted, because the inbox lists, sorts and counts them, and duplicate
detection and learned prefill match on them:
- **Parsed suggestion fields:** amount, currency, direction, `merchant`, card hint (the last digits)
  and balance. On transfers, `merchant` is the counterparty, often a person's name.
- **Suggestion state:** `status`, `decided_at`, the suggested account and category ids, row
  timestamps and the ids linking a suggestion to its notification and owner.
- **Membership records:** `capture_memberships` holds family id, user id, event revision, membership
  generation, active flag and update time. It has no automatic expiry. Every other table also stores
  the membership generation.
- **Delivery metadata:** package name, device id, notification key, `posted_at`, `received_at`,
  `occurred_at`, parser id, and the capture settings' `allowed_packages`.
- **Outcome:** the confirmed finance transaction id.
- **`prefill_rules`:** card hint or merchant mapped to an account and category. They are learned
  from confirms and outlive the notifications they came from. Deleting a notification does not
  delete its learned rules. The member can list, delete one or clear all rules from capture
  settings. These rules have no automatic expiry.
- **Deletion tombstones:** family id, user id, device id, notification key and deletion time are
  kept in clear to reject a late retry after the owner deletes a notification. They expire one
  year after deletion.

The complete column list. Only `title_sealed` and `text_sealed` are encrypted:

| table | columns stored in clear |
|---|---|
| `captured_notifications` | `id`, `family_id`, `user_id`, `membership_generation`, `device_id`, `notification_key`, `package_name`, `posted_at`, `received_at` |
| `suggestions` | `id`, `family_id`, `user_id`, `membership_generation`, `notification_id`, `status`, `amount_minor`, `currency_code`, `direction`, `merchant`, `card_hint`, `balance_minor`, `balance_currency_code`, `parser_id`, `occurred_at`, `suggested_account_id`, `suggested_category_id`, `finance_transaction_id`, `decided_at`, `created_at`, `updated_at` |
| `capture_settings` | `family_id`, `user_id`, `membership_generation`, `enabled`, `allowed_packages`, `created_at`, `updated_at` |
| `prefill_rules` | `family_id`, `user_id`, `membership_generation`, `match_kind`, `match_value`, `account_id`, `category_id`, `created_at`, `updated_at` |
| `deleted_notification_keys` | `family_id`, `user_id`, `membership_generation`, `device_id`, `notification_key`, `deleted_at` |
| `capture_memberships` | `family_id`, `user_id`, `revision`, `membership_generation`, `active`, `updated_at` |

### Retention
- **Purge.** A purge loop nulls the sealed title and text (the API reports this as `text_purged`)
  in three cases:
  - 90 days after the suggestion is confirmed or dismissed;
  - 90 days after receipt for notifications no parser understood, which have no suggestion;
  - 365 days after receipt for suggestions still pending.

  The parsed fields stay for the inbox history while the member remains in the family. Pending
  suggestions lose their raw text after 365 days even if no decision has been made. The purge reads
  only the current membership generation. Rows of an ended membership are removed by the
  `family.member.removed` cleanup instead, so they depend on that event being processed.
- **Delete.** The owner can delete any captured notification at any time. The delete removes the
  row and its suggestion, and in the same transaction writes a tombstone of (family_id, user_id,
  device_id, notification_key). A late re-upload of that key is then answered `DUPLICATE` and the
  item does not come back. The tombstone holds no text.
- **Membership removal.** Removing or leaving a family deletes the notifications, suggestions,
  rules, settings and tombstones of that (family id, user id), including clear parsed data. Only the
  inactive membership record remains.

### Device side
The app drops notifications from packages that are not on the owner's allow-list before they are
queued, so they never leave the phone. The upload queue on the phone encrypts title and text with
an AES-GCM key held in the Android Keystore, which cannot be exported. The queue is capped at 500
items and drops items older than 30 days. Items the service rejects as `DISABLED` stay queued
within those limits.
Neither the native listener nor the JS queue and uploader logs notification title, text or parsed
fields. Tests exercise error and retry paths with fixture text and assert no console output
contains it.

### Logs
Title, text and the parsed fields are never logged by the service or the app. A notification no
parser understands is stored without a log line. `rpc.Internal` and `rpc.Recover` log error and
panic values, so capture code must not wrap notification content in errors. The submit handler's
tests assert that parsed, unparsed and storage failure submissions log no notification content.

### Key rotation
Rotation is not built in v1. The version byte reserves room for it: a later change can add a
keyring keyed by version, seal new rows with the newest key, and re-seal or purge old rows. Until
then, changing `CAPTURE_SEAL_KEY` makes every unpurged sealed row unreadable.

### Backups
`infra/backup.sh` encrypts every backup with `age` and refuses to run when `BACKUP_ENCRYPTION_KEY`
is empty. The archive holds database dumps and `globals.sql` only: `.env`, `secrets/` and
`CAPTURE_SEAL_KEY` are never archived. Plaintext exists only in a `umask 077` temporary directory
that an EXIT/ERR trap removes on success and on failure. The age identity that opens the archives
and `CAPTURE_SEAL_KEY` are escrowed separately from each other, outside the VPS and outside
backup storage, readable only by the restore operator (`infra/README.md`).
`infra/test-backup-encryption.sh` proves with fake keys that plaintext, the seal key and the
identity are absent from stored backups, that the archive opens only with the held identity, that a
sealed raw-notification fixture opens only with its own seal key, and that failures leave no
plaintext. The existing 14-run retention remains; deleted or purged text can still be present in
encrypted retained backups until those runs expire. A restore drill with real local data is an
operator step.

**Precondition for deploy:** the backup change (backlog unit bk) must be applied on the VPS, with
`BACKUP_ENCRYPTION_KEY` set on the backup timer and the two escrowed keys in place, before
`services/capture` is deployed to production. The prod deploy surface (unit hp) is gated on bk.

## Consequences

- **Lost key.** Losing `CAPTURE_SEAL_KEY` makes all unpurged raw text unreadable. The parsed
  suggestions stay usable.
- **Backups.** Retained encrypted backups can hold raw text that the live purge has already nulled.
  Losing the age identity makes every backup unreadable; losing `CAPTURE_SEAL_KEY` makes the raw
  text inside them unreadable.
- **Phone.** A rooted or compromised phone can read queued items as they are captured, before
  encryption. The Keystore protects the queue only at rest.
- **Approval.** Accepted for brief 0005, unit hr, under the owner's delegated gate decision
  (`ESCALATIONS.md` E20). Acceptance does not authorise a push or a production deploy.
