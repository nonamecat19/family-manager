import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARRIVAL_MS,
  HELD_LIMIT,
  KEEP_MS,
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_TEXT,
  UNREADABLE,
  admit,
  cleanName,
  deliverable,
  draftOf,
  expire,
  linkOf,
  opensShareScreen,
  orphans,
  ownedBy,
  parseHeld,
  parseManifest,
  refuse,
  remove,
  save,
  visibleTo,
  waiting,
  type HeldShare,
  type IncomingShare,
} from "./inbox.ts";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const OTHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function manifest(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ version: 1, id: ID, receivedAt: 1_000, text: "milk", subject: "", files: [], refused: [], ...overrides });
}

function share(id: string, receivedAt = 1_000, extra: Partial<IncomingShare> = {}): IncomingShare {
  return { id, receivedAt, text: "hello", subject: "", shortened: false, photos: [], refused: [], ...extra };
}

const NOW = 2_000;
const alice = { userId: "alice", familyId: "fam1" };
const bob = { userId: "bob", familyId: "fam1" };

test("a well-formed manifest with text and a photo is read", () => {
  const parsed = parseManifest(
    manifest({ files: [{ file: `${ID}-0.jpg`, type: "image/JPEG", size: 2048, name: "IMG_1.jpg" }], shortened: true }),
  );
  assert.deepEqual(parsed, {
    id: ID,
    receivedAt: 1_000,
    text: "milk",
    subject: "",
    shortened: true,
    photos: [{ file: `${ID}-0.jpg`, type: "image/jpeg", size: 2048, name: "IMG_1.jpg" }],
    refused: [],
  });
});

test("malformed manifests are refused instead of throwing", () => {
  for (const data of ["", "{", "null", "[]", "42", '"text"', manifest({ version: 2 }), manifest({ id: "../../x" })]) {
    assert.equal(parseManifest(data), null, data);
  }
  assert.equal(parseManifest(manifest({ receivedAt: "soon" })), null);
  assert.equal(parseManifest(manifest({ text: 12 })), null);
  assert.equal(parseManifest(manifest({ files: "x" })), null);
  assert.equal(parseManifest(manifest({ files: [null] })), null);
});

test("text and subjects over the limits are refused", () => {
  assert.equal(parseManifest(manifest({ text: "a".repeat(MAX_TEXT + 1) }))?.text, undefined);
  assert.equal(parseManifest(manifest({ text: "a".repeat(MAX_TEXT) }))?.text.length, MAX_TEXT);
  assert.equal(parseManifest(manifest({ subject: "s".repeat(501) })), null);
});

test("photos must be a known image type, named after the share and within the size cap", () => {
  const ok = { file: `${ID}-0.png`, type: "image/png", size: 10, name: "a.png" };
  assert.ok(parseManifest(manifest({ files: [ok] })));
  assert.equal(parseManifest(manifest({ files: [{ ...ok, type: "application/pdf" }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, type: "image/svg+xml" }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, file: `../${ID}-0.png` }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, file: `${OTHER}-0.png` }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, file: `${ID}-1.png` }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, size: MAX_FILE_BYTES + 1 }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, size: 0 }] })), null);
  assert.equal(parseManifest(manifest({ files: [{ ...ok, size: 1.5 }] })), null);
  const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ ...ok, file: `${ID}-${i}.png` }));
  assert.equal(parseManifest(manifest({ files: many })), null);
});

test("unknown refusal reasons read as unreadable and display names are flattened", () => {
  assert.deepEqual(parseManifest(manifest({ refused: ["too_large", "<script>"] }))?.refused, ["too_large", UNREADABLE]);
  assert.equal(cleanName("a\u0000b/c\\d\n e"), "a b c d e");
  assert.equal(Array.from(cleanName("я".repeat(500))).length, 120);
});

test("admitted shares belong to the account that was signed in, up to the limit", () => {
  const first = admit([], [share(ID)], "alice", NOW);
  assert.equal(first.held[0]?.ownerId, "alice");
  const again = admit(first.held, [share(ID)], "alice", NOW);
  assert.equal(again.held.length, 1);
  assert.equal(again.refused.length, 1);
  assert.equal(admit([], [share(ID)], "", NOW).held.length, 0);
  assert.equal(admit([], [share(ID, 1, { text: " ", subject: "" })], "alice", NOW).held.length, 0);
  const full: HeldShare[] = Array.from({ length: HELD_LIMIT }, (_, i) => ({ ...share(`x${i}`), ownerId: "alice" }));
  const over = admit(full, [share(ID)], "alice", NOW);
  assert.equal(over.held.length, HELD_LIMIT);
  assert.deepEqual(over.refused.map((item) => item.id), [ID]);
});

test("another account never sees, saves or removes a held share", () => {
  const { held } = admit([], [share(ID)], "alice", NOW);
  assert.equal(visibleTo(held, bob).length, 0);
  assert.equal(waiting(held, alice).length, 1);
  assert.equal(visibleTo(held, { userId: "", familyId: "fam1" }).length, 0);
  assert.throws(() => save(held, ID, bob, { notebookId: "", title: "t", body: "", clientId: "c1" }));
  assert.equal(remove(held, ID, bob).gone, null);
  assert.equal(remove(held, ID, alice).held.length, 0);
});

