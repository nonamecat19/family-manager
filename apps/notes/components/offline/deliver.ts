import type { Block } from "@fm/sdk/notes/v1/notes_pb";

import type { QueuedNote } from "./captures.ts";

export interface CaptureRequest {
  notebookId: string;
  title: string;
  blocks: Block[];
  clientId: string;
}

export type CreateCapture = (request: CaptureRequest) => Promise<{ note?: { id: string } }>;

export async function deliverCapture(
  item: QueuedNote,
  create: CreateCapture,
  refusalOf: (error: unknown) => string | null,
  created: Map<string, string>,
): Promise<string | null> {
  let id: string;
  try {
    const { note } = await create({
      notebookId: item.notebookId,
      title: item.title,
      blocks: item.blocks,
      clientId: item.clientId,
    });
    id = note?.id ?? "";
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal === null) throw error;
    return refusal;
  }
  if (id === "") throw new Error("the server answered without the new note");
  created.set(item.clientId, id);
  return null;
}
