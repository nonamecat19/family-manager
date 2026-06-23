import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { BlockSchema, type NoteOp } from "@fm/sdk/notes/v1/notes_pb";

import { decodePendingEdit, encodePendingEdit, type PendingEdit } from "./noteJournal.ts";
import { NoteServer } from "./noteServer.testkit.ts";
import { NoteSync } from "./noteSync.ts";

type Reply = "ok" | "lost" | "hang" | Code;

class Device {
  disk: string | null = null;
  full = false;
  reply: Reply = "ok";
  readonly sent: { ops: NoteOp[]; onDisk: PendingEdit | null }[] = [];
  timers = 0;
  private ids = 0;
  private runs = 0;
  readonly server: NoteServer;
  private readonly prefix: string;

  constructor(server: NoteServer, prefix = "") {
    this.server = server;
    this.prefix = prefix;
  }

  record(): PendingEdit | null {
    return this.disk === null ? null : decodePendingEdit(this.disk);
  }

  start(): NoteSync {
    const run = ++this.runs;
    return new NoteSync(this.server.note(), {
      noteId: "7",
      restored: this.record() ?? undefined,
      nextId: () => `${this.prefix}r${run}-${++this.ids}`,
      setTimer: () => ++this.timers,
      clearTimer: () => {},
      store: async (edit) => {
        if (this.full) throw new Error("no space");
        this.disk = edit === null ? null : encodePendingEdit(edit);
      },
      send: async (ops) => {
        this.sent.push({ ops, onDisk: this.record() });
        const reply = this.reply;
        if (reply === "hang") return new Promise(() => {});
        if (typeof reply === "number") throw new ConnectError("no", reply);
        const response = this.server.apply(ops, "ann");
        if (reply === "lost") throw new ConnectError("offline", Code.Unavailable);
        return response;
      },
    });
  }
}

const texts = (server: NoteServer) => server.blocks.map((block) => block.text);

