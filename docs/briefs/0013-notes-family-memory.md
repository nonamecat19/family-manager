# 0013 — Notes as the family's shared memory

## Goal
Write a thought down in two seconds, find it in five, and show it to exactly the right people. Notes works without a network, never loses text, and suits a family rather than an office.

## What exists
Block editor with Markdown prefixes, nested notebooks, sharing with view and edit rights, comments, activity, archive, search, Telegram bot, Android widgets, and a desktop shell with a global shortcut.

## What is missing
- Offline covers only new captures, not reading or editing.
- Deleting is permanent, and there is no version history.
- A simultaneous edit forces a choice: reload or overwrite.
- Formatting applies to whole blocks only.
- A star is stored on the note, so it is the same for everyone.
- Photos are disabled because the bucket would be public.
- Search is a plain substring match.
- Nobody is told when a note is shared or commented on.

## Decisions
1. New notes are private. Each family gets a shared "Home" notebook; whatever is created in it is visible to the family at once.
2. Checklists sync live: a tick appears for others within about three seconds. Text merges block by block. No Google Docs style shared cursor.
3. If two people change the same block, both versions are kept and shown.
4. Inbox means my notes without a notebook.
5. Reminders stay in tasks and shopping stays in recipes; notes links to them.

## Look
- **Phone:** a capture field fixed at the bottom with checklist and photo buttons; pinned cards, then notes by date; filters All, Mine, Shared, Starred.
- **Desktop:** three panes. Comments and history are hidden until opened, and a focus mode leaves only text.
- Every note shows a lock or people icon, so it is always clear who can see it.

## Non-goals
- No databases, tables, kanban, tags on top of notebooks, public pages or AI chat.
- No password storage without encryption on the device. Guest Wi-Fi is fine, bank access is not.
- Later, only if needed: voice notes with transcription, text from photos, links between notes, locked notes.

## Acceptance
- [ ] From a closed app, a saved note takes at most two taps plus typing, also offline.
- [ ] In airplane mode, all synced notes can be read and edited, and changes merge on reconnect without lost text.
- [ ] Two people ticking one checklist never see a conflict.
- [ ] A deleted note can be restored for 30 days, and an old version can be restored.
- [ ] A note or photo stops being reachable after unsharing; photo links expire within minutes.
- [ ] Search finds Ukrainian words in another form and with one typo, in under 300 ms over 5,000 notes.
- [ ] All screens use only `@fm/ui` and exist in both languages.

## Affected nodes
`service:notes` and `notes.proto` (308 each), `pkg:@fm/api` (6), `app:notes`, `service:tasks`, `service:notifications`, `service:telegram`. Contract changes are additive only.

## Known gates
Lockfile, compose, `infra/**`. The private R2 bucket and its credentials are the owner's. Device checks need Android.

## Dependencies on other briefs
- 0012/l08 (translated notes) before all screen work.
- 0011/d21 before screen work in n22–n30. Combine n22–n24 with 0011/d27 and d28, so screens are rewritten once.
- 0009/o15 (off-site backups) before n14: attachments will be the only copy of family photos and documents.
