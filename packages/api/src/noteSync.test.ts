import assert from "node:assert/strict";
import { test } from "node:test";

import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { BlockSchema, type Block, type NoteOp } from "@fm/sdk/notes/v1/notes_pb";

import { diffNote } from "./noteOps.ts";
import { NoteServer } from "./noteServer.testkit.ts";
import {
  NoteSync,
  TYPING_HOLD_MS,
  acquireNoteSync,
  disposeNoteSyncs,
  releaseNoteSync,
} from "./noteSync.ts";

type Outcome = "ok" | "lost" | "dropped";

class Client {
  readonly sync: NoteSync;
  readonly batches: NoteOp[][] = [];
  clock = 0;
  private ids = 0;
  private waiting: ((outcome: Outcome) => void) | null = null;
  readonly name: string;
  readonly server: NoteServer;

  constructor(name: string, server: NoteServer) {
    this.name = name;
    this.server = server;
    this.sync = new NoteSync(server.note(), {
      nextId: () => `${name}-${++this.ids}`,
      now: () => this.clock,
      setTimer: () => 1,
      clearTimer: () => {},
      send: (ops) => {
        this.batches.push(ops);
        return new Promise((resolve, reject) => {
          this.waiting = (outcome) => {
            this.waiting = null;
            if (outcome === "dropped") return reject(new ConnectError("offline", Code.Unavailable));
            let response;
            try {
              response = server.apply(ops, name);
            } catch (error) {
              return reject(error);
            }
            if (outcome === "lost") return reject(new ConnectError("offline", Code.Unavailable));
            resolve(response);
          };
        });
      },
    });
  }

  get inFlight(): boolean {
    return this.waiting !== null;
  }

  async send(): Promise<void> {
    void this.sync.flush();
    await Promise.resolve();
  }

  async deliver(outcome: Outcome = "ok"): Promise<void> {
    const waiting = this.waiting;
    if (!waiting) return;
    const done = this.sync.flush();
    waiting(outcome);
    await done;
  }

  async save(): Promise<void> {
    await this.send();
    await this.deliver();
  }

  poll(): void {
    this.sync.receive(this.server.note());
  }

  get blocks(): Block[] {
    return this.sync.view().blocks;
  }

  texts(): string[] {
    return this.blocks.map((block) => block.text);
  }

  write(index: number, text: string): void {
    this.sync.setBlocks(this.blocks.map((block, at) => (at === index ? { ...block, text } : block)));
  }

  focusAt(index: number): void {
    this.sync.focus(this.blocks[index]?.id ?? null);
  }

  insert(index: number, text: string): void {
    const next = [...this.blocks];
    next.splice(index, 0, create(BlockSchema, { id: `${this.name}-b${++this.ids}`, type: 1, text }));
    this.sync.setBlocks(next);
  }

  remove(index: number): void {
    this.sync.setBlocks(this.blocks.filter((_, at) => at !== index));
  }

  move(from: number, to: number): void {
    const next = [...this.blocks];
    const [moving] = next.splice(from, 1);
    if (moving) next.splice(to, 0, moving);
    this.sync.setBlocks(next);
  }

  tick(index: number): void {
    this.sync.setBlocks(
      this.blocks.map((block, at) => (at === index ? { ...block, checked: !block.checked } : block)),
    );
  }
}

function serverTexts(server: NoteServer): string[] {
  return server.blocks.map((block) => block.text);
}

test("an unchanged draft produces no operations", () => {
  const server = new NoteServer("Trip", ["one", "two"]);
  let next = 0;
  assert.deepEqual(diffNote(server.note(), server.note(), () => `${++next}`), []);
});

test("edits, inserts, moves and deletes reach the server as the draft shows them", async () => {
  const server = new NoteServer("Trip", ["a", "b", "c", "d"]);
  const client = new Client("ann", server);
  client.move(3, 0);
  client.insert(2, "new");
  client.write(1, "a!");
  client.remove(3);
  client.sync.setTitle("Trip to Lviv ");
  await client.save();

  assert.deepEqual(serverTexts(server), ["d", "a!", "new", "c"]);
  assert.equal(server.title, "Trip to Lviv");
  assert.equal(client.sync.view().title, "Trip to Lviv ");
  assert.deepEqual(client.texts(), serverTexts(server));
  assert.equal(client.sync.view().state, "saved");
  assert.equal(client.sync.pending, false);
});

