import {
  TITLE_LIMIT,
  blocksToPlainText,
  linkedTaskState,
  ownText,
  taskTitleOf,
  useActivity,
  useAddNoteComment,
  useArchiveNote,
  useCreateNote,
  useCreateNoteTask,
  useDeleteNote,
  useMoveNote,
  useNote,
  useNoteComments,
  useNoteTasks,
  useNotebookShareCheck,
  useResolveComment,
  useRestoreNote,
  useTickNoteTask,
  useToggleStar,
  type NoteTaskDraft,
} from "@fm/api";
import {
  ActivityKind,
  BlockType,
  SharePermission,
  ShareSubject,
  type Activity,
  type Block,
  type Comment,
  type Note,
} from "@fm/sdk/notes/v1/notes_pb";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  BLOCK_COLUMN_WIDTH,
  BlockBar,
  BlockEditor,
  GUTTER_LANE,
  canRetype,
  insertDivider,
  newBlockId,
  outline,
  setType,
  useNoteDraft,
  usePollWhileVisible,
  type ChecklistItem,
  type SaveState,
} from "../../../components/editor/index.ts";
import { useDates, useI18n, type Translate } from "../../../components/i18n/index.ts";
import { Avatar, Box, Divider, EmptyState, Icon, IconButton, Screen, TextLink, organic, pressA11y } from "@fm/ui/notes-app";
import { FailureNote, ItemTask, NoteFilesPanel, PaneToggle, PhotoBlock, SyncState, UndoBar, UnsentList } from "@fm/ui/notes";
import { useDraft, useOffline, useOfflineSnapshot, useOnline } from "../../../components/offline/index.ts";
import { AvatarStack } from "../../../components/kit/index.ts";
import { ShareSheet, useMemberDirectory } from "../../../components/share.tsx";
import { onceSaved } from "../../../components/editor/leaving.ts";
import { useNoteFiles } from "../../../components/attachments/useNoteFiles.ts";
import { useThumbnails } from "../../../components/attachments/useAttachments.ts";
import { widensAudience } from "../../../components/sharing.ts";
import { duplicateBlocks } from "../../../components/templates/templates.ts";
import { ActionSheet, PANE, firstName, usePaneFit, useShell, type SheetAction, type SidePanel } from "../_layout.tsx";
import { shortcut } from "../../../components/shortcuts.ts";

