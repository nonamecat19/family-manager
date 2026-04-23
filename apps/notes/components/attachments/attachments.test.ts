import assert from "node:assert/strict";
import { test } from "node:test";

import { fromBase64, toBase64 } from "./bytes.ts";
import { withoutMetadata } from "./metadata.ts";
import { ThumbCache, type ThumbStore } from "./thumbCache.ts";
import {
  MAX_UPLOAD_BYTES,
  TOO_LARGE,
  UNSUPPORTED,
  attachmentIdOf,
  base64Size,
  decodeUpload,
  deliverUpload,
  uploadRequest,
  fileRefusal,
  photoFileName,
  photoFormat,
  type QueuedUpload,
  type UploadSender,
} from "./uploads.ts";

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

function segment(marker: number, body: number[]): number[] {
  const length = body.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...body];
}

const GPS = ascii("Exif\0\0GPSLatitude 50.45 GPSLongitude 30.52");

function jpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    ...segment(0xe0, ascii("JFIF\0")),
    ...segment(0xe1, GPS),
    ...segment(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0<exif:GPSLatitude>50</exif:GPSLatitude>")),
    ...segment(0xe2, ascii("ICC_PROFILE\0")),
    ...segment(0xfe, ascii("taken at home")),
    ...segment(0xdb, [0, 1, 2]),
    0xff, 0xda, 0, 4, 9, 9, 0xff, 0xd9,
  ]);
}

function chunk(type: string, body: number[]): number[] {
  const length = body.length;
  return [length >>> 24, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff, ...ascii(type), ...body, 0, 0, 0, 0];
}

function png(): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]),
    ...chunk("eXIf", GPS),
    ...chunk("tEXt", ascii("Comment\0GPS 50.45")),
    ...chunk("IDAT", [1, 2, 3]),
    ...chunk("IEND", []),
  ]);
}

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

test("a photo leaves with no location, comment or XMP block and keeps its pixels and colour profile", () => {
  const cleaned = withoutMetadata(jpeg());
  assert.equal(text(cleaned).includes("GPS"), false);
  assert.equal(text(cleaned).includes("taken at home"), false);
  assert.ok(text(cleaned).includes("JFIF"));
  assert.ok(text(cleaned).includes("ICC_PROFILE"));
  assert.deepEqual([...cleaned.subarray(-8)], [0xff, 0xda, 0, 4, 9, 9, 0xff, 0xd9]);

  const flat = withoutMetadata(png());
  assert.equal(text(flat).includes("GPS"), false);
  assert.ok(text(flat).includes("IHDR") && text(flat).includes("IDAT") && text(flat).includes("IEND"));
});

test("anything that is not a whole JPEG or PNG is refused rather than sent with its metadata", () => {
  assert.throws(() => withoutMetadata(new Uint8Array([1, 2, 3, 4])));
  assert.throws(() => withoutMetadata(jpeg().subarray(0, 12)));
  assert.throws(() => withoutMetadata(png().subarray(0, 40)));
});

test("base64 survives a round trip and its size matches the bytes", () => {
  for (const length of [0, 1, 2, 3, 4, 5, 255]) {
    const bytes = new Uint8Array(Array.from({ length }, (_, index) => (index * 37) % 256));
    const encoded = toBase64(bytes);
    assert.equal(encoded, Buffer.from(bytes).toString("base64"));
    assert.deepEqual([...fromBase64(encoded)], [...bytes]);
    assert.equal(base64Size(encoded), length);
  }
});

test("photos are re-encoded as JPEG or PNG and only accepted types up to the limit are queued", () => {
  assert.equal(photoFormat("image/HEIC"), "jpeg");
  assert.equal(photoFormat("image/gif"), "png");
  assert.equal(photoFormat("application/pdf"), null);
  assert.equal(photoFileName("IMG_0001.HEIC", "jpeg"), "IMG_0001.jpg");
  assert.equal(photoFileName(".png", "png"), "photo.png");
  assert.equal(fileRefusal("application/pdf", 10), null);
  assert.equal(fileRefusal("application/x-msdownload", 10), UNSUPPORTED);
  assert.equal(fileRefusal("video/mp4", MAX_UPLOAD_BYTES + 1), TOO_LARGE);
  assert.equal(attachmentIdOf("attachment:42"), "42");
  assert.equal(attachmentIdOf("https://example.com/a.png"), "");
  assert.equal(decodeUpload("{"), null);
  assert.equal(decodeUpload(JSON.stringify({ id: "", noteId: "n" })), null);
});

const queued: QueuedUpload = {
  id: "u1",
  noteId: "n1",
  familyId: "f1",
  fileName: "photo.jpg",
  contentType: "image/jpeg",
  data: "AAEC",
  photo: true,
  size: 3,
  afterBlockId: "b1",
  queuedAt: 1,
};

function sender(overrides: Partial<UploadSender> = {}) {
  const calls: string[] = [];
  const saved: QueuedUpload[] = [];
  const send: UploadSender = {
    begin: async () => {
      calls.push("begin");
      return { attachmentId: "a1", uploadUrl: "https://files/put" };
    },
    put: async (url, type, data) => {
      calls.push(`put ${url} ${type} ${data}`);
    },
    confirm: async (id) => {
      calls.push(`confirm ${id}`);
    },
    place: async (item, id) => {
      calls.push(`place ${item.noteId} ${id}`);
    },
    progress: async (item) => {
      saved.push(item);
    },
    refusalOf: (error) => ((error as { refusal?: string }).refusal ?? null),
    notUploaded: (error) => (error as { notUploaded?: boolean }).notUploaded === true,
    ...overrides,
  };
  return { send, calls, saved };
}