function write(sync: NoteSync, index: number, text: string): void {
  sync.setBlocks(sync.view().blocks.map((block, at) => (at === index ? { ...block, text } : block)));
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("typed text is on disk before it is sent and gone once the server has it", async () => {
  const device = new Device(new NoteServer("n", ["x"]));
  const sync = device.start();
  write(sync, 0, "x typed");
  await sync.stored();
  assert.equal(device.record()?.draft.blocks[0]?.text, "x typed");
  await sync.flush();
  await settle();
  assert.equal(device.sent[0]?.onDisk?.queue.length, 1);
  assert.equal(device.disk, null);
  assert.deepEqual(texts(device.server), ["x typed"]);
});

test("opening a note and reading it writes nothing", () => {
  const device = new Device(new NoteServer("n", ["x"]));
  const sync = device.start();
  sync.focus(sync.view().blocks[0]!.id);
  sync.receive(device.server.note());
  assert.equal(device.disk, null);
});

test("a process killed mid-send replays the same operations and adds nothing twice", async () => {
  const server = new NoteServer("n", ["x"]);
  const device = new Device(server);
  const first = device.start();
  first.setBlocks([...first.view().blocks, { ...first.view().blocks[0]!, id: "new", text: "added", revision: 0 }]);
  device.reply = "lost";
  await first.flush();
  write(first, 1, "added, then more");
  await first.stored();
  first.dispose();

  device.reply = "ok";
  const second = device.start();
  assert.deepEqual(second.view().blocks.map((block) => block.text), ["x", "added, then more"]);
  await second.drain();
  await settle();
  assert.equal(device.sent[1]?.ops[0]?.opId, device.sent[0]?.ops[0]?.opId);
  assert.deepEqual(texts(server), ["x", "added, then more"]);
  assert.equal(device.disk, null);
});

test("a process killed while the request hangs keeps the text", async () => {
  const device = new Device(new NoteServer("n", ["x"]));
  const first = device.start();
  write(first, 0, "kept");
  device.reply = "hang";
  void first.flush();
  await settle();
  first.dispose();
  assert.equal(device.record()?.draft.blocks[0]?.text, "kept");
  assert.equal(device.record()?.queue.length, 1);
});

test("an edit restored after someone else changed the block keeps both", async () => {
  const server = new NoteServer("n", ["x"]);
  const device = new Device(server);
  device.reply = Code.Unavailable;
  const first = device.start();
  write(first, 0, "mine");
  await first.stored();
  first.dispose();

  const other = new Device(server);
  const theirs = other.start();
  write(theirs, 0, "theirs");
  await theirs.drain();

  device.reply = "ok";
  const second = device.start();
  await second.drain();
  assert.deepEqual(texts(server), ["theirs", "mine"]);
});

test("an expired token keeps the edit and retries it", async () => {
  const device = new Device(new NoteServer("n", ["x"]));
  device.reply = Code.Unauthenticated;
  const sync = device.start();
  write(sync, 0, "typed");
  await sync.flush();
  await settle();
  assert.equal(sync.view().rejected, null);
  assert.ok(device.record());
  assert.ok(device.timers >= 2);
  device.reply = "ok";
  await sync.drain();
  assert.deepEqual(texts(device.server), ["typed"]);
});

test("lost access keeps the edit as rejected, does not resend it, and reverting discards it", async () => {
  const device = new Device(new NoteServer("n", ["x"]));
  device.reply = Code.NotFound;
  const first = device.start();
  write(first, 0, "typed");
  await first.flush();
  await settle();
  assert.equal(device.record()?.rejected, "NotFound");
  first.dispose();

  const timers = device.timers;
  const second = device.start();
  assert.equal(second.view().rejected, "NotFound");
  assert.equal(second.view().blocks[0]?.text, "typed");
  assert.equal(device.timers, timers);
  second.revert();
  await second.stored();
  assert.equal(device.disk, null);
  assert.equal(second.view().blocks[0]?.text, "x");
  assert.equal(second.pending, false);
});

test("a device that cannot write says so, still sends, and recovers", async () => {
  const device = new Device(new NoteServer("n", ["x"]));
  device.full = true;
  device.reply = Code.Unavailable;
  const sync = device.start();
  write(sync, 0, "typed");
  await sync.stored();
  assert.equal(sync.view().unstored, true);
  device.full = false;
  write(sync, 0, "typed more");
  await sync.stored();
  assert.equal(sync.view().unstored, false);
  device.full = true;
  device.reply = "ok";
  await sync.drain();
  assert.deepEqual(texts(device.server), ["typed more"]);
});

test("a title that is too long stays on disk", async () => {
  const device = new Device(new NoteServer("n", ["x"]));
  const sync = device.start();
  sync.setTitle("t".repeat(300));
  await sync.drain().catch(() => undefined);
  await settle();
  assert.equal(device.record()?.draft.title.length, 300);
});

function random(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

async function restarts(seed: number): Promise<void> {
  const pick = random(seed);
  const server = new NoteServer("T", ["a.", "b."]);
  const devices = ["ann", "bob"].map((name) => {
    const device = new Device(server, name);
    return { name, device, sync: device.start() };
  });
  const words: string[] = [];
  const trace: string[] = [];
  const replies: Reply[] = ["ok", "ok", "lost", "hang", Code.Unavailable, Code.NotFound];

  for (let step = 0; step < 60; step++) {
    const writer = devices[pick(devices.length)];
    assert.ok(writer);
    const { name, device, sync } = writer;
    const blocks = sync.view().blocks;
    const at = pick(blocks.length);
    const action = pick(9);
    const word = `w${step}.`;
    trace.push(`${name}:${action}:${at}`);
    if (action <= 2) {
      write(sync, at, `${blocks[at]?.text} ${word}`);
      words.push(word);
    } else if (action === 3) {
      const added = create(BlockSchema, { id: `${name}-${step}`, type: 1, text: word });
      sync.setBlocks([...blocks.slice(0, at), added, ...blocks.slice(at)]);
      words.push(word);
    } else if (action === 4) {
      const [moving, ...rest] = blocks;
      if (moving) sync.setBlocks([...rest, moving]);
    } else if (action === 5) {
      device.reply = replies[pick(replies.length)] ?? "ok";
      void sync.flush();
      await settle();
    } else if (action === 6) {
      sync.receive(server.note());
    } else if (action === 7) {
      if (pick(2) === 0) sync.refuse("NotFound");
      else sync.allow(true);
    } else {
      sync.dispose();
      writer.sync = device.start();
    }
    await sync.stored();
  }

  for (let round = 0; round < 6; round++) {
    for (const writer of devices) {
      writer.sync.dispose();
      writer.device.reply = "ok";
      writer.sync = writer.device.start();
      writer.sync.allow(true);
      await writer.sync.flush();
      await writer.sync.stored();
    }
  }

  const stored = texts(server).join(" ");
  const context = `seed ${seed} ${trace.join(" ")} stored: ${stored}`;
  for (const word of words) assert.ok(stored.includes(word), `lost ${word} ${context}`);
  for (const { device } of devices) assert.equal(device.disk, null, context);
}

test("no typed word is lost across restarts, refusals, lost answers and another writer, in any order", async () => {
  for (let seed = 1; seed <= 400; seed++) await restarts(seed);
});