export default function NoteScreen() {
  const { t } = useI18n();
  const { relative } = useDates();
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
  const fileProps = useNoteFiles(
    noteId,
    canEdit,
    (draft.blocks[focused] ?? draft.blocks[draft.blocks.length - 1])?.id ?? "",
  );
  const thumbnailOf = useThumbnails(
    noteId,
    draft.blocks.filter((block) => block.type === BlockType.IMAGE).map((block) => block.imageUrl),
  );

  const applyType = (type: BlockType) => {
    if (!canRetype(draft.blocks, focused)) return;
    if (type === BlockType.DIVIDER) {
      const next = insertDivider(draft.blocks, focused);
      draft.setBlocks(next.blocks);
      setFocused(next.focus);
      return;
    }
    draft.setBlocks(setType(draft.blocks, focused, type));
  };

  if (query.isPending) {
    return (
      <Screen>
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={organic.accent.DEFAULT} />
        </View>
      </Screen>
    );
  }

  if (deleteNote.isSuccess) {
    return (
      <Screen>
        <EmptyState
          title={deletedTitle || t("common.untitled")}
          action={{ label: t("common.back"), onPress: () => router.replace("/(app)") }}
        />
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
        <ScrollView>
          <EmptyState
            title={t("note.notFound")}
            body={t("note.notFoundBody")}
            action={{ label: t("common.back"), onPress: () => router.back() }}
          />
          <Box paddingX="lg" paddingY="md">
            <UnsentList
              title={t("offline.unsentTitle")}
              body={t("offline.reasonDraft")}
              items={typed.map((item) => ({
                ...item,
                title: item.title || t("offline.draft"),
                reason: "",
                actions: review,
              }))}
            />
          </Box>
        </ScrollView>
      </Screen>
    );
  }

  const retypeable = canRetype(draft.blocks, focused);
  const activeType = retypeable
    ? (draft.blocks[focused]?.type ?? BlockType.PARAGRAPH)
    : BlockType.UNSPECIFIED;
  const moveInto = (notebook: { id: string; name: string }) => {
    const move = () => moveNote.mutate({ noteId: note.id, notebookId: notebook.id });
    shareCheck.mutate(notebook.id, {
      onSuccess: (shares) => (widensAudience(shares, note.shares) ? setSharedTarget(notebook) : move()),
      onError: () => setSharedTarget(notebook),
    });
  };
  const home = shell.notebooks.find((n) => n.id === note.notebookId);

  const shareNames = shareNamesOf(note, nameOf);
  const editorName = nameOf(note.lastEditedByUserId);

  const itemOf = (block: Block, isFocused: boolean): ChecklistItem => {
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

  const files = <NoteFilesPanel {...fileProps} />;
  const photoOf = (block: Block) => {
    const { uri, failed } = thumbnailOf(block.imageUrl);
    return { uri, label: t("files.photo"), status: t(failed ? "files.photoUnavailable" : "files.photoLoading") };
  };

  const editor = (
    <BlockEditor
      title={draft.title}
      onChangeTitle={draft.setTitle}
      blocks={draft.blocks}
      onChangeBlocks={draft.setBlocks}
      editable={canEdit}
      focused={focused}
      onFocusedChange={setFocused}
      blockKey={draft.blockKey}
      jump={draft.jump}
      itemOf={itemOf}
      renderImage={(block) => <PhotoBlock {...photoOf(block)} />}
      authorName={(userId) => firstName(nameOf(userId))}
      size={desktop ? "roomy" : "compact"}
    />
  );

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

  const leaveSaved = (act: () => void) => {
    setUnsaved(false);
    void onceSaved(draft.save, act, () => setUnsaved(true));
  };

  const overflow: SheetAction[] = [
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
          {
            key: "move",
            label: t("note.moveTo"),
            icon: "folder-simple" as const,
            onPress: () => setMoveOpen(true),
          },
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
    deleteNote.isError || unsaved || createTask.isError || tickTask.isError ? (
      <Text className="px-5.5 py-sm font-fig text-12 text-neutral-700">
        {t(unsaved ? "note.keptUnsaved" : deleteNote.isError ? "note.deleteFailed" : "note.task.failed")}
      </Text>
    ) : null;

  const sheet = (
    <>
      <ShareSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        noteId={note.id}
        ownerUserId={note.ownerUserId}
        inside={note.notebookId ? { notebookId: note.notebookId, name: home?.name ?? "…" } : undefined}
      />

      <ActionSheet
        visible={sharedTarget !== null}
        title={t("share.moveTitle", { name: sharedTarget?.name ?? "" })}
        onClose={() => setSharedTarget(null)}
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

      <ActionSheet
        visible={menuOpen}
        title={note.title || t("common.untitled")}
        onClose={() => setMenuOpen(false)}
        actions={overflow}
      />

      <ActionSheet
        visible={moveOpen}
        title={t("note.moveTo")}
        onClose={() => setMoveOpen(false)}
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
      <View className="flex-1 bg-bg">
        <View className="flex-row items-center gap-3 border-b border-neutral-300 px-5.5 py-3">
          {panes.focus ? null : (
            <>
              <IconButton
                icon="arrow-left"
                label={t("common.back")}
                size={16}
                color={organic.neutral[700]}
                onPress={() => router.back()}
              />
              <Text className="font-fig text-12.5 text-neutral-700">
                {breadcrumb(shell.notebooks.find((n) => n.id === note.notebookId)?.name)}
              </Text>
              <Text numberOfLines={1} className="shrink font-fig text-12.5 text-fg">
                {note.title || t("common.untitled")}
              </Text>
            </>
          )}

          <View className="ml-auto min-w-0 shrink flex-row items-center gap-3.5">
            {!panes.focus && shareNames.length > 0 ? (
              <View
                className="min-w-0 shrink flex-row items-center gap-1.75 rounded-2xl py-xs pl-1.25 pr-2.5"
                style={{ backgroundColor: organic.accent[100] }}
              >
                <AvatarStack names={shareNames} size={24} max={3} />
                <Text numberOfLines={1} className="shrink font-fig text-11.5 text-accent-800">
                  {editorName !== ""
                    ? t("note.editedBy", { who: firstName(editorName), when: relative(note.updatedAt) })
                    : t("note.updated", { when: relative(note.updatedAt) })}
                </Text>
              </View>
            ) : null}

            <SyncState testID={`sync-${label}`} label={t(label)} failed={draft.state === "error" || draft.rejected || unstored} />

            {panes.focus ? null : (
              <>
                <PaneToggle
                  icon="chat-teardrop-text"
                  label={t("pane.comments")}
                  active={panes.panel === "comments"}
                  testID="pane-comments"
                  onPress={() => togglePanel("comments")}
                />
                <PaneToggle
                  icon="clock-counter-clockwise"
                  label={t("pane.history")}
                  active={panes.panel === "history"}
                  testID="pane-history"
                  onPress={() => togglePanel("history")}
                />
              </>
            )}
            <PaneToggle
              icon="arrows-out-line-vertical"
              label={panes.focus ? t("pane.leaveFocus") : t("pane.focus")}
              hint={shortcut(".")}
              active={panes.focus}
              testID="pane-focus"
              onPress={() => shell.setFocus(!panes.focus)}
            />

            {panes.focus ? null : (
              <>
            <IconButton
              icon="star"
              label={note.starred ? t("note.starOff") : t("note.starOn")}
              size={16}
              weight={note.starred ? "fill" : "regular"}
              color={note.starred ? organic.accent.DEFAULT : organic.neutral[700]}
              onPress={() => toggleStar.mutate({ noteId: note.id, starred: !note.starred })}
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("note.share")}
              onPress={() => setShareOpen(true)}
              className="h-[30px] shrink-0 flex-row items-center gap-1.5 rounded-xl border border-accent px-3"
            >
              <Icon name="user-plus" size={14} color={organic.accent.DEFAULT} />
              <Text className="font-fig-med text-13 text-accent-700">{t("note.share")}</Text>
            </Pressable>

            <IconButton
              icon="dots-three"
              label={t("note.more")}
              size={18}
              color={organic.neutral[700]}
              onPress={() => setMenuOpen(true)}
            />
              </>
            )}
          </View>
        </View>

        {notice}

        <View className="min-h-0 flex-1 flex-row">
          <View className="min-w-0 flex-1">
            <ScrollView
              contentContainerClassName="px-10 pb-11 pt-11"
            >
              {
}
              <View
                className="w-full self-center"
                style={{ maxWidth: BLOCK_COLUMN_WIDTH + (canEdit ? GUTTER_LANE : 0) }}
              >
                {panes.focus ? null : <NoteMeta note={note} />}
                {editor}
                {files}
                {!canEdit && !panes.focus ? (
                  <Text className="pt-4.5 font-fig text-12 text-neutral-600">
                    {t("note.readOnly")}
                  </Text>
                ) : null}
              </View>
            </ScrollView>

            {canEdit && !panes.focus ? (
              <View className="w-full items-center pb-[26px] pt-sm">
                <BlockBar
                  active={activeType}
                  canRetype={retypeable}
                  onSetType={applyType}
                  onComment={() => {
                    shell.setPanel("comments");
                    setComposing(true);
                  }}
                />
              </View>
            ) : null}
          </View>

          {panes.panel === "comments" ? (
            <CommentsColumn
              noteId={note.id}
              nameOf={nameOf}
              composing={composing}
              onOpenComposer={() => setComposing(true)}
              onCloseComposer={closeComposer}
            />
          ) : null}
          {panes.panel === "history" ? (
            <EditorRail
              note={note}
              blocks={draft.blocks}
              nameOf={nameOf}
              onInvite={() => setShareOpen(true)}
              onVersions={() => leaveSaved(() => router.push(`/(app)/history/${note.id}`))}
            />
          ) : null}
        </View>

        {sheet}
      </View>
    );
  }

  return (
    <Screen>
      <KeyboardAvoidingView
        className="flex-1"
        behavior="padding"
      >
        <View className="flex-row items-center gap-2.5 px-lg pb-2.5 pt-1.5">
          <IconButton
            icon="caret-left"
            testID="note-back"
            label={t("common.back")}
            size={20}
            color={organic.accent.DEFAULT}
            onPress={() => {
              draft.flush();
              router.back();
            }}
          />
          <Text className="font-fig text-13 text-neutral-700">
            {shell.notebooks.find((n) => n.id === note.notebookId)?.name ?? t("list.title")}
          </Text>
          <View className="ml-auto flex-row items-center gap-3">
            <AvatarStack names={shareNames} size={24} max={2} />
            <IconButton
              icon="user-plus"
              label={t("note.share")}
              size={18}
              color={organic.neutral[800]}
              onPress={() => setShareOpen(true)}
            />
            <IconButton
              icon="dots-three"
              label={t("note.more")}
              size={18}
              color={organic.neutral[800]}
              onPress={() => setMenuOpen(true)}
            />
          </View>
        </View>

        {notice}

        <ScrollView contentContainerClassName="px-5 pb-xl">
          <View className="flex-row items-center gap-sm pb-2.5">
            <SyncState testID={`sync-${label}`} label={t(label)} failed={draft.state === "error" || draft.rejected || unstored} />
            {editorName !== "" ? (
              <Text numberOfLines={1} className="shrink font-fig text-11.5 text-neutral-600">
                · {t("note.editedBy", { who: firstName(editorName), when: relative(note.updatedAt) })}
              </Text>
            ) : null}
          </View>
          {editor}
          {files}
          {!canEdit ? (
            <Text className="pt-lg font-fig text-12 text-neutral-600">
              {t("note.readOnly")}
            </Text>
          ) : null}
          <StackedComments noteId={note.id} nameOf={nameOf} />
        </ScrollView>

        {canEdit ? (
          <BlockBar
            variant="docked"
            active={activeType}
            canRetype={retypeable}
            onSetType={applyType}
            onDone={() => {
              draft.flush();
              router.back();
            }}
          />
        ) : null}
      </KeyboardAvoidingView>
      {sheet}
    </Screen>
  );
}