test("a queued photo is uploaded, confirmed and placed in the note once", async () => {
  const { send, calls, saved } = sender();
  assert.equal(await deliverUpload(queued, send), null);
  assert.deepEqual(calls, ["begin", "put https://files/put image/jpeg AAEC", "confirm a1", "place n1 a1"]);
  assert.equal(saved[0]?.attachmentId, "a1");
  assert.equal(saved[0]?.uploaded, true);
});

test("a file already uploaded is only confirmed, and a file is never placed as a photo", async () => {
  const { send, calls } = sender();
  assert.equal(await deliverUpload({ ...queued, photo: false, attachmentId: "a9", uploaded: true }, send), null);
  assert.deepEqual(calls, ["confirm a9"]);
});

test("a lost connection or an answer without a link keeps the upload queued", async () => {
  const offline = sender({ put: () => Promise.reject(new Error("offline")) });
  await assert.rejects(deliverUpload(queued, offline.send), /offline/);
  assert.deepEqual(offline.saved, []);
  const empty = sender({ begin: async () => ({ attachmentId: "", uploadUrl: "" }) });
  await assert.rejects(deliverUpload(queued, empty.send), /without an upload link/);
});

test("a confirm that finds nothing uploaded starts over next time instead of being refused", async () => {
  const lost = Object.assign(new Error("nothing has been uploaded yet"), { notUploaded: true, refusal: "FailedPrecondition" });
  const { send, saved } = sender({ confirm: () => Promise.reject(lost) });
  await assert.rejects(deliverUpload({ ...queued, attachmentId: "a1", uploaded: true }, send), /nothing has been uploaded/);
  assert.equal(saved.at(-1)?.attachmentId, undefined);
  assert.equal(saved.at(-1)?.uploaded, false);
});

test("a refusal from the server is returned so the upload is kept as refused", async () => {
  const denied = Object.assign(new Error("gone"), { refusal: "NotFound" });
  const { send } = sender({ begin: () => Promise.reject(denied) });
  assert.equal(await deliverUpload(queued, send), "NotFound");
});

function memoryStore() {
  const files = new Map<string, string>();
  const removed: string[] = [];
  const key = (path: readonly string[]) => path.join("/");
  const store: ThumbStore = {
    find: (path) => files.get(key(path)) ?? null,
    save: async (path, url) => {
      files.set(key(path), `file://${key(path)}?${url}`);
      return files.get(key(path)) ?? "";
    },
    remove: (path) => {
      removed.push(key(path));
      if (path.length >= 3) {
        files.delete(key(path));
        return;
      }
      for (const name of [...files.keys()]) if (name.startsWith(`${key(path)}/`)) files.delete(name);
    },
    owners: () => [...new Set([...files.keys()].map((name) => name.split("/")[0] ?? ""))],
  };
  return { files, store, removed };
}

test("cached photos go away when access to the note ends, when the person changes and on sign-out", async () => {
  const { files, store } = memoryStore();
  const cache = new ThumbCache(store);
  cache.keepOnly("f1:ann");
  await cache.get("f1:ann", "n1", "a1", async () => "signed-1");
  await cache.get("f1:ann", "n2", "a2", async () => "signed-2");
  assert.equal(files.size, 2);
  assert.equal(await cache.get("f1:ann", "n1", "a1", () => assert.fail("cached")), [...files.values()][0]);

  cache.forgetNotes("f1:ann", ["n1"]);
  assert.equal(files.size, 1);

  cache.keepOnly("f2:ann");
  assert.equal(files.size, 0);
  await assert.rejects(cache.get("f1:ann", "n2", "a2", async () => "late"));

  await cache.get("f2:ann", "n3", "a3", async () => "signed-3");
  cache.forgetAll();
  assert.equal(files.size, 0);
  await assert.rejects(cache.get("f2:ann", "n3", "a3", async () => "after sign-out"));
});

test("a photo that finishes loading after access ended is not kept", async () => {
  const { files, store, removed } = memoryStore();
  const cache = new ThumbCache(store);
  cache.keepOnly("f1:ann");
  let release: (url: string) => void = () => undefined;
  const loading = cache.get("f1:ann", "n1", "a1", () => new Promise<string>((done) => (release = done)));
  await Promise.resolve();
  cache.forgetNotes("f1:ann", ["n1"]);
  release("signed");
  await assert.rejects(loading, /access to this file ended/);
  assert.equal(files.size, 0);
  assert.equal(removed.at(-1)?.split("/").length, 3);

  const other = cache.get("f1:ann", "n2", "a2", () => new Promise<string>((done) => (release = done)));
  await Promise.resolve();
  cache.forgetAll();
  release("signed");
  await assert.rejects(other);
  assert.equal(files.size, 0);
});

test("every attempt of one queued upload sends the same client upload id", () => {
  const first = uploadRequest(queued);
  const retry = uploadRequest({ ...queued, attachmentId: undefined, uploaded: false });
  assert.equal(first.clientUploadId, queued.id);
  assert.equal(retry.clientUploadId, queued.id);
  assert.match(first.clientUploadId, /^[A-Za-z0-9_-]{1,64}$/);
  assert.deepEqual(
    { noteId: first.noteId, fileName: first.fileName, contentType: first.contentType, sizeBytes: first.sizeBytes },
    { noteId: queued.noteId, fileName: queued.fileName, contentType: queued.contentType, sizeBytes: queued.size },
  );
});
