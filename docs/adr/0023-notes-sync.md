# ADR 0023 — Notes sync by block operations, keep both on conflict, and keep history

- Status: accepted
- Date: 2026-12-07
- Amends: [0012](0012-notes-connect-java.md) (what `version` and `UpdateNote` mean, and deletion)

## Context

Brief 0013 asks for notes that merge between people and devices, work offline and never lose text.
What the service does today:

- `UpdateNote` replaces the title and the whole block list. It requires `expected_version` to equal
  the note's version, a JPA `@Version` that move, star and archive also advance, and otherwise
  answers `failed_precondition`. The app then offers reload or overwrite.
- `DeleteNote` removes the row, and its comments, activity and shares cascade with it. There is no
  trash and no version history. `ListActivity` says what happened, not what the text was.
- `ToggleStar` flips a flag stored on the note, so a star is shared by everyone and the request's
  `starred` value is ignored.
- `CreateNoteRequest.client_id` is not read by the server, so a retried create makes a second note.
- Blocks carry client-chosen ids. The Telegram bot sends blocks without one.
- The Connect controller serves unary calls only.
- The older REST API (`/api/notes`) is still reachable and writes `content` without `blocks`.
- Sharing, comments and activity, which 0012 listed as unimplemented, are implemented.

## Decision

All changes to `notes.v1` are additive. Existing fields and procedures keep their wire shape.

### Block operations
A new procedure applies a batch of operations to one note in one transaction:

| operation | carries |
|---|---|
| set title | text, base revision |
| insert block | new block, the id it follows |
| update block | block id, new content, base revision |
| set checked | block id, value |
| move block | block id, the id it now follows |
| delete block | block id, base revision |

Block ids are stable and unique within a note; the server assigns one where a block has none or
repeats one. Each block and the title have a revision kept by the server. Each operation has a
client-generated id, remembered long enough that a replayed batch changes nothing. `CreateNote`
honours `client_id` in the same way. The server orders operations by arrival; device clocks are not
used.

### Merge rules
- Operations on different blocks merge.
- **Ticking never conflicts.** `set checked` is last write wins.
- Moves are last write wins. An insert or move after a block that is gone lands where that block was,
  or at the end.
- **Two edits of one block keep both.** If the base revision is stale and the text differs, the
  stored block stays and the incoming text is inserted right after it as a conflict copy, marked with
  the block it competes with and its author. The person resolves it by deleting one of the two. The
  title follows the same rule, with the losing title as a conflict copy at the top.
- **An edit beats a delete.** A delete with a stale base revision is ignored. An update of a deleted
  block restores it.

A conflict copy is an ordinary block with extra fields, so every client shows both texts.

### Polling before streaming
An open note polls every two seconds while it is visible; the request carries the version the client
holds and an unchanged note answers without its body. That meets the three seconds the brief asks for
with the unary controller that exists. Server streaming is reconsidered if polling load or latency
is measured to be a problem. There are no shared cursors.

### Change feed
Offline clients sync with a cursor: changed notes and notebooks the caller can see, and removals for
those that were trashed, purged, unshared from them or moved out of their reach. The position is a
per-family counter taken inside the writing transaction, so a lower position can never commit after a
higher one. A cursor older than the removal records (90 days) is refused and the client syncs from
the start. A client erases its local copy on sign-out and when its family changes.

Offline edits are queued as operations with the base revisions they were made against, replayed in
order, and merged by the rules above.

### Trash
Deleting moves a note to the trash for 30 days. Only the owner, who is the only one allowed to delete,
sees it there and can restore it. While in the trash it is hidden from lists, search, shares and
widgets. After 30 days it is purged with its blocks, versions, comments, activity and shares.

### Versions
A version is a snapshot of title and blocks. One is taken before an edit when the last is older than
ten minutes or was made by someone else, and always before a restore, a whole-note replacement by
`UpdateNote` and a merge that produces a conflict copy. Versions are kept for 90 days, and the newest
20 of a note are kept regardless of age. Restoring writes a new revision; history is not rewritten.

### Who may see history
The owner and members with edit permission can list, read and restore versions. View-only members
cannot: history holds text that was removed, possibly before the note was shared with them. Losing
access removes access to history at once.

### Old clients
A client that knows none of this keeps working:

- `UpdateNote` keeps its contract. With a matching `expected_version` the server applies the new
  block list as operations, matched by block id; otherwise it answers `failed_precondition` as today.
  Its "overwrite" can still replace others' work, which the version taken first makes recoverable.
- Fields it does not send are not treated as cleared. The server keeps revisions and conflict marks
  by block id, and drops a mark or formatting only where the text it belonged to changed.
- `DeleteNote` moves to the trash. The client sees the note disappear, as before.
- `ToggleStar` sets the caller's own star, and `Note.starred` reports the caller's own.
- `GetNote` and `ListNotes` are unchanged, and conflict copies appear as ordinary blocks.
- The REST API must write through the same path or lose its write endpoints before trash and versions
  ship. A second path that skips them would break the promise that nothing is lost.

Until n12 lands, an open note's queued operations and unsent draft live only in memory: they survive
a token refresh and leaving the screen, not the process being killed.

### Local storage
An agent decision, not an owner decision (0013/n11, within E31). Clients keep notes behind one
`NoteStore` interface: `expo-sqlite` on Android, IndexedDB on web and in the Tauri shell. The cached
copy and the unsent operations are separate. The cache is erased whenever the session ends or the
user or family changes. Unsent operations are deleted on a confirmed sign-out, held for their owner
after a forced one, and never sent as another user or into another family. When the family changes,
the text a person typed into the old family's notes is held, without the rest of the note, until they
discard it; an edit without typed text is deleted with a notice, and unsent new notes are held as
refused. Once the family service says the person is not in the token's family, the cache is erased and
notes are neither shown, read nor sent until it confirms membership again.
Losing access to one note erases its cache and keeps its unsent edits as refused until discarded.
The app adds no encryption at rest, so it relies on the operating system and, on Android, on backup
rules that leave databases and files out. No performance or durability measurement has been made.

## Alternatives

- **CRDT (Yjs, Automerge).** Merges inside a block and gives live cursors, which the brief excludes.
  It needs a Java implementation beside the TypeScript one and replaces readable block JSON with an
  opaque document.
- **Keep whole-note replace and merge in the client.** Every client, the bot and the widgets would
  need the same merge, and offline replay would still overwrite.
- **Last write wins per block.** Simpler, and silently loses text.
- **Streaming or WebSockets now.** Lower latency, but a new transport in the Spring service and
  long-lived connections through Caddy for a checklist that tolerates three seconds.

## Consequences

- New tables for revisions, operation ids, versions, trash state, personal stars and removals. Each
  is a migration behind its usual gate.
- Storage grows with versions; retention bounds it.
- Polling costs one small request every two seconds per open note.
- Conflict copies need someone to tidy them. That is the price of never losing text.
- An editor added later can read versions from before they were added.
