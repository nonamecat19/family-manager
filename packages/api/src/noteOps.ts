import { create, type MessageInitShape } from "@bufbuild/protobuf";
import {
  BlockSchema,
  NoteConflictKind,
  NoteOpSchema,
  type Block,
  type Note,
  type NoteConflict,
  type NoteOp,
} from "@fm/sdk/notes/v1/notes_pb";

export const TITLE_FIELD = "";
export const TITLE_LIMIT = 255;

export function createdNote(response: { note?: Note }): Note {
  const note = response.note;
  if (!note || note.id === "") throw new Error("the server answered without the new note");
  return note;
}

export function titleFits(title: string): boolean {
  return [...title.trim()].length <= TITLE_LIMIT;
}

export interface NoteSnapshot {
  title: string;
  titleRevision: number;
  blocks: Block[];
}

export interface MergedNote {
  base: NoteSnapshot;
  draft: NoteSnapshot;
}

export interface SettledNote extends MergedNote {
  moved: [string, string][];
  titleCopy: string | null;
}

export function snapshotOf(note: NoteSnapshot): NoteSnapshot {
  return { title: note.title, titleRevision: note.titleRevision, blocks: [...note.blocks] };
}

export function sameMarks(left: Block, right: Block): boolean {
  const ours = left.formatting?.marks ?? [];
  const theirs = right.formatting?.marks ?? [];
  return (
    ours.length === theirs.length &&
    ours.every((mark, index) => {
      const other = theirs[index];
      return other !== undefined && mark.type === other.type && mark.start === other.start && mark.end === other.end && mark.url === other.url;
    })
  );
}

export function sameContent(left: Block, right: Block): boolean {
  return (
    left.type === right.type &&
    left.text === right.text &&
    left.level === right.level &&
    left.imageUrl === right.imageUrl &&
    left.language === right.language &&
    sameMarks(left, right)
  );
}

function sameTitle(left: string, right: string): boolean {
  return left.trim() === right.trim();
}

function outgoing(block: Block): Block {
  return create(BlockSchema, {
    id: block.id,
    type: block.type,
    text: block.text,
    checked: block.checked,
    level: block.level,
    imageUrl: block.imageUrl,
    language: block.language,
    formatting: block.formatting,
  });
}

function stableIds(base: readonly Block[], draft: readonly Block[]): Set<string> {
  const position = new Map(base.map((block, index) => [block.id, index]));
  const common = draft.filter((block) => position.has(block.id));
  const tails: number[] = [];
  const previous: number[] = [];
  common.forEach((block, index) => {
    const at = position.get(block.id) ?? 0;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((position.get(common[tails[middle] ?? 0]?.id ?? "") ?? 0) < at) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? (tails[low - 1] ?? -1) : -1;
    tails[low] = index;
  });
  const stable = new Set<string>();
  let cursor = tails.length > 0 ? (tails[tails.length - 1] ?? -1) : -1;
  while (cursor >= 0) {
    const block = common[cursor];
    if (block) stable.add(block.id);
    cursor = previous[cursor] ?? -1;
  }
  return stable;
}

export function diffNote(base: NoteSnapshot, draft: NoteSnapshot, nextId: () => string): NoteOp[] {
  const ops: NoteOp[] = [];
  const push = (op: MessageInitShape<typeof NoteOpSchema>["op"]) =>
    ops.push(create(NoteOpSchema, { opId: nextId(), op }));

  const title = draft.title.trim();
  if (title !== "" && titleFits(title) && !sameTitle(base.title, title)) {
    push({ case: "setTitle", value: { title, baseRevision: base.titleRevision } });
  }

  const known = new Map(base.blocks.map((block) => [block.id, block]));
  const stable = stableIds(base.blocks, draft.blocks);
  let after = "";
  for (const block of draft.blocks) {
    const before = known.get(block.id);
    if (!before) {
      push({
        case: "insertBlock",
        value: { block: outgoing(block), afterBlockId: after },
      });
    } else {
      if (!stable.has(block.id)) {
        push({ case: "moveBlock", value: { blockId: block.id, afterBlockId: after } });
      }
      if (!sameContent(before, block)) {
        push({
          case: "updateBlock",
          value: { block: outgoing(block), baseRevision: before.revision },
        });
      }
      if (before.checked !== block.checked) {
        push({
          case: "setChecked",
          value: { blockId: block.id, checked: block.checked },
        });
      }
    }
    after = block.id;
  }

  const kept = new Set(draft.blocks.map((block) => block.id));
  for (const block of base.blocks) {
    if (kept.has(block.id)) continue;
    push({
      case: "deleteBlock",
      value: { blockId: block.id, baseRevision: block.revision },
    });
  }
  return ops;
}