test("an emptied title is not sent and the stored one stays", async () => {
  const server = new NoteServer("Trip", ["a"]);
  const client = new Client("ann", server);
  client.sync.setTitle("");
  assert.equal(client.sync.pending, false);
  await client.save();
  assert.equal(server.title, "Trip");
});

test("two people editing different blocks merge without a copy", async () => {
  const server = new NoteServer("n", ["a", "b"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.write(0, "a ann");
  bob.write(1, "b bob");
  await ann.save();
  await bob.save();
  ann.poll();
  assert.deepEqual(serverTexts(server), ["a ann", "b bob"]);
  assert.deepEqual(ann.texts(), ["a ann", "b bob"]);
  assert.deepEqual(bob.texts(), ["a ann", "b bob"]);
});

test("two people editing one block keep both, and the writer stays in their own text", async () => {
  const server = new NoteServer("n", ["milk"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.focusAt(0);
  const key = bob.sync.view().focusKey;
  ann.write(0, "milk and eggs");
  bob.write(0, "milk and bread");
  await ann.save();
  await bob.save();

  assert.deepEqual(serverTexts(server), ["milk and eggs", "milk and bread"]);
  assert.deepEqual(bob.texts(), serverTexts(server));
  assert.equal(bob.sync.view().focusKey, key);
  assert.equal(bob.sync.keyOf(bob.blocks[1]?.id ?? ""), key);
  assert.notEqual(bob.sync.keyOf(bob.blocks[0]?.id ?? ""), key);
  assert.equal(bob.blocks[1]?.conflictOfBlockId, bob.blocks[0]?.id);
});

test("text typed while a save that conflicts is in flight lands in the copy", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.write(0, "x ann");
  await ann.save();

  bob.focusAt(0);
  bob.write(0, "x bob");
  await bob.send();
  bob.write(0, "x bob more");
  await bob.deliver();
  assert.deepEqual(bob.texts(), ["x ann", "x bob more"]);
  await bob.save();
  assert.deepEqual(serverTexts(server), ["x ann", "x bob more"]);
});

test("a remote change does not replace the block being typed, and later typing keeps both", async () => {
  const server = new NoteServer("n", ["x", "y"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.focusAt(0);
  bob.write(0, "x bob");
  await bob.save();
  ann.poll();
  ann.write(0, "x ann");
  await ann.save();

  bob.poll();
  assert.deepEqual(bob.texts(), ["x bob", "y"]);
  bob.write(0, "x bob again");
  await bob.save();
  assert.deepEqual(serverTexts(server), ["x ann", "x bob again", "y"]);
  assert.deepEqual(bob.texts(), serverTexts(server));
});

test("the held block catches up once the writer leaves it", async () => {
  const server = new NoteServer("n", ["x", "y"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.focusAt(0);
  bob.write(0, "x bob");
  await bob.save();
  ann.poll();
  ann.write(0, "x ann");
  await ann.save();
  bob.poll();
  assert.equal(bob.texts()[0], "x bob");
  bob.focusAt(1);
  assert.equal(bob.texts()[0], "x ann");
  assert.equal(bob.sync.pending, false);
});

test("the held block catches up on the next poll after typing has paused", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.focusAt(0);
  bob.write(0, "x bob");
  await bob.save();
  ann.poll();
  ann.write(0, "x ann");
  await ann.save();
  bob.poll();
  bob.clock += TYPING_HOLD_MS + 1;
  bob.poll();
  assert.equal(bob.texts()[0], "x ann");
});

test("remote inserts above leave the focused block's identity alone", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.focusAt(0);
  const key = bob.sync.view().focusKey;
  ann.insert(0, "above");
  await ann.save();
  bob.poll();
  assert.deepEqual(bob.texts(), ["above", "x"]);
  assert.equal(bob.sync.view().focusKey, key);
});

test("an edit beats a delete from either side", async () => {
  const server = new NoteServer("n", ["x", "y"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.remove(0);
  await ann.save();
  bob.write(0, "x edited");
  await bob.save();
  assert.deepEqual(serverTexts(server), ["x edited", "y"]);

  ann.poll();
  ann.write(1, "y edited");
  await ann.save();
  bob.remove(1);
  await bob.save();
  assert.deepEqual(serverTexts(server), ["x edited", "y edited"]);
  assert.deepEqual(bob.texts(), serverTexts(server));
});

test("ticking never conflicts", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.tick(0);
  bob.write(0, "x bob");
  await ann.save();
  await bob.save();
  assert.deepEqual(serverTexts(server), ["x bob"]);
  assert.equal(server.blocks[0]?.checked, true);
  assert.equal(bob.blocks[0]?.checked, true);
});

test("a title changed by two people keeps both", async () => {
  const server = new NoteServer("Plan", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.sync.setTitle("Plan A");
  bob.sync.setTitle("Plan B");
  await ann.save();
  await bob.send();
  bob.sync.setTitle("Plan B2");
  await bob.deliver();
  assert.equal(bob.sync.view().title, "Plan A");
  assert.equal(bob.texts()[0], "Plan B2");
  assert.equal(bob.sync.view().jump, null);
  await bob.save();
  assert.equal(server.title, "Plan A");
  assert.deepEqual(serverTexts(server), ["Plan B2", "x"]);
});

test("a writer still in a copied title follows their own text", async () => {
  const server = new NoteServer("Plan", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.sync.setTitle("Plan A");
  bob.sync.focus("");
  bob.sync.setTitle("Plan B");
  await ann.save();
  await bob.save();
  assert.equal(bob.sync.view().jump?.key, bob.sync.keyOf(bob.blocks[0]?.id ?? ""));
  assert.equal(bob.sync.view().focusKey, bob.sync.view().jump?.key);
  assert.equal(bob.texts()[0], "Plan B");
});

test("a title that is too long does not hold back the rest of the note", async () => {
  const server = new NoteServer("Plan", ["x"]);
  const ann = new Client("ann", server);
  ann.sync.setTitle("a".repeat(256));
  ann.write(0, "typed");
  await ann.save();
  assert.deepEqual(serverTexts(server), ["typed"]);
  assert.equal(server.title, "Plan");
  assert.equal(ann.sync.view().state, "error");
  assert.equal(ann.sync.pending, true);
  ann.sync.setTitle("short");
  await ann.save();
  assert.equal(server.title, "short");
  assert.equal(ann.sync.pending, false);
});

test("draining also sends what was typed while a save was in flight", async () => {
  const server = new NoteServer("Plan", ["x"]);
  const ann = new Client("ann", server);
  ann.write(0, "first");
  await ann.send();
  ann.write(0, "first second");
  const drained = ann.sync.drain();
  await ann.deliver();
  while (ann.inFlight === false) await Promise.resolve();
  await ann.deliver();
  await drained;
  assert.deepEqual(serverTexts(server), ["first second"]);
  assert.equal(ann.sync.pending, false);
});

test("draining rejects while the typed text has not reached the server", async () => {
  const server = new NoteServer("Plan", ["x"]);
  const ann = new Client("ann", server);
  ann.write(0, "typed");
  const failed = assert.rejects(ann.sync.drain());
  await Promise.resolve();
  await ann.deliver("dropped");
  await failed;
  assert.equal(ann.sync.pending, true);

  const retried = ann.sync.drain();
  await Promise.resolve();
  await ann.deliver();
  await retried;
  assert.deepEqual(serverTexts(server), ["typed"]);

  ann.sync.setTitle("a".repeat(256));
  await assert.rejects(ann.sync.drain());
});

test("edits queued while offline go in one batch and make one copy per block", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.write(0, "x ann");
  await ann.save();

  bob.write(0, "x b");
  await bob.send();
  await bob.deliver("dropped");
  assert.equal(bob.sync.view().state, "error");
  bob.write(0, "x bo");
  await bob.send();
  await bob.deliver("dropped");
  bob.write(0, "x bob");
  await bob.save();

  assert.equal(bob.batches.at(-1)?.length, 3);
  assert.deepEqual(serverTexts(server), ["x ann", "x bob"]);
  assert.deepEqual(bob.texts(), serverTexts(server));
});

test("a lost response is replayed with the same ids and changes nothing twice", async () => {
  const server = new NoteServer("n", ["x"]);
  const bob = new Client("bob", server);
  bob.insert(1, "added");
  await bob.send();
  await bob.deliver("lost");
  bob.write(1, "added more");
  await bob.save();
  assert.deepEqual(serverTexts(server), ["x", "added more"]);
  assert.equal(bob.batches[1]?.[0]?.opId, bob.batches[0]?.[0]?.opId);
});

test("a lost response followed by someone else's edit keeps both", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.write(0, "x bob");
  await bob.send();
  await bob.deliver("lost");
  ann.poll();
  ann.write(0, "x bob ann");
  await ann.save();
  bob.write(0, "x bob again");
  await bob.save();
  assert.deepEqual(serverTexts(server).sort(), ["x bob again", "x bob ann"]);
});

test("a replayed title copy that someone else has since edited is not overwritten", async () => {
  const server = new NoteServer("Plan", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  ann.sync.setTitle("Plan A");
  await ann.save();
  bob.sync.setTitle("Plan B");
  await bob.send();
  await bob.deliver("lost");
  ann.poll();
  ann.write(0, "Plan B and ann");
  await ann.save();
  bob.sync.setTitle("Plan B more");
  await bob.save();
  await bob.save();

  const stored = serverTexts(server);
  assert.ok(stored.includes("Plan B and ann"), stored.join("|"));
  assert.ok(stored.includes("Plan B more"), stored.join("|"));
  assert.equal(server.title, "Plan A");
});

test("a rejected batch is rebuilt from the draft without losing text", async () => {
  const server = new NoteServer("n", ["x"]);
  let reject = true;
  let ids = 0;
  const sync = new NoteSync(server.note(), {
    nextId: () => `r${++ids}`,
    setTimer: () => 1,
    clearTimer: () => {},
    send: async (ops) => {
      if (reject) throw new ConnectError("too long", Code.InvalidArgument);
      return server.apply(ops);
    },
  });
  sync.setBlocks(sync.view().blocks.map((block) => ({ ...block, text: "typed" })));
  await sync.flush();
  assert.equal(sync.view().state, "error");
  assert.equal(sync.view().blocks[0]?.text, "typed");
  assert.equal(sync.pending, true);
  reject = false;
  await sync.flush();
  assert.deepEqual(serverTexts(server), ["typed"]);
});

test("an empty note shows one line and sends nothing until it is written in", async () => {
  const server = new NoteServer("n");
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  assert.equal(ann.blocks.length, 1);
  assert.equal(ann.sync.pending, false);
  const id = ann.blocks[0]?.id;
  ann.sync.setTitle("renamed");
  await ann.save();
  assert.equal(server.blocks.length, 0);
  assert.equal(ann.blocks[0]?.id, id);

  bob.poll();
  bob.insert(0, "from bob");
  bob.remove(1);
  await bob.save();
  ann.poll();
  assert.deepEqual(ann.texts(), ["from bob"]);
});

test("a line that left the device is never reused as the empty note's line", async () => {
  const server = new NoteServer("n", ["x"]);
  const ann = new Client("ann", server);
  const bob = new Client("bob", server);
  bob.remove(0);
  bob.write(0, "first");
  await bob.send();
  await bob.deliver("lost");
  ann.poll();
  ann.write(ann.texts().indexOf("first"), "first and ann");
  await ann.save();
  bob.remove(0);
  await bob.save();
  await bob.save();
  assert.ok(serverTexts(server).includes("first and ann"), serverTexts(server).join("|"));
  assert.ok(bob.texts().includes("first and ann"), bob.texts().join("|"));
});

test("a released session keeps unsaved text until it reaches the server", async () => {
  const server = new NoteServer("n", ["x"]);
  const owner = {};
  let online = false;
  let ids = 0;
  const make = () =>
    new NoteSync(server.note(), {
      nextId: () => `q${++ids}`,
      setTimer: () => 1,
      clearTimer: () => {},
      send: async (ops) => {
        if (!online) throw new ConnectError("offline", Code.Unavailable);
        return server.apply(ops);
      },
    });
  const first = acquireNoteSync(owner, "1", make);
  first.setBlocks(first.view().blocks.map((block) => ({ ...block, text: "kept" })));
  releaseNoteSync(owner, "1");
  await first.flush();

  const again = acquireNoteSync(owner, "1", make);
  assert.equal(again, first);
  assert.equal(again.view().blocks[0]?.text, "kept");
  online = true;
  releaseNoteSync(owner, "1");
  await again.flush();
  assert.deepEqual(serverTexts(server), ["kept"]);
  assert.notEqual(acquireNoteSync(owner, "1", make), first);
  disposeNoteSyncs(owner);
});

function random(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
}

async function chaos(seed: number, names: string[], deletes: boolean): Promise<void> {
  const pick = random(seed);
  const server = new NoteServer("T", ["a0.", "b0."]);
  const clients = names.map((name) => new Client(name, server));
  const words = ["a0.", "b0."];
  const dropped = new Set<string>();
  const trace: string[] = [];
  let word = 0;

  for (let step = 0; step < 70; step++) {
    const client = clients[pick(clients.length)];
    assert.ok(client);
    const at = pick(client.blocks.length);
    const action = pick(deletes ? 12 : 11);
    const fresh = `w${++word}.`;
    trace.push(`${client.name}:${action}:${at}`);
    if (action === 0 || action === 1) {
      client.focusAt(at);
      const target = client.blocks[at];
      if (target) {
        client.write(at, `${target.text} ${fresh}`);
        words.push(fresh);
      }
    } else if (action === 2) {
      client.insert(at, fresh);
      words.push(fresh);
    } else if (action === 3) {
      client.move(at, pick(client.blocks.length));
    } else if (action === 4) {
      client.tick(at);
    } else if (action === 5 && client.sync.view().title.length < 200) {
      client.sync.focus("");
      client.sync.setTitle(`${client.sync.view().title} ${fresh}`);
      words.push(fresh);
    } else if (action === 6) {
      if (!client.inFlight) await client.send();
    } else if (action === 7 || action === 8) {
      const roll = pick(6);
      await client.deliver(roll === 0 ? "lost" : roll === 1 ? "dropped" : "ok");
    } else if (action === 9) {
      client.poll();
    } else if (action === 10) {
      client.clock += pick(2) === 0 ? TYPING_HOLD_MS + 1 : 100;
      client.focusAt(at);
    } else if (action === 11) {
      for (const seen of client.blocks[at]?.text.split(" ") ?? []) dropped.add(seen);
      client.remove(at);
    }
  }

  for (const client of clients) await client.deliver();
  for (let round = 0; round < 6; round++) {
    for (const client of clients) {
      client.sync.focus(null);
      await client.save();
      client.poll();
    }
  }

  const stored = [server.title, ...serverTexts(server)].join(" ");
  const context = `seed ${seed} ${trace.join(" ")} stored: ${stored}`;
  for (const expected of words) {
    if (!dropped.has(expected)) assert.ok(stored.includes(expected), `lost ${expected} ${context}`);
  }
  for (const client of clients) {
    assert.equal(client.sync.pending, false, context);
    const shown = server.blocks.length === 0 ? [""] : serverTexts(server);
    assert.deepEqual(client.texts(), shown, context);
    assert.equal(client.sync.view().title.trim(), server.title, context);
  }
}

const SEEDS = 800;

test("two writers never lose a word, whatever the order of saves, polls and failures", async () => {
  for (let seed = 1; seed <= SEEDS; seed++) await chaos(seed, ["ann", "bob"], false);
});

test("three writers never lose a word", async () => {
  for (let seed = 1; seed <= SEEDS; seed++) await chaos(seed, ["ann", "bob", "eve"], false);
});

test("with deletions, only words the deleting person could see ever disappear", async () => {
  for (let seed = 1; seed <= SEEDS; seed++) await chaos(seed, ["ann", "bob"], true);
});
