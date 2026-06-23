import { fromJsonString, toJsonString } from "@bufbuild/protobuf";
import { decodePendingEdit, encodePendingEdit, ownPlainText } from "@fm/api/journal";
import { NoteSchema, NotebookSchema } from "@fm/sdk/notes/v1/notes_pb";

import type { SessionCodec } from "./session.ts";

const options = { ignoreUnknownFields: true };

export const sessionCodec: SessionCodec = {
  encodeEdit: encodePendingEdit,
  decodeEdit: decodePendingEdit,
  ownText: ownPlainText,
  encodeNote: (note) => toJsonString(NoteSchema, note),
  decodeNote: (data) => fromJsonString(NoteSchema, data, options),
  encodeNotebook: (notebook) => toJsonString(NotebookSchema, notebook),
  decodeNotebook: (data) => fromJsonString(NotebookSchema, data, options),
};
