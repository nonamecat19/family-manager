import { Code, ConnectError } from "@connectrpc/connect";
import { create } from "@bufbuild/protobuf";
import {
  BlockSchema,
  NoteConflictKind,
  NoteConflictSchema,
  type Block,
  type NoteConflict,
  type NoteOp,
} from "@fm/sdk/notes/v1/notes_pb";

import { sameContent, type NoteSnapshot } from "./noteOps.ts";

interface Applied {
  blockId: string;
  baseBefore: number | null;
  revisionAfter: number | null;
  kind: NoteConflictKind;
  newBlockId: string;
}

interface Chain {
  acceptedBase: number | null;
  revision: number;
}

interface Copy {
  base: number;
  blockId: string;
  revision: number;
}

const NOTHING: Applied = {
  blockId: "",
  baseBefore: null,
  revisionAfter: null,
  kind: NoteConflictKind.UNSPECIFIED,
  newBlockId: "",
};

function sameText(left: Block, right: Block): boolean {
  return left.text === right.text && left.imageUrl === right.imageUrl;
}

function content(block: Block, extra: Partial<Block> = {}): Block {
  return {
    ...create(BlockSchema, {
      id: block.id,
      type: block.type,
      text: block.text,
      checked: block.checked,
      level: block.level,
      imageUrl: block.imageUrl,
      language: block.language,
    }),
    ...extra,
  };
}

function validate(ops: readonly NoteOp[]): void {
  const refuse = (why: string) => {
    throw new ConnectError(why, Code.InvalidArgument);
  };
  if (ops.length > 500) refuse("too many operations");
  const ids = new Set<string>();
  for (const { opId, op } of ops) {
    if (opId.trim() === "" || opId.length > 100 || ids.has(opId)) refuse("bad op_id");
    ids.add(opId);
    if (op.case !== "setTitle") continue;
    const length = [...op.value.title.trim()].length;
    if (length === 0 || length > 255) refuse("bad title");
  }
}

export class NoteServer {
  title: string;
  titleRevision = 0;
  version = 1n;
  blocks: Block[] = [];
  private sequence = 0;
  private ids = 0;
  private readonly remembered = new Map<string, Applied>();
  private readonly tombstones = new Map<string, string>();

  constructor(title: string, texts: string[] = []) {
    this.title = title;
    this.blocks = texts.map((text, index) =>
      create(BlockSchema, { id: `l${index + 1}`, type: 1, text, revision: ++this.sequence }),
    );
  }

  note(): NoteSnapshot & { version: bigint } {
    return {
      title: this.title,
      titleRevision: this.titleRevision,
      version: this.version,
      blocks: this.blocks.map((block) => ({ ...block })),
    };
  }

