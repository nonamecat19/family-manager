import type { Block } from "@fm/sdk/notes/v1/notes_pb";

export type ConflictAnswer = "this" | "other" | "both";

export interface Resolved {
  blocks: Block[];
  title?: string;
}

export function isConflictCopy(block: Block): boolean {
  return block.conflictOfTitle || block.conflictOfBlockId !== "";
}

function unmarked(block: Block, id: string): Block {
  return {
    ...block,
    id,
    revision: 0,
    conflictOfBlockId: "",
    conflictAuthorUserId: "",
    conflictOfTitle: false,
  };
}

export function resolveConflict(
  blocks: readonly Block[],
  index: number,
  answer: ConflictAnswer,
  newId: () => string,
): Resolved {
  const copy = blocks[index];
  if (!copy || !isConflictCopy(copy)) return { blocks: [...blocks] };
  const without = blocks.filter((_, at) => at !== index);
  const kept = [...blocks];
  kept[index] = unmarked(copy, newId());
  if (answer === "other") return { blocks: without };
  if (answer === "both") return { blocks: kept };
  if (copy.conflictOfTitle) {
    return copy.text.trim() === "" ? { blocks: kept } : { blocks: without, title: copy.text };
  }
  if (!without.some((block) => block.id === copy.conflictOfBlockId)) return { blocks: kept };
  return {
    blocks: without.map((block) =>
      block.id === copy.conflictOfBlockId
        ? {
            ...block,
            type: copy.type,
            text: copy.text,
            level: copy.level,
            checked: copy.checked,
            imageUrl: copy.imageUrl,
            language: copy.language,
            formatting: copy.formatting,
          }
        : block,
    ),
  };
}