function indexOfId(blocks: readonly Block[], id: string): number {
  return blocks.findIndex((block) => block.id === id);
}

function placeAfter(blocks: Block[], block: Block, after: string): void {
  if (after === "") {
    blocks.unshift(block);
    return;
  }
  const at = indexOfId(blocks, after);
  if (at < 0) blocks.push(block);
  else blocks.splice(at + 1, 0, block);
}

export function applyOps(base: NoteSnapshot, ops: readonly NoteOp[]): NoteSnapshot {
  const next = snapshotOf(base);
  const blocks = next.blocks;
  for (const { op } of ops) {
    if (op.case === "setTitle") {
      next.title = op.value.title;
    } else if (op.case === "insertBlock") {
      const block = op.value.block;
      if (!block) continue;
      const at = indexOfId(blocks, block.id);
      if (at >= 0) blocks[at] = block;
      else placeAfter(blocks, block, op.value.afterBlockId);
    } else if (op.case === "updateBlock") {
      const block = op.value.block;
      if (!block) continue;
      const at = indexOfId(blocks, block.id);
      const stored = blocks[at];
      if (!stored) {
        blocks.push(block);
        continue;
      }
      blocks[at] = {
        ...stored,
        type: block.type,
        text: block.text,
        level: block.level,
        imageUrl: block.imageUrl,
        language: block.language,
        formatting: block.formatting ?? (stored.text === block.text ? stored.formatting : undefined),
      };
    } else if (op.case === "setChecked") {
      const at = indexOfId(blocks, op.value.blockId);
      const stored = blocks[at];
      if (stored) blocks[at] = { ...stored, checked: op.value.checked };
    } else if (op.case === "moveBlock") {
      const at = indexOfId(blocks, op.value.blockId);
      if (at < 0 || op.value.afterBlockId === op.value.blockId) continue;
      const [moving] = blocks.splice(at, 1);
      if (moving) placeAfter(blocks, moving, op.value.afterBlockId);
    } else if (op.case === "deleteBlock") {
      const at = indexOfId(blocks, op.value.blockId);
      if (at >= 0) blocks.splice(at, 1);
    }
  }
  return next;
}

interface Pair {
  draft?: Block;
  base?: Block;
}

function mergeBlock(a: Block | undefined, d: Block | undefined, s: Block | undefined, held: boolean): Pair {
  if (a && d && s) {
    const local = !sameContent(a, d);
    const remote = !sameContent(a, s);
    const checked = d.checked !== a.checked ? d.checked : s.checked;
    const marks = {
      conflictOfBlockId: s.conflictOfBlockId,
      conflictAuthorUserId: s.conflictAuthorUserId,
      conflictOfTitle: s.conflictOfTitle,
    };
    const stale = { ...a, ...marks, checked: s.checked };
    if (!local && held && remote) return { draft: { ...d, ...marks, checked }, base: stale };
    if (!local) return { draft: { ...s, checked }, base: s };
    const draft = {
      ...d,
      ...marks,
      checked,
      formatting: d.text === s.text && sameMarks(a, d) ? s.formatting : d.formatting,
    };
    return { draft, base: !remote || sameContent(d, s) ? s : stale };
  }
  if (a && d) {
    const local = !sameContent(a, d) || a.checked !== d.checked;
    return local || held ? { draft: d, base: a } : {};
  }
  if (a && s) {
    return sameContent(a, s) ? { base: s } : { draft: s, base: s };
  }
  if (d && s) {
    return sameContent(d, s) ? { draft: s, base: s } : { draft: d, base: { ...s, revision: 0 } };
  }
  if (d) return { draft: d };
  if (s && !a) return { draft: s, base: s };
  return {};
}

function anchored(order: string[], source: readonly Block[], pending: ReadonlySet<string>): string[] {
  const result = [...order];
  source.forEach((block, index) => {
    if (!pending.has(block.id)) return;
    let at = 0;
    for (let before = index - 1; before >= 0; before--) {
      const found = result.indexOf(source[before]?.id ?? "");
      if (found >= 0) {
        at = found + 1;
        break;
      }
    }
    result.splice(at, 0, block.id);
  });
  return result;
}