  apply(ops: readonly NoteOp[], author = "u1"): { note: NoteSnapshot & { version: bigint }; conflicts: NoteConflict[] } {
    validate(ops);
    const before = JSON.stringify([this.title, this.blocks.map((block) => [block.id, block.type, block.text, block.checked])]);
    const chains = new Map<string, Chain>();
    const copies = new Map<string, Copy>();
    const renames = new Map<string, string>();
    const fresh = new Map<string, Applied>();
    const conflicts: NoteConflict[] = [];

    const current = (id: string) => renames.get(id) ?? id;
    const indexOf = (id: string) => this.blocks.findIndex((block) => block.id === id);
    const newId = () => `s-${++this.ids}`;

    const seen = (key: string, base: number, revision: number) => {
      if (base === revision) return true;
      const chain = chains.get(key);
      return !!chain && chain.revision === revision && (chain.acceptedBase === null || chain.acceptedBase === base);
    };
    const chain = (key: string, base: number, previous: number, revision: number) => {
      const earlier = chains.get(key);
      const accepted = earlier && earlier.revision === previous ? earlier.acceptedBase : base;
      chains.set(key, { acceptedBase: accepted, revision });
      return accepted;
    };
    const positionAfter = (anchor: string, fallback: number) => {
      const visited = new Set<string>();
      let cursor = anchor;
      while (cursor !== "") {
        const at = indexOf(cursor);
        if (at >= 0) return at + 1;
        const next = this.tombstones.get(cursor);
        if (next === undefined || visited.has(cursor)) return fallback;
        visited.add(cursor);
        cursor = next;
      }
      return 0;
    };
    const insertAt = (at: number, block: Block) => {
      this.blocks.splice(at, 0, block);
      this.tombstones.delete(block.id);
    };

    const keepBoth = (key: string, base: number, incoming: Block, position: number, kind: NoteConflictKind): Applied => {
      const earlier = copies.get(key);
      const at = earlier && earlier.base === base ? indexOf(earlier.blockId) : -1;
      let id: string;
      let revision: number;
      const existing = this.blocks[at];
      if (existing && earlier && existing.revision === earlier.revision) {
        id = existing.id;
        revision = existing.revision;
        if (!sameContent(existing, incoming)) {
          revision = ++this.sequence;
          this.blocks[at] = { ...incoming, id, checked: existing.checked, revision };
        }
      } else {
        const same = this.blocks.find(
          (block) =>
            block.conflictOfBlockId === incoming.conflictOfBlockId &&
            block.conflictOfTitle === incoming.conflictOfTitle &&
            block.conflictAuthorUserId === author &&
            sameText(block, incoming),
        );
        if (same) {
          id = same.id;
          revision = same.revision;
        } else {
          id = newId();
          revision = ++this.sequence;
          insertAt(position, { ...incoming, id, revision });
        }
      }
      copies.set(key, { base, blockId: id, revision });
      return { blockId: key, baseBefore: base, revisionAfter: revision, kind, newBlockId: id };
    };

    const replayed = (op: NoteOp, applied: Applied) => {
      if (applied.kind === NoteConflictKind.BLOCK_RENAMED && applied.blockId !== "") {
        renames.set(applied.blockId, applied.newBlockId);
      }
      if (applied.revisionAfter === null) return;
      const key = op.op.case === "setTitle" ? "" : current(applied.blockId);
      if (applied.kind === NoteConflictKind.BLOCK_COPIED || applied.kind === NoteConflictKind.TITLE_COPIED) {
        const copy = this.blocks[indexOf(applied.newBlockId)];
        if (copy && copy.revision === applied.revisionAfter && applied.baseBefore !== null) {
          copies.set(key, { base: applied.baseBefore, blockId: applied.newBlockId, revision: applied.revisionAfter });
        }
        return;
      }
      const at = key === "" ? -1 : indexOf(key);
      if (key !== "" && at < 0) return;
      const revision = key === "" ? this.titleRevision : (this.blocks[at]?.revision ?? 0);
      if (revision === applied.revisionAfter) chains.set(key, { acceptedBase: applied.baseBefore, revision });
    };

    const run = (op: NoteOp): Applied => {
      const body = op.op;
      if (body.case === "setTitle") {
        const { title, baseRevision } = body.value;
        if (this.title === title) return NOTHING;
        const revision = this.titleRevision;
        if (seen("", baseRevision, revision)) {
          this.title = title;
          this.titleRevision = ++this.sequence;
          const accepted = chain("", baseRevision, revision, this.titleRevision);
          return { ...NOTHING, baseBefore: accepted, revisionAfter: this.titleRevision };
        }
        const copy = create(BlockSchema, { type: 1, text: title, conflictOfTitle: true, conflictAuthorUserId: author });
        return keepBoth("", baseRevision, copy, 0, NoteConflictKind.TITLE_COPIED);
      }
      if (body.case === "insertBlock") {
        const block = body.value.block;
        if (!block) throw new Error("block required");
        const requested = block.id;
        let id = requested;
        const existing = this.blocks[id === "" ? -1 : indexOf(id)];
        if (existing && sameContent(existing, block)) return NOTHING;
        const renamed = id === "" || !!existing;
        if (renamed) id = newId();
        const position = positionAfter(current(body.value.afterBlockId), this.blocks.length);
        if (renamed && requested !== "") renames.set(requested, id);
        const revision = ++this.sequence;
        insertAt(position, content(block, { id, revision }));
        chains.set(id, { acceptedBase: null, revision });
        return renamed
          ? { blockId: requested, baseBefore: null, revisionAfter: revision, kind: NoteConflictKind.BLOCK_RENAMED, newBlockId: id }
          : { ...NOTHING, blockId: id, revisionAfter: revision };
      }
      if (body.case === "updateBlock") {
        const block = body.value.block;
        if (!block) throw new Error("block required");
        const base = body.value.baseRevision;
        const id = current(block.id);
        const at = indexOf(id);
        const stored = this.blocks[at];
        if (!stored) {
          const revision = ++this.sequence;
          const anchor = this.tombstones.get(id);
          const position = anchor === undefined ? this.blocks.length : positionAfter(anchor, this.blocks.length);
          insertAt(position, content(block, { id, revision }));
          chains.set(id, { acceptedBase: base, revision });
          return { blockId: id, baseBefore: base, revisionAfter: revision, kind: NoteConflictKind.BLOCK_RESTORED, newBlockId: "" };
        }
        if (sameContent(stored, block)) return NOTHING;
        const isCurrent = seen(id, base, stored.revision);
        if (isCurrent || sameText(stored, block)) {
          const revision = ++this.sequence;
          this.blocks[at] = {
            ...stored,
            type: block.type,
            text: block.text,
            level: block.level,
            imageUrl: block.imageUrl,
            language: block.language,
            revision,
          };
          if (!isCurrent) return NOTHING;
          const accepted = chain(id, base, stored.revision, revision);
          return { ...NOTHING, blockId: id, baseBefore: accepted, revisionAfter: revision };
        }
        const copy = content(block, { id: "", conflictOfBlockId: id, conflictAuthorUserId: author });
        return keepBoth(id, base, copy, at + 1, NoteConflictKind.BLOCK_COPIED);
      }
      if (body.case === "setChecked") {
        const at = indexOf(current(body.value.blockId));
        const stored = this.blocks[at];
        if (stored) this.blocks[at] = { ...stored, checked: body.value.checked };
        return NOTHING;
      }
      if (body.case === "moveBlock") {
        const id = current(body.value.blockId);
        const anchor = current(body.value.afterBlockId);
        const at = indexOf(id);
        if (at < 0 || anchor === id) return NOTHING;
        const [moving] = this.blocks.splice(at, 1);
        if (moving) this.blocks.splice(positionAfter(anchor, this.blocks.length), 0, moving);
        return NOTHING;
      }
      if (body.case === "deleteBlock") {
        const id = current(body.value.blockId);
        const at = indexOf(id);
        const stored = this.blocks[at];
        if (!stored) return NOTHING;
        if (!seen(id, body.value.baseRevision, stored.revision)) {
          return { ...NOTHING, blockId: id, kind: NoteConflictKind.DELETE_IGNORED };
        }
        this.blocks.splice(at, 1);
        this.tombstones.set(id, at === 0 ? "" : (this.blocks[at - 1]?.id ?? ""));
        chains.delete(id);
        const present = new Set(this.blocks.map((block) => block.id));
        this.blocks = this.blocks.map((block) =>
          block.conflictOfBlockId === "" || present.has(block.conflictOfBlockId)
            ? block
            : { ...block, conflictOfBlockId: "", conflictAuthorUserId: "" },
        );
        return NOTHING;
      }
      throw new Error("an operation is required");
    };

    for (const op of ops) {
      let applied = this.remembered.get(op.opId) ?? fresh.get(op.opId);
      if (applied) {
        replayed(op, applied);
      } else {
        applied = run(op);
        fresh.set(op.opId, applied);
      }
      if (applied.kind !== NoteConflictKind.UNSPECIFIED) {
        conflicts.push(
          create(NoteConflictSchema, {
            opId: op.opId,
            kind: applied.kind,
            blockId: applied.blockId,
            newBlockId: applied.newBlockId,
          }),
        );
      }
    }
    for (const [id, applied] of fresh) this.remembered.set(id, applied);
    const after = JSON.stringify([this.title, this.blocks.map((block) => [block.id, block.type, block.text, block.checked])]);
    if (after !== before) this.version += 1n;
    return { note: this.note(), conflicts };
  }
}