test("a saved share is delivered only in the family it was saved in", () => {
  const { held } = admit([], [share(ID)], "alice", NOW);
  assert.throws(() => save(held, ID, { userId: "alice", familyId: "" }, { notebookId: "", title: "t", body: "", clientId: "c1" }));
  const saved = save(held, ID, alice, { notebookId: "nb", title: "t", body: "b", clientId: "c1" });
  assert.equal(saved[0]?.saved?.familyId, "fam1");
  assert.equal(deliverable(saved, alice).length, 1);
  assert.equal(deliverable(saved, { userId: "alice", familyId: "fam2" }).length, 0);
  assert.equal(visibleTo(saved, { userId: "alice", familyId: "fam2" }).length, 0);
  assert.equal(deliverable(saved, bob).length, 0);
  assert.equal(waiting(saved, alice).length, 0);
  assert.throws(() => save(saved, ID, alice, { notebookId: "", title: "t", body: "", clientId: "c2" }));
  const refused = refuse(saved, ID, "not_found");
  assert.equal(deliverable(refused, alice).length, 0);
  assert.equal(visibleTo(refused, alice)[0]?.saved?.rejection, "not_found");
});

test("a share that waited too long for someone to sign in is not given to the next account", () => {
  const late = admit([], [share(ID, 1_000)], "alice", 1_000 + ARRIVAL_MS + 1);
  assert.equal(late.held.length, 0);
  assert.deepEqual(late.refused.map((item) => item.id), [ID]);
});

test("a chosen sign-out takes only that account's shares", () => {
  const mine = admit([], [share(ID)], "alice", NOW).held;
  const both = admit(mine, [share(OTHER)], "bob", NOW).held;
  const result = ownedBy(both, "alice");
  assert.deepEqual(result.gone.map((item) => item.id), [ID]);
  assert.deepEqual(result.held.map((item) => item.id), [OTHER]);
  assert.equal(ownedBy(both, "").gone.length, 0);
});

test("held shares expire after the keeping period", () => {
  const { held } = admit([], [share(ID, 1_000), share(OTHER, 5_000)], "alice", NOW);
  const result = expire(held, 1_000 + KEEP_MS + 1);
  assert.deepEqual(result.gone.map((item) => item.id), [ID]);
  assert.deepEqual(result.held.map((item) => item.id), [OTHER]);
});

test("the held list survives a round trip and drops damaged entries", () => {
  const photo = { file: `${ID}-0.jpg`, type: "image/jpeg", size: 9, name: "p.jpg" };
  const { held } = admit([], [share(ID, 1_000, { photos: [photo] })], "alice", NOW);
  const saved = save(held, ID, alice, { notebookId: "", title: "t", body: "", clientId: "c1" });
  assert.deepEqual(parseHeld(JSON.stringify(saved)), saved);
  assert.deepEqual(parseHeld(JSON.stringify([...saved, { id: OTHER }, null, { ...saved[0], ownerId: "" }])), saved);
  assert.equal(parseHeld("garbage"), null);
  assert.equal(parseHeld("{}"), null);
  assert.deepEqual(parseHeld(null), []);
  assert.deepEqual(parseHeld(JSON.stringify([{ ...saved[0], saved: { familyId: "" } }])), []);
});

test("files that belong to no held or incoming share are orphans", () => {
  const photo = { file: `${ID}-0.jpg`, type: "image/jpeg", size: 9, name: "p.jpg" };
  const { held } = admit([], [share(ID, 1_000, { photos: [photo] })], "alice", NOW);
  assert.deepEqual(
    orphans([`${ID}-0.jpg`, `${OTHER}-0.jpg`, `${OTHER}.json`, "held.json", "refused.json", "stray.part"], held, []),
    [`${OTHER}-0.jpg`, `${OTHER}.json`, "stray.part"],
  );
  assert.deepEqual(orphans([`${OTHER}-0.jpg`, `${OTHER}.json`], held, [OTHER]), []);
});

test("links are recognised and drafts are named after the subject, the host or the first line", () => {
  assert.equal(linkOf(" https://example.org/a?b=1 "), "https://example.org/a?b=1");
  assert.equal(linkOf("javascript:alert(1)"), null);
  assert.equal(linkOf("see https://example.org"), null);
  assert.equal(linkOf(`https://e.org/${"a".repeat(3000)}`), null);
  assert.deepEqual(draftOf(share(ID, 1, { text: "https://www.example.org/x" }), 255), {
    title: "example.org",
    body: "https://www.example.org/x",
  });
  assert.deepEqual(draftOf(share(ID, 1, { text: "Buy milk", subject: "" }), 255), { title: "Buy milk", body: "" });
  assert.deepEqual(draftOf(share(ID, 1, { text: "line one\nline two", subject: "Recipe" }), 255), {
    title: "Recipe",
    body: "line one\nline two",
  });
  assert.equal(Array.from(draftOf(share(ID, 1, { text: "ї".repeat(400) }), 255).title).length, 255);
});

test("the share screen opens for a new or refused item, and once at start for items still waiting", () => {
  assert.equal(opensShareScreen({ arrived: 1, refused: 0 }, false, 1, false), true);
  assert.equal(opensShareScreen({ arrived: 0, refused: 2 }, false, 0, false), true);
  assert.equal(opensShareScreen({ arrived: 0, refused: 0 }, true, 3, false), true);
  assert.equal(opensShareScreen({ arrived: 0, refused: 0 }, false, 3, false), false);
  assert.equal(opensShareScreen({ arrived: 0, refused: 0 }, true, 0, false), false);
  assert.equal(opensShareScreen({ arrived: 4, refused: 1 }, true, 4, true), false);
});