export function mergeNote(
  ancestor: NoteSnapshot,
  local: NoteSnapshot,
  remote: NoteSnapshot,
  held: string | null = null,
): MergedNote {
  const a = new Map(ancestor.blocks.map((block) => [block.id, block]));
  const d = new Map(local.blocks.map((block) => [block.id, block]));
  const s = new Map(remote.blocks.map((block) => [block.id, block]));

  const pairs = new Map<string, Pair>();
  for (const id of new Set([...a.keys(), ...d.keys(), ...s.keys()])) {
    pairs.set(id, mergeBlock(a.get(id), d.get(id), s.get(id), held === id));
  }

  const stable = stableIds(ancestor.blocks, local.blocks);
  const positioned = new Set<string>();
  const orphaned = new Set<string>();
  for (const block of local.blocks) {
    if (!pairs.get(block.id)?.draft) continue;
    if (!s.has(block.id)) {
      positioned.add(block.id);
      if (a.has(block.id)) orphaned.add(block.id);
    } else if (a.has(block.id) && !stable.has(block.id)) {
      positioned.add(block.id);
    }
  }

  const serverOrder = remote.blocks.map((block) => block.id);
  const draftOrder = anchored(
    serverOrder.filter((id) => pairs.get(id)?.draft && !positioned.has(id)),
    local.blocks,
    positioned,
  );
  const baseOrder = anchored(
    serverOrder.filter((id) => pairs.get(id)?.base),
    local.blocks,
    orphaned,
  );

  const localTitle = !sameTitle(ancestor.title, local.title);
  const remoteTitle = !sameTitle(ancestor.title, remote.title);
  let draftTitle = local.title;
  let keepStaleTitle = false;
  if (!localTitle) {
    if (remoteTitle && held === TITLE_FIELD) keepStaleTitle = true;
    else if (remoteTitle) draftTitle = remote.title;
  } else {
    keepStaleTitle = remoteTitle && !sameTitle(local.title, remote.title);
  }

  return {
    base: {
      title: keepStaleTitle ? ancestor.title : remote.title,
      titleRevision: keepStaleTitle ? ancestor.titleRevision : remote.titleRevision,
      blocks: baseOrder.flatMap((id) => pairs.get(id)?.base ?? []),
    },
    draft: {
      title: draftTitle,
      titleRevision: remote.titleRevision,
      blocks: draftOrder.flatMap((id) => pairs.get(id)?.draft ?? []),
    },
  };
}

export function settleNote(
  base: NoteSnapshot,
  sent: readonly NoteOp[],
  local: NoteSnapshot,
  remote: NoteSnapshot,
  conflicts: readonly NoteConflict[],
  held: string | null = null,
): SettledNote {
  const ancestor = applyOps(base, sent);
  const draft = snapshotOf(local);
  const server = new Map(remote.blocks.map((block) => [block.id, block]));
  const moved: [string, string][] = [];
  const handled = new Set<string>();
  let holding = held;
  let titleCopy: string | null = null;

  for (const conflict of conflicts) {
    const from = conflict.blockId;
    const to = conflict.newBlockId;
    const key = `${conflict.kind}/${from}/${to}`;
    if (handled.has(key)) continue;
    handled.add(key);
    const copy = server.get(to);
    if (!copy || indexOfId(ancestor.blocks, to) >= 0) continue;

    if (conflict.kind === NoteConflictKind.TITLE_COPIED) {
      const typedSince = draft.title.trim() !== "" && !sameTitle(draft.title, ancestor.title);
      const asSent = {
        ...copy,
        text: ancestor.title,
        revision: sameTitle(copy.text, ancestor.title) ? copy.revision : 0,
      };
      ancestor.blocks.unshift(asSent);
      draft.blocks.unshift(typedSince ? { ...asSent, text: draft.title } : asSent);
      draft.title = remote.title;
      ancestor.title = remote.title;
      ancestor.titleRevision = remote.titleRevision;
      titleCopy = to;
      continue;
    }

    if (conflict.kind !== NoteConflictKind.BLOCK_COPIED && conflict.kind !== NoteConflictKind.BLOCK_RENAMED) continue;
    const at = indexOfId(ancestor.blocks, from);
    const mine = ancestor.blocks[at];
    if (!mine) continue;
    const marks = {
      id: to,
      revision: sameContent(copy, mine) ? copy.revision : 0,
      conflictOfBlockId: copy.conflictOfBlockId,
      conflictAuthorUserId: copy.conflictAuthorUserId,
      conflictOfTitle: copy.conflictOfTitle,
    };
    const theirs = server.get(from);
    ancestor.blocks.splice(at, 1, ...(theirs ? [theirs] : []), { ...mine, ...marks });

    const typing = indexOfId(draft.blocks, from);
    const latest = draft.blocks[typing];
    if (latest) {
      draft.blocks.splice(typing, 1, ...(theirs ? [theirs] : []), { ...latest, ...marks });
      moved.push([from, to]);
      if (holding === from) holding = to;
    } else if (theirs) {
      const before = ancestor.blocks[at - 1]?.id ?? "";
      placeAfter(draft.blocks, theirs, before);
    }
  }

  return { ...mergeNote(ancestor, draft, remote, holding), moved, titleCopy };
}
