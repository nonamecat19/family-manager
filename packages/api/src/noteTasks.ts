import type { Block } from "@fm/sdk/notes/v1/notes_pb";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { changeNote } from "./noteAccess.ts";
import { createNoteTask, linkedTaskIds, readTasks, tickNoteTask, type NoteTaskDraft } from "./noteTaskLink.ts";
import { useNoteHost } from "./provider.tsx";
import { queryKeys } from "./queryKeys.ts";
import { newRequestId } from "./requestId.ts";

export { linkedTaskState, taskTitleOf, type LinkedTaskState, type NoteTaskDraft } from "./noteTaskLink.ts";

export function useNoteTasks(blocks: readonly Block[], opts: { pollMs?: number } = {}) {
  const { tasks } = useNoteHost();
  const ids = linkedTaskIds(blocks);
  return useQuery({
    queryKey: queryKeys.tasksById(ids),
    queryFn: () => readTasks(tasks, ids),
    enabled: ids.length > 0,
    refetchInterval: opts.pollMs ?? false,
  });
}

export function useCreateNoteTask() {
  const host = useNoteHost();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: NoteTaskDraft) =>
      changeNote(host, draft.noteId, () =>
        createNoteTask(host, draft, Intl.DateTimeFormat().resolvedOptions().timeZone),
      ),
    onSettled: (_note, _error, draft) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.note(draft.noteId) }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}

export function useTickNoteTask() {
  const host = useNoteHost();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { noteId: string; blockId: string; taskId: string; done: boolean }) =>
      tickNoteTask(host, input, newRequestId()),
    onSettled: (_result, _error, input) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.note(input.noteId) }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}
