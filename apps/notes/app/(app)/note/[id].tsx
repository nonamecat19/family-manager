import {
  TITLE_LIMIT,
  blocksToPlainText,
  linkedTaskState,
  ownText,
  taskTitleOf,
  useArchiveNote,
  useCreateNote,
  useCreateNoteTask,
  useDeleteNote,
  useMoveNote,
  useNote,
  useNoteTasks,
  useNotebookShareCheck,
  useRestoreNote,
  useTickNoteTask,
  useToggleStar,
  type NoteTaskDraft,
} from "@fm/api";
import { BlockType, type Block } from "@fm/sdk/notes/v1/notes_pb";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import { canRetype, insertDivider, newBlockId, setType } from "../../../components/editor/blocks.ts";
import { onceSaved } from "../../../components/editor/leaving.ts";
import { kindOf, typeOf, useBlockEditor, type ChecklistItem } from "../../../components/editor/useBlockEditor.ts";
import { useNoteDraft, type SaveState } from "../../../components/editor/useNoteDraft.ts";
import { usePollWhileVisible } from "../../../components/editor/usePollWhileVisible.ts";
import { useDates, useI18n } from "../../../components/i18n/index.ts";
import { shareNamesOf, useComments, useNoteDetails } from "../../../components/note/panels.ts";
import { useDraft, useOffline, useOfflineSnapshot, useOnline } from "../../../components/offline/index.ts";
import { useMemberDirectory } from "../../../components/share/members.ts";
import { useShareSheet } from "../../../components/share/useShareSheet.ts";
import { useNoteFiles } from "../../../components/attachments/useNoteFiles.ts";
import { useThumbnails } from "../../../components/attachments/useAttachments.ts";
import { firstName, usePaneFit, useShell, type SidePanel } from "../../../components/shell/context.ts";
import { widensAudience } from "../../../components/sharing.ts";
import { shortcut } from "../../../components/shortcuts.ts";
import { duplicateBlocks } from "../../../components/templates/templates.ts";
import { ActionSheet, Box, EmptyState, Loading, Screen, ScrollArea, type ActionSheetItem } from "@fm/ui/notes-app";
import {
  BlockBar,
  BlockEditor,
  CommentSection,
  CommentsPanel,
  ItemTask,
  NoteDesktop,
  NoteDetailsPanel,
  NoteFilesPanel,
  NotePhone,
  NotePhoneBar,
  NoteToolbar,
  PhotoBlock,
  ShareSheet,
  SyncState,
  UndoBar,
  UnsentList,
  type BlockBarKind,
} from "@fm/ui/notes";

function saveLabel(state: SaveState, flags: { offline: boolean; rejected: boolean; unstored: boolean }) {
  if (flags.unstored) return "note.notStored" as const;
  if (flags.rejected) return "note.notSent" as const;
  if (flags.offline && state !== "clean" && state !== "saved") return "note.savedOnDevice" as const;
  if (state === "saving") return "note.saving" as const;
  if (state === "dirty") return "note.unsaved" as const;
  return state === "error" ? ("note.saveFailed" as const) : ("note.saved" as const);
}

