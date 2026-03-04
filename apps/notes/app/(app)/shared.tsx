import { useSharedWithMe } from "@fm/api";
import { useRouter } from "expo-router";

import { useDates, useI18n } from "../../components/i18n/index.ts";
import { useIsDesktop, useShell } from "../../components/shell/context.ts";
import { useNoteList } from "../../components/shell/useNoteList.ts";
import { Screen } from "@fm/ui/notes-app";
import { NoteList, SharedWithMe } from "@fm/ui/notes";

export default function SharedScreen() {
  const { t } = useI18n();
  const { relative } = useDates();
  const router = useRouter();
  const shell = useShell();
  const desktop = useIsDesktop();
  const shared = useSharedWithMe();

  const notes = shared.data?.notes ?? [];
  const notebooks = shared.data?.notebooks ?? [];
  const list = useNoteList({
    notes,
    loading: shared.isPending,
    density: shell.density,
    onOpen: (id) => router.push(`/(app)/note/${id}`),
    emptyTitle: t("list.emptySharedTitle"),
    emptyBody: t("list.emptySharedBody"),
    onNewNote: shell.openCapture,
  });

  const openNotebook = (id: string) => {
    shell.select("notebook", id);
    router.push(`/(app)/notebook/${id}`);
  };
  const notebookRows = notebooks.map((notebook) => ({ id: notebook.id, name: notebook.name, count: t("list.noteCount", { count: notebook.noteCount }) }));

  if (desktop) {
    return (
      <SharedWithMe
        title={t("rail.sharedWithMe")}
        wide
        notebooks={notebookRows}
        onOpenNotebook={openNotebook}
        notes={notes.map((note) => ({ id: note.id, title: note.title || t("common.untitled"), when: relative(note.updatedAt) }))}
        onOpenNote={(id) => router.push(`/(app)/note/${id}`)}
        empty={{ title: t("list.emptySharedTitle"), body: t("list.emptySharedBody") }}
      />
    );
  }

  return (
    <Screen>
      <SharedWithMe title={t("rail.sharedWithMe")} wide={false} count={String(notes.length)} notebooks={notebookRows} onOpenNotebook={openNotebook}>
        <NoteList {...list} />
      </SharedWithMe>
    </Screen>
  );
}
