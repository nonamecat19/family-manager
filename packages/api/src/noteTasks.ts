import type { Block } from "@fm/sdk/notes/v1/notes_pb";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { createNoteTask, linkedTaskIds, readTasks, tickNoteTask, type NoteTaskDraft } from "./noteTaskLink.ts";
import { useClients } from "./provider.tsx";
import { queryKeys } from "./queryKeys.ts";
import { newRequestId } from "./requestId.ts";

export { linkedTaskState, taskTitleOf, type LinkedTaskState, type NoteTaskDraft } from "./noteTaskLink.ts";

export function useNoteTasks(blocks: readonly Block[], opts: { pollMs?: number } = {}) {
  const { tasks } = useClients();
  const ids = linkedTaskIds(blocks);
  return useQuery({
    queryKey: queryKeys.tasksById(ids),
    queryFn: () => readTasks(tasks, ids),
    enabled: ids.length > 0,
    refetchInterval: opts.pollMs ?? false,
  });
}

export function useCreateNoteTask() {
  const clients = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: NoteTaskDraft) =>
      createNoteTask(clients, draft, Intl.DateTimeFormat().resolvedOptions().timeZone),
    onSettled: (_note, _error, draft) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.note(draft.noteId) }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}

export function useTickNoteTask() {
  const clients = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { noteId: string; blockId: string; taskId: string; done: boolean }) =>
      tickNoteTask(clients, input, newRequestId()),
    onSettled: (_result, _error, input) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.note(input.noteId) }),
        qc.invalidateQueries({ queryKey: queryKeys.tasks }),
      ]),
  });
}