export default function NoteScreen() {
  const { t } = useI18n();
  const { relative, longDate } = useDates();
  const { id } = useLocalSearchParams<{ id: string }>();
  const noteId = id ?? "";
  const panes = usePaneFit();
  const desktop = panes.desktop;
  const router = useRouter();
  const shell = useShell();
  const togglePanel = (next: SidePanel) => shell.setPanel(panes.panel === next ? "none" : next);

  const pollMs = usePollWhileVisible();
  const query = useNote(noteId, { pollMs });
  const note = query.data ?? null;
  const canEdit = note?.canEdit ?? false;
  const draft = useNoteDraft(note, canEdit);
  const online = useOnline();
  const kept = useOffline() !== null;
  const unstored = useOfflineSnapshot().unstored || draft.unstored;
  const { text: comment } = useDraft(`comment-${noteId}`);
  const label = saveLabel(draft.state, { offline: kept && !online, rejected: draft.rejected, unstored });

  const [shareOpen, setShareOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  useEffect(() => {
    if (draft.state === "saved") setUnsaved(false);
  }, [draft.state]);
  const [sharedTarget, setSharedTarget] = useState<{ id: string; name: string } | null>(null);
  const shareCheck = useNotebookShareCheck();
  const [composing, setComposing] = useState(false);
  const closeComposer = useCallback(() => setComposing(false), []);
  const toggleStar = useToggleStar();
  const archiveNote = useArchiveNote();
  const moveNote = useMoveNote();
  const deleteNote = useDeleteNote();
  const restoreNote = useRestoreNote();
  const createNote = useCreateNote();
  const noteTasks = useNoteTasks(note?.blocks ?? [], { pollMs });
  const createTask = useCreateNoteTask();
  const tickTask = useTickNoteTask();
  const [newTask, setNewTask] = useState<NoteTaskDraft | null>(null);
  const [deletedTitle, setDeletedTitle] = useState("");
  const { unavailable } = query;
  useEffect(() => {
    if (!unavailable) return;
    setNewTask(null);
    setSharedTarget(null);
    setShareOpen(false);
    setMenuOpen(false);
    setMoveOpen(false);
  }, [unavailable]);
  const { nameOf } = useMemberDirectory();

  const focused = draft.focused;
  const setFocused = draft.focus;
  const fileProps = useNoteFiles(noteId, canEdit, (draft.blocks[focused] ?? draft.blocks[draft.blocks.length - 1])?.id ?? "");
  const thumbnailOf = useThumbnails(
    noteId,
    draft.blocks.filter((block) => block.type === BlockType.IMAGE).map((block) => block.imageUrl),
  );

  const leaveSaved = (act: () => void) => {
    setUnsaved(false);
    void onceSaved(draft.save, act, () => setUnsaved(true));
  };

  const home = shell.notebooks.find((n) => n.id === note?.notebookId);
  const comments = useComments(noteId, note !== null && (desktop ? panes.panel === "comments" : true), nameOf, closeComposer);
  const details = useNoteDetails(
    desktop && panes.panel === "history",
    note,
    draft.blocks,
    nameOf,
    () => setShareOpen(true),
    () => leaveSaved(() => router.push(`/(app)/history/${noteId}`)),
  );
  const share = useShareSheet({
    visible: shareOpen,
    onClose: () => setShareOpen(false),
    noteId: note ? noteId : "",
    ownerUserId: note?.ownerUserId,
    inside: note?.notebookId ? { notebookId: note.notebookId, name: home?.name ?? "…" } : undefined,
  });

  const itemOf = (block: Block, isFocused: boolean): ChecklistItem => {
    if (!note) return { checked: block.checked };
    const taskId = note.blocks.find((stored) => stored.id === block.id)?.taskId ?? "";
    const state = linkedTaskState(taskId, noteTasks.data);
    if (state === "none" || state === "gone") {
      const title = taskTitleOf(block.text);
      const offered = canEdit && isFocused && title !== "";
      return {
        checked: block.checked,
        footer: offered ? (
          <ItemTask
            label={t("note.task.make")}
            disabled={createTask.isPending}
            onPress={() => setNewTask({ noteId: note.id, blockId: block.id, title, replacesTaskId: taskId })}
          />
        ) : null,
      };
    }
    const done = state === "unknown" ? block.checked : state === "done";
    return {
      checked: done,
      locked: state === "unknown" || tickTask.isPending,
      onToggle: () => tickTask.mutate({ noteId: note.id, blockId: block.id, taskId, done: !done }),
      footer: <ItemTask label={t("note.task.linked")} />,
    };
  };

  const editor = useBlockEditor({
    title: draft.title,
    onChangeTitle: draft.setTitle,
    blocks: draft.blocks,
    onChangeBlocks: draft.setBlocks,
    editable: canEdit,
    focused,
    onFocusedChange: setFocused,
    blockKey: draft.blockKey,
    jump: draft.jump,
    itemOf,
    renderImage: (block) => {
      const { uri, failed } = thumbnailOf(block.imageUrl);
      return <PhotoBlock uri={uri} label={t("files.photo")} status={t(failed ? "files.photoUnavailable" : "files.photoLoading")} />;
    },
    authorName: (userId) => firstName(nameOf(userId)),
    size: desktop ? "roomy" : "compact",
  });

  if (query.isPending) {
    return (
      <Screen>
        <Loading />
      </Screen>
    );
  }

  if (deleteNote.isSuccess) {
    return (
      <Screen>
        <EmptyState title={deletedTitle || t("common.untitled")} action={{ label: t("common.back"), onPress: () => router.replace("/(app)") }} />
        <Box paddingX="lg" paddingY="md">
          <UndoBar
            message={t("trash.moved")}
            actionLabel={t("trash.undo")}
            onAction={() => restoreNote.mutate(noteId, { onSuccess: () => deleteNote.reset() })}
          />
        </Box>
      </Screen>
    );
  }

  if (!note) {
    const own = query.unsent ? ownText(query.unsent) : null;
    const review = [{ label: t("settings.title"), onPress: () => router.push("/(app)/settings") }];
    const typed = [
      { id: "edit", title: own?.title ?? "", text: blocksToPlainText(own?.blocks ?? []) },
      { id: "comment", title: "", text: comment },
    ].filter((item) => item.title !== "" || item.text.trim() !== "");
    return (
      <Screen>
        <ScrollArea>
          <EmptyState title={t("note.notFound")} body={t("note.notFoundBody")} action={{ label: t("common.back"), onPress: () => router.back() }} />
          <Box paddingX="lg" paddingY="md">
            <UnsentList
              title={t("offline.unsentTitle")}
              body={t("offline.reasonDraft")}
              items={typed.map((item) => ({ ...item, title: item.title || t("offline.draft"), reason: "", actions: review }))}
            />
          </Box>
        </ScrollArea>
      </Screen>
    );
  }

  const retypeable = canRetype(draft.blocks, focused);
  const activeKind = retypeable ? (kindOf(draft.blocks[focused]?.type ?? BlockType.PARAGRAPH) as BlockBarKind) : null;
  const applyKind = (kind: BlockBarKind) => {
    if (!canRetype(draft.blocks, focused)) return;
    const type = typeOf(kind);
    if (type === BlockType.DIVIDER) {
      const next = insertDivider(draft.blocks, focused);
      draft.setBlocks(next.blocks);
      setFocused(next.focus);
      return;
    }
    draft.setBlocks(setType(draft.blocks, focused, type));
  };
  const barLabels = {
    kinds: {
      paragraph: t("blockBar.text"),
      heading: t("blockBar.heading"),
      todo: t("blockBar.todo"),
      bullet: t("blockBar.bullet"),
      numbered: t("blockBar.numbered"),
      quote: t("blockBar.quote"),
      code: t("blockBar.code"),
      divider: t("blockBar.divider"),
    },
    comment: t("blockBar.comment"),
    done: t("common.done"),
  };

  const moveInto = (notebook: { id: string; name: string }) => {
    const move = () => moveNote.mutate({ noteId: note.id, notebookId: notebook.id });
    shareCheck.mutate(notebook.id, {
      onSuccess: (shares) => (widensAudience(shares, note.shares) ? setSharedTarget(notebook) : move()),
      onError: () => setSharedTarget(notebook),
    });
  };

  const shareNames = shareNamesOf(note, nameOf);
  const editorName = nameOf(note.lastEditedByUserId);

  const duplicate = () =>
    createNote.mutate(
      {
        notebookId: canEdit ? note.notebookId : "",
        title: Array.from(t("note.duplicateTitle", { title: draft.title || t("common.untitled") }))
          .slice(0, TITLE_LIMIT)
          .join(""),
        blocks: duplicateBlocks(draft.blocks, newBlockId),
      },
      { onSuccess: (copy) => copy && router.push(`/(app)/note/${copy.id}`) },
    );

  const folded: ActionSheetItem[] =
    desktop && panes.compactToolbar
      ? [
          { key: "share", label: t("note.share"), icon: "user-plus", onPress: () => setShareOpen(true) },
          {
            key: "comments",
            label: t("pane.comments"),
            icon: "chat-teardrop-text",
            selected: panes.panel === "comments",
            onPress: () => togglePanel("comments"),
          },
          {
            key: "activity",
            label: t("pane.history"),
            icon: "clock-counter-clockwise",
            selected: panes.panel === "history",
            onPress: () => togglePanel("history"),
          },
        ]
      : [];

  const overflow: ActionSheetItem[] = [
    ...folded,
    { key: "duplicate", label: t("note.duplicate"), icon: "file-text", onPress: duplicate },
    {
      key: "star",
      label: note.starred ? t("note.starOff") : t("note.starOn"),
      icon: "star",
      onPress: () => toggleStar.mutate({ noteId: note.id, starred: !note.starred }),
    },
    ...(canEdit
      ? [
          {
            key: "archive",
            label: note.archived ? t("rail.restoreNotebook") : t("rail.archiveNote"),
            icon: "archive" as const,
            onPress: () => archiveNote.mutate({ noteId: note.id, archived: !note.archived }),
          },
          { key: "move", label: t("note.moveTo"), icon: "folder-simple" as const, onPress: () => setMoveOpen(true) },
          {
            key: "history",
            label: t("history.title"),
            icon: "clock-counter-clockwise" as const,
            onPress: () => leaveSaved(() => router.push(`/(app)/history/${note.id}`)),
          },
          {
            key: "delete",
            label: t("note.delete"),
            icon: "trash" as const,
            tone: "danger" as const,
            onPress: () =>
              leaveSaved(() => {
                setDeletedTitle(draft.title);
                deleteNote.mutate(note.id);
              }),
          },
        ]
      : []),
  ];

  const notice =
    deleteNote.isError || unsaved || createTask.isError || tickTask.isError
      ? t(unsaved ? "note.keptUnsaved" : deleteNote.isError ? "note.deleteFailed" : "note.task.failed")
      : undefined;

  const status = <SyncState testID={`sync-${label}`} label={t(label)} failed={draft.state === "error" || draft.rejected || unstored} oneLine={desktop} />;
  const files = <NoteFilesPanel {...fileProps} />;
  const edited = editorName !== "" ? t("note.editedBy", { who: firstName(editorName), when: relative(note.updatedAt) }) : undefined;

  const sheets = (
    <>
      <ShareSheet {...share} />
      <ActionSheet
        visible={sharedTarget !== null}
        title={t("share.moveTitle", { name: sharedTarget?.name ?? "" })}
        onClose={() => setSharedTarget(null)}
        testID="action"
        actions={[
          {
            key: "move",
            label: t("share.moveConfirm"),
            icon: "users-three",
            onPress: () => {
              if (sharedTarget) moveNote.mutate({ noteId: note.id, notebookId: sharedTarget.id });
              setSharedTarget(null);
            },
          },
        ]}
      />
      <ActionSheet
        visible={newTask !== null}
        title={t("note.task.warning", { text: newTask?.title ?? "" })}
        onClose={() => setNewTask(null)}
        testID="action"
        actions={[
          {
            key: "task",
            label: t("note.task.confirm"),
            icon: "check-square",
            onPress: () => {
              if (newTask) leaveSaved(() => createTask.mutate(newTask));
            },
          },
        ]}
      />
      <ActionSheet visible={menuOpen} title={note.title || t("common.untitled")} onClose={() => setMenuOpen(false)} actions={overflow} testID="action" />
      <ActionSheet
        visible={moveOpen}
        title={t("note.moveTo")}
        onClose={() => setMoveOpen(false)}
        testID="action"
        actions={[
          {
            key: "none",
            label: t("note.noNotebook"),
            selected: note.notebookId === "",
            onPress: () => moveNote.mutate({ noteId: note.id, notebookId: "" }),
          },
          ...shell.notebooks.map((notebook) => ({
            key: notebook.id,
            label: notebook.name,
            icon: "folder-simple" as const,
            selected: notebook.id === note.notebookId,
            onPress: () => moveInto(notebook),
          })),
        ]}
      />
    </>
  );

  if (desktop) {
    return (
      <NoteDesktop
        wide={canEdit}
        toolbar={
          <NoteToolbar
            focus={panes.focus}
            compact={panes.compactToolbar}
            back={{ label: t("common.back"), onPress: () => router.back() }}
            breadcrumb={home?.name ? `${home.name} /` : ""}
            title={note.title || t("common.untitled")}
            status={status}
            people={{
              names: shareNames,
              text:
                editorName !== ""
                  ? t("note.editedBy", { who: firstName(editorName), when: relative(note.updatedAt) })
                  : t("note.updated", { when: relative(note.updatedAt) }),
            }}
            panes={[
              {
                icon: "chat-teardrop-text",
                label: t("pane.comments"),
                active: panes.panel === "comments",
                testID: "pane-comments",
                onPress: () => togglePanel("comments"),
              },
              {
                icon: "clock-counter-clockwise",
                label: t("pane.history"),
                active: panes.panel === "history",
                testID: "pane-history",
                onPress: () => togglePanel("history"),
              },
            ]}
            focusToggle={{
              icon: "arrows-out-line-vertical",
              label: panes.focus ? t("pane.leaveFocus") : t("pane.focus"),
              hint: shortcut("."),
              active: panes.focus,
              testID: "pane-focus",
              onPress: () => shell.setFocus(!panes.focus),
            }}
            star={{
              label: note.starred ? t("note.starOff") : t("note.starOn"),
              active: note.starred,
              onPress: () => toggleStar.mutate({ noteId: note.id, starred: !note.starred }),
            }}
            share={{ label: t("note.share"), onPress: () => setShareOpen(true) }}
            more={{ label: t("note.more"), onPress: () => setMenuOpen(true) }}
          />
        }
        notice={notice}
        meta={panes.focus ? undefined : [t("note.created", { when: longDate(note.createdAt) }), t("note.version", { version: Number(note.version) })]}
        editor={<BlockEditor {...editor} titleFocus={canEdit && shell.freshNoteId === noteId} onTitleFocused={shell.settleFreshNote} />}
        files={files}
        footnote={!canEdit && !panes.focus ? t("note.readOnly") : undefined}
        bar={
          canEdit && !panes.focus ? (
            <BlockBar
              labels={barLabels}
              active={activeKind}
              canRetype={retypeable}
              onSetKind={applyKind}
              onComment={() => {
                shell.setPanel("comments");
                setComposing(true);
              }}
            />
          ) : undefined
        }
        panel={
          panes.panel === "comments" ? (
            <CommentsPanel
              comments={comments.comments}
              labels={comments.labels}
              composer={comments.composer}
              open={composing || comments.composer.value !== ""}
              emptyTitle={t("pane.noComments")}
              onOpen={() => setComposing(true)}
              onCancel={() => {
                comments.clearDraft();
                closeComposer();
              }}
              onResolve={comments.onResolve}
            />
          ) : panes.panel === "history" && details ? (
            <NoteDetailsPanel {...details} />
          ) : null
        }
        overlays={sheets}
      />
    );
  }

  return (
    <Screen>
      <NotePhone
        header={
          <NotePhoneBar
            back={{
              label: t("common.back"),
              onPress: () => {
                draft.flush();
                router.back();
              },
            }}
            place={home?.name ?? t("list.title")}
            names={shareNames}
            share={{ label: t("note.share"), onPress: () => setShareOpen(true) }}
            more={{ label: t("note.more"), onPress: () => setMenuOpen(true) }}
          />
        }
        notice={notice}
        status={status}
        edited={edited}
        editor={<BlockEditor {...editor} />}
        files={files}
        footnote={!canEdit ? t("note.readOnly") : undefined}
        comments={
          <CommentSection
            title={t("note.comments")}
            comments={comments.comments}
            labels={comments.labels}
            composer={comments.composer}
            onResolve={comments.onResolve}
          />
        }
        bar={
          canEdit ? (
            <BlockBar
              variant="docked"
              labels={barLabels}
              active={activeKind}
              canRetype={retypeable}
              onSetKind={applyKind}
              onDone={() => {
                draft.flush();
                router.back();
              }}
            />
          ) : undefined
        }
      />
      {sheets}
    </Screen>
  );
}