function NoteMeta({ note }: { note: Note }) {
  const { t } = useI18n();
  const { longDate } = useDates();
  return (
    <View className="flex-row items-center gap-2.25 pb-2.5">
      <Text className="font-fig text-11.5 text-neutral-600">
        {t("note.created", { when: longDate(note.createdAt) })}
      </Text>
      <Text className="font-fig text-11.5 text-neutral-500">·</Text>
      <Text className="font-fig text-11.5 text-neutral-600">
        {t("note.version", { version: Number(note.version) })}
      </Text>
    </View>
  );
}

function CommentsColumn({
  noteId,
  nameOf,
  composing,
  onOpenComposer,
  onCloseComposer,
}: {
  noteId: string;
  nameOf: (id: string) => string;
  composing: boolean;
  onOpenComposer: () => void;
  onCloseComposer: () => void;
}) {
  const { t } = useI18n();
  const comments = useNoteComments(noteId, true);
  const add = useAddNoteComment();
  const { text: body, setText: setBody, clear } = useDraft(`comment-${noteId}`);
  const failed = add.isError && add.variables.noteId === noteId;
  const rows = comments.data ?? [];

  const open = composing || body !== "";

  const submit = () => {
    const text = body.trim();
    if (text === "") return;
    if (add.isPending) return;
    const sent = () => {
      clear(text);
      onCloseComposer();
    };
    void onceSaved(() => add.mutateAsync({ noteId, body: text }), sent, () => undefined);
  };

  return (
    <View className="flex-none gap-2.5 px-2.5 py-11" style={{ width: PANE.panel }}>
      {rows.length === 0 && !open ? (
        <EmptyState title={t("pane.noComments")} action={{ label: t("note.addComment"), onPress: onOpenComposer }} />
      ) : null}
      {open ? (
        <View className="gap-sm rounded-xl bg-surface px-3 py-2.75">
          <TextInput
            value={body}
            onChangeText={setBody}
            autoFocus
            multiline
            placeholder={t("note.commentPlaceholder")}
            placeholderTextColor={organic.neutral[600]}
            accessibilityLabel={t("note.addComment")}
            onSubmitEditing={submit}
            className="min-h-[54px] font-fig text-12.5 leading-[19px] text-fg"
          />
          {failed ? <FailureNote message={t("note.commentFailed")} /> : null}
          <View className="flex-row items-center gap-2.5">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.cancel")}
              onPress={() => {
                setBody("");
                onCloseComposer();
              }}
            >
              <Text className="font-fig text-11.5 text-neutral-700">{t("common.cancel")}</Text>
            </Pressable>
            <Pressable
              {...pressA11y("button", { disabled: body.trim() === "" })}
              accessibilityLabel={t("note.addComment")}
              disabled={body.trim() === ""}
              onPress={submit}
              className="ml-auto"
            >
              <Text
                className={`font-fig-med text-11.5 ${body.trim() === "" ? "text-neutral-600" : "text-accent-700"}`}
              >
                {t("note.addComment")}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <CommentThread comments={rows} nameOf={nameOf} />
    </View>
  );
}

function CommentThread({
  comments,
  nameOf,
}: {
  comments: readonly Comment[];
  nameOf: (id: string) => string;
}) {
  const { t } = useI18n();
  const [showResolved, setShowResolved] = useState(false);
  const open = comments.filter((comment) => !comment.resolved);
  const resolved = comments.filter((comment) => comment.resolved);

  return (
    <View className="gap-2.5">
      {open.map((comment) => (
        <CommentCard key={comment.id} comment={comment} nameOf={nameOf} />
      ))}

      {resolved.length > 0 ? (
        <Pressable
          {...pressA11y("button", { expanded: showResolved })}
          accessibilityLabel={t("note.resolved")}
          onPress={() => setShowResolved((current) => !current)}
          className="flex-row items-center gap-1.5 py-0.5"
        >
          <Icon
            name={showResolved ? "caret-up" : "caret-down"}
            size={11}
            color={organic.neutral[600]}
          />
          <Text className="font-fig text-11.5 text-neutral-700">{t("note.resolved")}</Text>
          <Text className="font-fig text-11.5 text-neutral-600">{resolved.length}</Text>
        </Pressable>
      ) : null}

      {showResolved
        ? resolved.map((comment) => (
            <CommentCard key={comment.id} comment={comment} nameOf={nameOf} />
          ))
        : null}
    </View>
  );
}

function CommentCard({ comment, nameOf }: { comment: Comment; nameOf: (id: string) => string }) {
  const { t } = useI18n();
  const { relative } = useDates();
  const resolve = useResolveComment();
  const author = nameOf(comment.authorUserId);
  return (
    <View
      className={`gap-1.75 rounded-xl bg-surface px-3 py-2.75 ${comment.resolved ? "opacity-60" : ""}`}
    >
      <View className="flex-row items-center gap-1.75">
        <Avatar name={author} size={20} />
        <Text className="font-fig-med text-12 text-fg">{firstName(author)}</Text>
        <Text className="ml-auto font-fig text-10.5 text-neutral-600">
          {relative(comment.createdAt)}
        </Text>
      </View>
      <Text className="font-fig text-12.5 leading-[19px] text-neutral-900">{comment.body}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={comment.resolved ? t("note.resolved") : t("note.resolve")}
        accessibilityState={{ checked: comment.resolved }}
        onPress={() => resolve.mutate({ commentId: comment.id, resolved: !comment.resolved })}
      >
        <Text
          className={`font-fig text-11.5 ${comment.resolved ? "text-neutral-700" : "text-accent-700"}`}
        >
          {comment.resolved ? t("note.resolved") : t("note.resolve")}
        </Text>
      </Pressable>
    </View>
  );
}

function StackedComments({
  noteId,
  nameOf,
  composing = false,
  onComposerShown,
}: {
  noteId: string;
  nameOf: (id: string) => string;
  composing?: boolean;
  onComposerShown?: () => void;
}) {
  const { t } = useI18n();
  const comments = useNoteComments(noteId, true);
  const add = useAddNoteComment();
  const { text: body, setText: setBody, clear } = useDraft(`comment-${noteId}`);
  const failed = add.isError && add.variables.noteId === noteId;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const rows = comments.data ?? [];

  useEffect(() => {
    if (!composing) return;
    input.current?.focus();
    onComposerShown?.();
  }, [composing, onComposerShown]);

  return (
    <View className="gap-2.5 pt-xl">
      <Divider />
      <Text className="font-fig-semi text-10 uppercase text-neutral-700" style={{ letterSpacing: 1 }}>
        {t("note.comments")}
      </Text>
      <CommentThread comments={rows} nameOf={nameOf} />
      <View className="flex-row items-center gap-sm">
        <TextInput
          ref={input}
          value={body}
          onChangeText={setBody}
          placeholder={t("note.commentPlaceholder")}
          placeholderTextColor={organic.neutral[600]}
          accessibilityLabel={t("note.addComment")}
          className="flex-1 rounded-xl border border-neutral-300 px-3 py-2.25 font-fig text-13 text-fg"
        />
        <IconButton
          icon="plus"
          label={t("note.addComment")}
          size={18}
          color={organic.accent.DEFAULT}
          disabled={body.trim() === "" || add.isPending}
          onPress={() => {
            const text = body.trim();
            void onceSaved(() => add.mutateAsync({ noteId, body: text }), () => clear(text), () => undefined);
          }}
        />
      </View>
      {failed ? <FailureNote message={t("note.commentFailed")} /> : null}
    </View>
  );
}

function EditorRail({
  note,
  blocks,
  nameOf,
  onInvite,
  onVersions,
}: {
  note: Note;
  blocks: Block[];
  nameOf: (id: string) => string;
  onInvite: () => void;
  onVersions: () => void;
}) {
  const { t } = useI18n();
  const { relative } = useDates();
  const activity = useActivity(note.id, 12);
  const headings = outline(blocks);

  return (
    <View
      className="flex-none gap-lg border-l border-neutral-300 px-lg py-5"
      style={{ width: PANE.panel }}
    >
      <RailHeading label={t("note.inThisNote")} />
      {headings.length === 0 ? (
        <Text className="font-fig text-12.5 text-neutral-600">—</Text>
      ) : (
        <View className="gap-1.75">
          {headings.map((heading, index) => (
            <Text
              key={heading.id}
              numberOfLines={1}
              className={`font-fig text-12.5 ${index === 0 ? "text-accent-800" : "text-neutral-800"}`}
              style={{ paddingLeft: (heading.level - 1) * 10 }}
            >
              {heading.text}
            </Text>
          ))}
        </View>
      )}

      <Divider />
      <RailHeading label={t("note.activity")} />
      {note.canEdit ? <TextLink label={t("pane.versions")} onPress={onVersions} testID="pane-versions" /> : null}
      <View className="gap-2.75">
        {(activity.data ?? []).length === 0 ? (
          <Text className="font-fig text-12 text-neutral-600">{t("activity.empty")}</Text>
        ) : null}
        {(activity.data ?? []).map((entry) => (
          <View key={entry.id} className="flex-row gap-sm">
            <Avatar name={nameOf(entry.actorUserId)} size={18} />
            <Text className="flex-1 font-fig text-12 leading-[18px] text-neutral-800">
              {sentenceFor(entry, nameOf, t)} · {relative(entry.createdAt)}
            </Text>
          </View>
        ))}
      </View>

      <Divider />
      <RailHeading label={t("note.sharedWith")} />
      <View className="gap-2.25">
        <View className="flex-row items-center gap-sm">
          <Avatar name={nameOf(note.ownerUserId)} size={20} />
          <Text className="shrink font-fig text-12.5 text-fg" numberOfLines={1}>
            {nameOf(note.ownerUserId)}
          </Text>
          <Text className="ml-auto font-fig text-11 text-neutral-600">{t("note.owner")}</Text>
        </View>
        {note.shares.map((share) => (
          <View key={share.id} className="flex-row items-center gap-sm">
            {share.subject === ShareSubject.FAMILY ? (
              <View className="h-[20px] w-[20px] items-center justify-center rounded-full bg-accent-200">
                <Icon name="users-three" size={11} color={organic.accent[800]} />
              </View>
            ) : (
              <Avatar name={nameOf(share.memberUserId)} size={20} />
            )}
            <Text className="shrink font-fig text-12.5 text-fg" numberOfLines={1}>
              {share.subject === ShareSubject.FAMILY
                ? t("share.wholeFamily")
                : nameOf(share.memberUserId)}
            </Text>
            <Text className="ml-auto font-fig text-11 text-neutral-600">
              {share.permission === SharePermission.EDIT ? t("note.canEdit") : t("note.canView")}
            </Text>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("note.share")}
          onPress={onInvite}
          className="flex-row items-center gap-sm pt-0.5"
        >
          <View className="h-[20px] w-[20px] items-center justify-center rounded-full border border-dashed border-neutral-400">
            <Icon name="plus" size={10} color={organic.neutral[700]} />
          </View>
          <Text className="font-fig text-12.5 text-neutral-700">{t("note.share")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function RailHeading({ label }: { label: string }) {
  return (
    <Text className="font-fig-semi text-10 uppercase text-neutral-700" style={{ letterSpacing: 1 }}>
      {label}
    </Text>
  );
}

function sentenceFor(entry: Activity, nameOf: (id: string) => string, t: Translate): string {
  const who = firstName(nameOf(entry.actorUserId)) || t("activity.someone");
  switch (entry.kind) {
    case ActivityKind.CREATED:
      return t("activity.created", { who });
    case ActivityKind.EDITED:
      return t("activity.edited", { who });
    case ActivityKind.TASK_CHECKED:
      return entry.detail
        ? t("activity.taskChecked", { who, what: entry.detail })
        : t("activity.taskCheckedUnnamed", { who });
    case ActivityKind.TASK_UNCHECKED:
      return entry.detail
        ? t("activity.taskUnchecked", { who, what: entry.detail })
        : t("activity.taskUncheckedUnnamed", { who });
    case ActivityKind.COMMENTED:
      return t("activity.commented", { who });
    case ActivityKind.SHARED:
      return entry.detail
        ? t("activity.shared", { who, what: entry.detail })
        : t("activity.sharedUnnamed", { who });
    default:
      return t("activity.unknown", { who });
  }
}

function shareNamesOf(note: Note, nameOf: (id: string) => string): string[] {
  const names = [nameOf(note.ownerUserId)];
  for (const share of note.shares) {
    if (share.subject === ShareSubject.FAMILY) continue;
    const name = nameOf(share.memberUserId);
    if (name !== "" && !names.includes(name)) names.push(name);
  }
  return names.filter((name) => name !== "");
}

function saveLabel(state: SaveState, flags: { offline: boolean; rejected: boolean; unstored: boolean }) {
  if (flags.unstored) return "note.notStored" as const;
  if (flags.rejected) return "note.notSent" as const;
  if (flags.offline && state !== "clean" && state !== "saved") return "note.savedOnDevice" as const;
  if (state === "saving") return "note.saving" as const;
  if (state === "dirty") return "note.unsaved" as const;
  return state === "error" ? ("note.saveFailed" as const) : ("note.saved" as const);
}

function breadcrumb(notebookName: string | undefined): string {
  return notebookName ? `${notebookName} /` : "";
}
