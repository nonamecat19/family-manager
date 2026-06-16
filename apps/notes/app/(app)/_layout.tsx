import { Code } from "@connectrpc/connect";
import {
  TITLE_LIMIT,
  isUnreachable,
  tokenStanding,
  toDisplayError,
  useCreateNote,
  useCreateNotebook,
  useDeleteNotebook,
  useFamily,
  useFamilyGateView,
  useNotebooks,
  useNotes,
  useUpdateNotebook,
} from "@fm/api";
import type { NoteListFilters } from "@fm/api";
import { NoteSort, type Note, type Notebook } from "@fm/sdk/notes/v1/notes_pb";
import { Slot, Tabs, usePathname, useRouter, useSegments } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";

import { useSeedLocale } from "../../components/i18n/useSeedLocale.ts";
import { bucket, I18nProvider, useDates, useI18n, type Translate, type TranslationKey } from "../../components/i18n/index.ts";
import {
  hiddenTabOptions,
  Avatar,
  BootSplash,
  Chip,
  Divider,
  EmptyState,
  GateMessage,
  Icon,
  IconButton,
  ListHeader,
  PrimaryButton,
  Screen,
  organic,
  tabIcon,
  useTabScreenOptions,
  type IconName,
  pressA11y,
  dialogName,
} from "@fm/ui/notes-app";
import { AvatarStack, Kbd, Pane, Rail } from "../../components/kit/index.ts";
import { Palette, useDesktopShortcuts } from "../../components/palette.tsx";
import { DESKTOP_MIN_WIDTH, PANE, fitPanes, type PaneFit, type SidePanel } from "../../components/panes.ts";
import { useShortcutGroups } from "../../components/shortcutList.ts";
import { useMemberDirectory } from "../../components/share.tsx";
import { makeBlock } from "../../components/editor/index.ts";
import { CaptureSheet, useCaptureQueue, useFamilyMembership, useOffline, useSyncStatus, type QueuedNote } from "../../components/offline/index.ts";
import { ownerOf } from "../../components/widgets/owned.ts";
import { useAuth } from "@fm/auth";
import { ShortcutList, StatusStrip } from "@fm/ui/notes";
import { buildListRows } from "../../components/listRows.ts";
import { newNoteTitle, splitTitle } from "../../components/newNote.ts";
import { useScreenTitle } from "../../components/screenTitle.ts";
import { shortcut } from "../../components/shortcuts.ts";


export { DESKTOP_MIN_WIDTH } from "../../components/panes.ts";

export function useIsDesktop(): boolean {
  const { width } = useWindowDimensions();
  return width >= DESKTOP_MIN_WIDTH;
}

export { PANE } from "../../components/panes.ts";

export type { PaneFit, SidePanel } from "../../components/panes.ts";

export function usePaneFit(): PaneFit {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const shell = useContext(ShellContext);
  return fitPanes(width, pathname.startsWith("/note/"), shell?.focus ?? false, shell?.panel ?? "none");
}

export type ListView = "all" | "shared" | "recent" | "starred" | "archive" | "notebook";

export interface ShellValue {
  view: ListView;
  notebookId: string;
  select: (view: ListView, notebookId?: string) => void;
  openPalette: () => void;
  openCapture: () => void;
  newNote: (title?: string) => void;
  density: "cards" | "dense";
  setDensity: (density: "cards" | "dense") => void;
  sort: NoteSort;
  setSort: (sort: NoteSort) => void;
  captureVisible: boolean;
  closeCapture: () => void;
  notebooks: readonly Notebook[];
  focus: boolean;
  setFocus: (focus: boolean) => void;
  panel: SidePanel;
  setPanel: (panel: SidePanel) => void;
  openShortcuts: () => void;
}

const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell used outside the (app) shell");
  return value;
}

export function filtersFor(
  view: ListView,
  notebookId: string,
  sort: NoteSort = NoteSort.UPDATED,
): NoteListFilters {
  switch (view) {
    case "shared":
      return { sharedOnly: true, sort };
    case "starred":
      return { starredOnly: true, sort };
    case "recent":
      return { sort: NoteSort.UPDATED, pageSize: 20 };
    case "archive":
      return { archivedOnly: true, sort };
    case "notebook":
      return { notebookId, sort };
    default:
      return { sort };
  }
}

function dialogOpen(): boolean {
  return typeof document !== "undefined" && document.querySelector('[aria-modal="true"]') !== null;
}

export const SORT_OPTIONS: readonly { sort: NoteSort; labelKey: TranslationKey }[] = [
  { sort: NoteSort.UPDATED, labelKey: "list.sortUpdated" },
  { sort: NoteSort.CREATED, labelKey: "list.sortCreated" },
  { sort: NoteSort.TITLE, labelKey: "list.sortTitle" },
];

export default function AppLayout() {
  return (
    <I18nProvider>
      <Gate />
    </I18nProvider>
  );
}

function Gate() {
  const { t } = useI18n();
  useScreenTitle();
  const family = useFamily();
  const router = useRouter();
  const segments = useSegments();
  const isOnboarding = segments[segments.length - 1] === "onboarding";
  const { claims, refreshNow } = useAuth();
  const familyId = claims?.familyId ?? "";
  const standing = tokenStanding(familyId, {
    familyId: family.status === "success" ? family.data.family?.id : undefined,
    noFamily: (family.error as { code?: Code } | null)?.code === Code.FailedPrecondition,
  });
  const { member, closed } = useFamilyMembership(standing, refreshNow, ownerOf(claims));
  const view = useFamilyGateView(family.status, isOnboarding, {
    hasLocalFamily: member && familyId !== "",
    unreachable: isUnreachable(family.error),
  });
  const held = closed && !isOnboarding && view === "navigator";

  if (view === "loading" || held) return <BootSplash title="Commonplace" label={t("gate.settingUp")} />;

  if (view === "blocked") {
    const code = (family.error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) {
      return (
        <Screen>
          <GateMessage
            title={t("gate.noFamilyTitle")}
            body={t("gate.noFamilyBody")}
            actionTitle={t("gate.createFamily")}
            onAction={() => router.push("/(app)/onboarding")}
          />
        </Screen>
      );
    }
    const shown = toDisplayError(family.error, t("common.loadFailed"));
    return (
      <Screen>
        <GateMessage
          title={t("gate.errorTitle")}
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={() => void family.refetch()}
        />
      </Screen>
    );
  }

  return <Shell bare={isOnboarding} />;
}

function Shell({ bare }: { bare: boolean }) {
  const { t } = useI18n();
  const seedLocale = useSeedLocale();
  const desktop = useIsDesktop();
  const router = useRouter();
  const createNote = useCreateNote();

  const [view, setView] = useState<ListView>("all");
  const [notebookId, setNotebookId] = useState("");
  const [paletteVisible, setPaletteVisible] = useState(false);
  const [captureVisible, setCaptureVisible] = useState(false);
  const [density, setDensity] = useState<"cards" | "dense">("cards");
  const [sort, setSort] = useState<NoteSort>(NoteSort.UPDATED);
  const [showArchivedNotebooks, setShowArchivedNotebooks] = useState(false);
  const [focus, setFocus] = useState(false);
  const [panel, setPanel] = useState<SidePanel>("none");
  const [shortcutsVisible, setShortcutsVisible] = useState(false);
  const pathname = usePathname();
  const onNote = pathname.startsWith("/note/");
  const shortcutGroups = useShortcutGroups();

  const notebooks = useNotebooks(showArchivedNotebooks, seedLocale);

  const select = useCallback((next: ListView, id = "") => {
    setView(next);
    setNotebookId(id);
    setShowArchivedNotebooks((current) => next === "archive" || (next === "notebook" && current));
  }, []);

  const newNote = useCallback(
    (title = "") => {
      createNote.mutate(
        { notebookId, title: newNoteTitle(title, t("common.untitled")), blocks: [makeBlock()] },
        { onSuccess: (note) => note && router.push(`/(app)/note/${note.id}`) },
      );
    },
    [createNote, notebookId, router, t],
  );

  const captures = useCaptureQueue();
  const offline = useOffline();
  const createTitled = async (typed: string) => {
    const { title, rest } = splitTitle(typed, TITLE_LIMIT);
    const blocks = [makeBlock({ text: rest })];
    if (!offline || offline.snapshot().broken) {
      const note = await createNote.mutateAsync({ notebookId, title, blocks });
      if (note) router.push(`/(app)/note/${note.id}`);
      return;
    }
    const clientId = await captures.capture({ notebookId, title, blocks });
    void captures.flush().then(() => {
      const id = offline.created.get(clientId);
      if (id) router.push(`/(app)/note/${id}`);
    });
  };

  const openPalette = useCallback(() => setPaletteVisible(true), []);
  const openCapture = useCallback(() => setCaptureVisible(true), []);
  const closeCapture = useCallback(() => setCaptureVisible(false), []);

  const openShortcuts = useCallback(() => setShortcutsVisible(true), []);
  useEffect(() => {
    if (!onNote) setFocus(false);
  }, [onNote]);
  useDesktopShortcuts({
    onPalette: openPalette,
    onNewNote: () => newNote(),
    onFocus: () => {
      if (desktop && onNote) setFocus((on) => !on);
    },
    onShortcuts: () => {
      if (desktop && !bare) setShortcutsVisible(true);
    },
    onLeaveFocus: () => {
      if (!(focus && desktop && onNote) || dialogOpen()) return false;
      setFocus(false);
      return true;
    },
  });
  const inFocus = focus && desktop && onNote;

  const value = useMemo<ShellValue>(
    () => ({
      view,
      notebookId,
      select,
      openPalette,
      openCapture,
      closeCapture,
      captureVisible,
      newNote,
      density,
      setDensity,
      sort,
      setSort,
      notebooks: notebooks.data ?? [],
      focus: inFocus,
      setFocus,
      panel,
      setPanel,
      openShortcuts,
    }),
    [
      view,
      notebookId,
      select,
      openPalette,
      openCapture,
      closeCapture,
      captureVisible,
      newNote,
      density,
      sort,
      notebooks.data,
      inFocus,
      panel,
      openShortcuts,
    ],
  );

  return (
    <ShellContext.Provider value={value}>
      {desktop ? <DesktopShell bare={bare} /> : <MobileTabs />}
      <Palette
        visible={paletteVisible && !bare}
        onClose={() => setPaletteVisible(false)}
        onOpenNote={(id) => router.push(`/(app)/note/${id}`)}
        onOpenNotebook={(id) => {
          select("notebook", id);
          router.push(`/(app)/notebook/${id}`);
        }}
        onCreateNote={createTitled}
      />
      {desktop && !bare ? (
        <ShortcutList
          visible={shortcutsVisible}
          title={t("shortcuts.title")}
          closeLabel={t("common.close")}
          groups={shortcutGroups}
          onClose={() => setShortcutsVisible(false)}
        />
      ) : null}
      {desktop && !bare ? (
        <CaptureSheet visible={captureVisible} onClose={closeCapture} notebooks={notebooks.data ?? []} defaultNotebookId={notebookId} />
      ) : null}
    </ShellContext.Provider>
  );
}


function DesktopShell({ bare }: { bare: boolean }) {
  const panes = usePaneFit();
  return (
    <View className="flex-1 flex-row bg-bg">
      {bare || !panes.rail ? null : <RailSidebar />}
      {panes.list && !bare ? <NoteListPane /> : null}
      <View className="min-w-0 flex-1">
        <Slot />
      </View>
    </View>
  );
}

export function RailSidebar() {
  const { t } = useI18n();
  const shell = useShell();
  const router = useRouter();
  const all = useNotes({});
  const shared = useNotes({ sharedOnly: true });
  const { members } = useMemberDirectory();

  const createNotebook = useCreateNotebook();
  const updateNotebook = useUpdateNotebook();
  const deleteNotebook = useDeleteNotebook();

  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Notebook | null>(null);
  const [menuFor, setMenuFor] = useState<Notebook | null>(null);
  const [deleting, setDeleting] = useState<Notebook | null>(null);

  const tree = useMemo(() => buildTree(shell.notebooks), [shell.notebooks]);

  const failed = createNotebook.isError || updateNotebook.isError || deleteNotebook.isError;

  return (
    <Rail
      className="flex-none gap-3.5 px-3 py-lg"
      style={{ width: PANE.rail }}
    >
      <View className="flex-row items-center gap-2.25 px-xs">
        <View className="h-[22px] w-[22px] items-center justify-center rounded-xl border border-accent">
          <Text className="font-fig-semi text-11 text-accent-700">C</Text>
        </View>
        <Text className="font-fig-med text-15 text-fg">Commonplace</Text>
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={shell.openPalette}
        className="h-[32px] flex-row items-center gap-sm rounded-xl border border-neutral-300 bg-surface px-2.5"
      >
        <Icon name="magnifying-glass" size={14} color={organic.neutral[700]} />
        <Text className="font-fig text-13 text-neutral-700">{t("rail.search")}</Text>
        <View className="ml-auto">
          <Kbd hidden>{shortcut("K")}</Kbd>
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={() => shell.newNote()}
        className="h-[34px] flex-row items-center justify-center gap-1.75 rounded-xl border border-accent"
      >
        <Icon name="plus" size={14} color={organic.accent.DEFAULT} />
        <Text className="font-fig-med text-13 text-accent-700">{t("rail.newNote")}</Text>
        <Kbd hidden>{shortcut("N")}</Kbd>
      </Pressable>

      <View className="gap-0.25">
        <RailRow
          icon="notebook"
          label={t("rail.allNotes")}
          count={all.data?.length}
          active={shell.view === "all"}
          onPress={() => {
            shell.select("all");
            router.push("/(app)");
          }}
        />
        <RailRow
          icon="users-three"
          label={t("rail.sharedWithMe")}
          count={shared.data?.length}
          active={shell.view === "shared"}
          onPress={() => {
            shell.select("shared");
            router.push("/(app)/shared");
          }}
        />
        <RailRow
          icon="clock-counter-clockwise"
          label={t("rail.recent")}
          active={shell.view === "recent"}
          onPress={() => {
            shell.select("recent");
            router.push("/(app)");
          }}
        />
        <RailRow
          icon="star"
          label={t("rail.starred")}
          active={shell.view === "starred"}
          onPress={() => {
            shell.select("starred");
            router.push("/(app)");
          }}
        />
      </View>

      <View className="my-0.5">
        <Divider />
      </View>

      <View className="flex-row items-center px-2.5">
        <Text className="font-fig-semi text-10 uppercase text-neutral-700" style={{ letterSpacing: 1 }}>
          {t("rail.notebooks")}
        </Text>
        <View className="ml-auto">
          <MiniButton icon="plus" label={t("rail.newNotebook")} size={13} onPress={() => setCreating(true)} />
        </View>
      </View>

      <ScrollView className="grow-0" showsVerticalScrollIndicator={false}>
        <View className="gap-0.25">
          {tree.map((node) => (
            <View key={node.notebook.id}>
              <RailRow
                icon="folder-simple"
                iconColor={organic.accent[600]}
                label={node.notebook.name}
                count={node.notebook.noteCount}
                active={shell.view === "notebook" && shell.notebookId === node.notebook.id}
                onPress={() => {
                  shell.select("notebook", node.notebook.id);
                  router.push(`/(app)/notebook/${node.notebook.id}`);
                }}
                onMenu={() => setMenuFor(node.notebook)}
              />
              {node.children.map((child) => (
                <RailRow
                  key={child.id}
                  label={child.name}
                  nested
                  count={child.noteCount}
                  active={shell.view === "notebook" && shell.notebookId === child.id}
                  onPress={() => {
                    shell.select("notebook", child.id);
                    router.push(`/(app)/notebook/${child.id}`);
                  }}
                  onMenu={() => setMenuFor(child)}
                />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>

      <RailRow
        icon="archive"
        label={t("rail.archive")}
        active={shell.view === "archive"}
        onPress={() => {
          shell.select("archive");
          router.push("/(app)");
        }}
      />
      <RailRow icon="file-text" label={t("templates.title")} onPress={() => router.push("/(app)/templates")} />
      <RailRow icon="trash" label={t("trash.title")} onPress={() => router.push("/(app)/trash")} />
      <RailRow icon="text-aa" label={t("shortcuts.title")} onPress={shell.openShortcuts} />

      {failed ? (
        <Text className="px-2.5 font-fig text-11 text-neutral-700">
          {t("rail.notebookFailed")}
        </Text>
      ) : null}

      <NotebookDialog
        key={creating ? "create-open" : "create-closed"}
        visible={creating}
        title={t("rail.createNotebook")}
        confirmLabel={t("rail.create")}
        initialName=""
        busy={createNotebook.isPending}
        onClose={() => setCreating(false)}
        onSubmit={(name) => {
          createNotebook.mutate({ name });
          setCreating(false);
        }}
      />

      <NotebookDialog
        key={renaming?.id ?? "rename"}
        visible={renaming !== null}
        title={t("rail.renameNotebook")}
        confirmLabel={t("rail.rename")}
        initialName={renaming?.name ?? ""}
        busy={updateNotebook.isPending}
        onClose={() => setRenaming(null)}
        onSubmit={(name) => {
          if (renaming) {
            updateNotebook.mutate({
              notebookId: renaming.id,
              name,
              parentId: renaming.parentId,
              archived: renaming.archived,
            });
          }
          setRenaming(null);
        }}
      />

      <ActionSheet
        visible={menuFor !== null}
        title={menuFor?.name ?? t("rail.notebookActions")}
        onClose={() => setMenuFor(null)}
        actions={
          menuFor
            ? [
                {
                  key: "rename",
                  label: t("rail.rename"),
                  icon: "pencil-simple",
                  onPress: () => setRenaming(menuFor),
                },
                {
                  key: "archive",
                  label: menuFor.archived ? t("rail.restoreNotebook") : t("rail.archiveNotebook"),
                  icon: "archive",
                  onPress: () =>
                    updateNotebook.mutate({
                      notebookId: menuFor.id,
                      name: menuFor.name,
                      parentId: menuFor.parentId,
                      archived: !menuFor.archived,
                    }),
                },
                {
                  key: "delete",
                  label: t("rail.deleteNotebook"),
                  icon: "trash",
                  tone: "danger",
                  onPress: () => setDeleting(menuFor),
                },
              ]
            : []
        }
      />

      <ActionSheet
        visible={deleting !== null}
        title={t("rail.deleteNotebookConfirm")}
        onClose={() => setDeleting(null)}
        actions={[
          {
            key: "confirm",
            label: t("rail.deleteNotebook"),
            icon: "trash",
            tone: "danger",
            onPress: () => {
              if (!deleting) return;
              deleteNotebook.mutate(deleting.id);
              if (shell.notebookId === deleting.id) shell.select("all");
            },
          },
        ]}
      />

      <View className="mt-auto flex-row items-center gap-sm px-2.5 pt-sm">
        <AvatarStack names={members.map((m) => m.displayName || m.email)} size={22} max={3} />
        <Text className="font-fig text-11 text-neutral-700">
          {t("rail.familyCount", { count: members.length })}
        </Text>
        <View className="ml-auto">
          <IconButton
            icon="gear-six"
            label={t("rail.settings")}
            size={15}
            color={organic.neutral[700]}
            onPress={() => router.push("/(app)/settings")}
          />
        </View>
      </View>
    </Rail>
  );
}

function RailRow({
  icon,
  iconColor,
  label,
  count,
  active = false,
  nested = false,
  onPress,
  onMenu,
}: {
  icon?: IconName;
  iconColor?: string;
  label: string;
  count?: number;
  active?: boolean;
  nested?: boolean;
  onPress: () => void;
  onMenu?: () => void;
}) {
  const { t } = useI18n();
  return (
    <View
      className={`h-[30px] flex-row items-center gap-2.25 rounded-xl ${nested ? "pl-5.5 pr-2.5" : "px-2.5"}`}
      style={active ? { backgroundColor: organic.accent[100] } : undefined}
    >
      <Pressable
        {...pressA11y("button", { current: active })}
        onPress={onPress}
        onLongPress={onMenu}
        className="min-w-0 flex-1 flex-row items-center gap-2.25 self-stretch"
      >
        {icon ? (
          <Icon
            name={icon}
            size={15}
            color={active ? organic.accent[700] : (iconColor ?? organic.neutral[700])}
            weight={active ? "fill" : "regular"}
          />
        ) : nested ? (
          <View className="h-1.25 w-1.25 rounded-full bg-neutral-600" />
        ) : null}
        <Text
          numberOfLines={1}
          className={`shrink font-fig text-13 ${active ? "text-accent-800" : "text-neutral-700"}`}
        >
          {label}
        </Text>
        {typeof count === "number" && count > 0 ? (
          <Text className="ml-auto font-fig text-11 text-neutral-600">{count}</Text>
        ) : null}
      </Pressable>
      {onMenu ? <MiniButton icon="dots-three" label={t("rail.notebookActions")} size={14} onPress={onMenu} /> : null}
    </View>
  );
}

function MiniButton({
  icon,
  label,
  size,
  onPress,
}: {
  icon: IconName;
  label: string;
  size: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      className="h-[20px] w-[20px] items-center justify-center rounded-md"
    >
      <Icon name={icon} size={size} color={organic.neutral[600]} />
    </Pressable>
  );
}


const SCRIM = { backgroundColor: organic.text, opacity: 0.35 } as const;

export interface SheetAction {
  key: string;
  label: string;
  icon?: IconName;
  selected?: boolean;
  tone?: "default" | "danger";
  onPress: () => void;
}

export function ActionSheet({
  visible,
  title,
  actions,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  actions: readonly SheetAction[];
  onClose: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} {...dialogName(title)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        onPress={onClose}
        className="absolute inset-0"
        style={SCRIM}
      />
      <View className="flex-1 items-center justify-center px-xl" pointerEvents="box-none">
        <View className="w-full max-w-[320px] gap-1.5 rounded-2xl bg-surface px-2.5 py-3 shadow-card">
          <Text className="px-sm pb-0.5 font-fig text-12 leading-[18px] text-neutral-700">
            {title}
          </Text>
          {children}
          {actions.map((action) => (
            <Pressable
              key={action.key}
              testID={`action-${action.key}`}
              {...pressA11y("button", { selected: action.selected ?? false })}
              accessibilityLabel={action.label}
              onPress={() => {
                onClose();
                action.onPress();
              }}
              className="h-[36px] flex-row items-center gap-2.5 rounded-xl px-sm"
            >
              {action.icon ? (
                <Icon
                  name={action.icon}
                  size={15}
                  color={action.tone === "danger" ? organic.danger : organic.accent[600]}
                />
              ) : null}
              <Text
                className={`font-fig text-13.5 ${
                  action.tone === "danger" ? "text-error" : "text-fg"
                }`}
              >
                {action.label}
              </Text>
              {action.selected ? (
                <View className="ml-auto">
                  <Icon name="check" size={13} color={organic.accent.DEFAULT} />
                </View>
              ) : null}
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.cancel")}
            onPress={onClose}
            className="h-[34px] items-center justify-center rounded-xl"
          >
            <Text className="font-fig text-13 text-neutral-700">{t("common.cancel")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function NotebookDialog({
  visible,
  title,
  confirmLabel,
  initialName,
  busy,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  confirmLabel: string;
  initialName: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} {...dialogName(title)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.close")}
        onPress={onClose}
        className="absolute inset-0"
        style={SCRIM}
      />
      <View className="flex-1 items-center justify-center px-xl" pointerEvents="box-none">
        <View className="w-full max-w-[320px] gap-3 rounded-2xl bg-surface p-lg shadow-card">
          <Text className="font-fig-med text-15 text-fg">{title}</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            autoFocus
            placeholder={t("rail.notebookNamePlaceholder")}
            placeholderTextColor={organic.neutral[600]}
            accessibilityLabel={t("rail.notebookName")}
            onSubmitEditing={() => {
              if (name.trim() !== "") onSubmit(name.trim());
            }}
            className="rounded-xl border border-neutral-300 px-3 py-2.25 font-fig text-14 text-fg"
          />
          <View className="flex-row items-center gap-sm">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.cancel")}
              onPress={onClose}
              className="rounded-xl border border-neutral-300 px-3.5 py-2.25"
            >
              <Text className="font-fig-med text-13 text-neutral-900">{t("common.cancel")}</Text>
            </Pressable>
            <View className="ml-auto">
              <PrimaryButton
                className="px-xl"
                title={confirmLabel}
                disabled={busy || name.trim() === ""}
                onPress={() => onSubmit(name.trim())}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

interface TreeNode {
  notebook: Notebook;
  children: Notebook[];
}

function buildTree(notebooks: readonly Notebook[]): TreeNode[] {
  const roots = notebooks.filter((n) => n.parentId === "");
  return roots.map((notebook) => ({
    notebook,
    children: notebooks.filter((n) => n.parentId === notebook.id),
  }));
}

function NoteListPane() {
  const { t } = useI18n();
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const notes = useNotes(filtersFor(shell.view, shell.notebookId, shell.sort));
  const selectedId = pathname.startsWith("/note/") ? pathname.slice("/note/".length) : "";
  const rows = notes.data ?? [];
  const status = useSyncStatus();

  const notebook = shell.notebooks.find((n) => n.id === shell.notebookId);
  const title = shell.view === "notebook" ? (notebook?.name ?? t("list.title")) : headingFor(shell.view, t);

  return (
    <Pane
      tone="list"
      className="flex-none border-x border-neutral-300"
      style={{ width: PANE.list }}
    >
      <View className="flex-row items-center gap-sm px-lg pb-3 pt-lg">
        <Text className="font-fig-med text-17 text-fg">{title}</Text>
        <Text className="font-fig text-11 text-neutral-600">
          {t("list.noteCount", { count: rows.length })}
        </Text>
        <View className="ml-auto flex-row items-center gap-0.5">
          <SortButton />
          {
}
          <IconButton
            icon={shell.density === "dense" ? "list-bullets" : "rows"}
            label={t("list.density")}
            size={15}
            color={organic.neutral[700]}
            onPress={() => shell.setDensity(shell.density === "dense" ? "cards" : "dense")}
          />
          <IconButton
            icon="funnel-simple"
            label={t("list.filter")}
            size={15}
            color={organic.neutral[700]}
            onPress={shell.openPalette}
          />
        </View>
      </View>

      {status ? <StatusStrip label={status.label} tone={status.tone} onPress={status.press} /> : null}

      <NoteListBody
        notes={rows}
        loading={notes.isPending}
        onEndReached={() => {
          if (notes.hasNextPage && !notes.isFetchingNextPage) void notes.fetchNextPage();
        }}
        loadingMore={notes.isFetchingNextPage}
        density={shell.density}
        selectedId={selectedId}
        onOpen={(id) => router.push(`/(app)/note/${id}`)}
        emptyTitle={emptyTitleFor(shell.view, t)}
        emptyBody={emptyBodyFor(shell.view, t)}
        onNewNote={() => shell.newNote()}
      />
    </Pane>
  );
}

function SortButton() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        icon="sort-ascending"
        label={t("list.sort")}
        size={15}
        color={organic.neutral[700]}
        onPress={() => setOpen(true)}
      />
      <SortSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function SortSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const shell = useShell();
  return (
    <ActionSheet
      visible={visible}
      title={t("list.sortBy")}
      onClose={onClose}
      actions={SORT_OPTIONS.map((option) => ({
        key: String(option.sort),
        label: t(option.labelKey),
        selected: shell.sort === option.sort,
        onPress: () => shell.setSort(option.sort),
      }))}
    />
  );
}

function headingFor(view: ListView, t: Translate): string {
  if (view === "shared") return t("rail.sharedWithMe");
  if (view === "starred") return t("rail.starred");
  if (view === "recent") return t("rail.recent");
  if (view === "archive") return t("rail.archive");
  return t("list.title");
}

function emptyTitleFor(view: ListView, t: Translate): string {
  if (view === "shared") return t("list.emptySharedTitle");
  if (view === "archive") return t("list.emptyArchiveTitle");
  return t("list.emptyTitle");
}

function emptyBodyFor(view: ListView, t: Translate): string {
  if (view === "shared") return t("list.emptySharedBody");
  if (view === "archive") return t("list.emptyArchiveBody");
  return t("list.emptyBody");
}


export interface NoteListBodyProps {
  notes: readonly Note[];
  loading: boolean;
  density: "cards" | "dense";
  selectedId?: string;
  onOpen: (noteId: string) => void;
  emptyTitle: string;
  emptyBody: string;
  onNewNote?: () => void;
  queued?: readonly QueuedNote[];
  onEndReached?: () => void;
  loadingMore?: boolean;
}

export function NoteListBody({
  notes,
  loading,
  density,
  selectedId = "",
  onOpen,
  emptyTitle,
  emptyBody,
  onNewNote,
  queued = [],
  onEndReached,
  loadingMore = false,
}: NoteListBodyProps) {
  const { t } = useI18n();
  const { nameOf } = useMemberDirectory();

  if (loading) {
    return (
      <View className="items-center py-10">
        <ActivityIndicator color={organic.accent.DEFAULT} />
      </View>
    );
  }

  if (notes.length === 0 && queued.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        body={emptyBody}
        action={onNewNote ? { label: t("list.newNote"), onPress: onNewNote } : undefined}
      />
    );
  }

  const rows = buildListRows(queued, groupByRecency(notes, t), density === "dense");

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row.key}
      showsVerticalScrollIndicator={false}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.6}
      initialNumToRender={14}
      windowSize={7}
      maxToRenderPerBatch={12}
      removeClippedSubviews
      ListFooterComponent={
        loadingMore ? (
          <View className="items-center py-4">
            <ActivityIndicator color={organic.accent.DEFAULT} />
          </View>
        ) : undefined
      }
      renderItem={({ item: row }) => {
        if (row.kind === "queued") {
          return (
            <View className="border-b border-neutral-300 px-lg py-3.25">
              <View className="flex-row items-center gap-1.75">
                <Text className="font-fig-med text-14 text-fg" numberOfLines={1}>
                  {row.item.title || t("common.untitled")}
                </Text>
                <View className="ml-auto h-[7px] w-[7px] rounded-full bg-neutral-600" />
              </View>
              <Text className="pt-xs font-fig text-11 text-neutral-600">
                {t("list.notSynced")}
              </Text>
            </View>
          );
        }
        if (row.kind === "header") {
          return (
            <Text className="px-lg pb-xs pt-3.5 font-fig-semi text-10 uppercase text-neutral-600" style={{ letterSpacing: 1 }}>
              {row.label}
            </Text>
          );
        }
        const note = row.note;
        return density === "dense" ? (
          <DenseRow note={note} selected={note.id === selectedId} onPress={() => onOpen(note.id)} />
        ) : (
          <CardRow
            note={note}
            editorName={nameOf(note.lastEditedByUserId)}
            selected={note.id === selectedId}
            onPress={() => onOpen(note.id)}
          />
        );
      }}
    />
  );
}

function CardRow({
  note,
  editorName,
  selected,
  onPress,
}: {
  note: Note;
  editorName: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const { relative } = useDates();
  return (
    <Pressable
      {...pressA11y("button", { current: selected })}
      onPress={onPress}
      className="gap-1.25 border-b border-neutral-300 px-lg py-3.25"
      style={
        selected
          ? {
              backgroundColor: organic.accent[100],
              borderLeftWidth: 2,
              borderLeftColor: organic.accent.DEFAULT,
            }
          : undefined
      }
    >
      <View className="flex-row items-center gap-1.75">
        <Text numberOfLines={1} className="shrink font-fig-med text-14 text-fg">
          {note.title || t("common.untitled")}
        </Text>
        {note.starred ? (
          <Icon name="star" size={12} color={organic.accent.DEFAULT} weight="fill" />
        ) : null}
        {note.shared ? (
          <View className="ml-auto">
            <Icon name="users" size={12} color={organic.accent[600]} />
          </View>
        ) : null}
      </View>

      {note.preview !== "" ? (
        <Text numberOfLines={2} className="font-fig text-12 leading-[18px] text-neutral-700">
          {note.preview}
        </Text>
      ) : null}

      <View className="flex-row items-center gap-1.75">
        {editorName !== "" ? <Avatar name={editorName} size={16} /> : null}
        <Text className="font-fig text-11 text-neutral-600">
          {editorName !== ""
            ? t("note.editedBy", { who: firstName(editorName), when: relative(note.updatedAt) })
            : relative(note.updatedAt)}
        </Text>
        {note.taskTotal > 0 ? (
          <View className="ml-auto flex-row items-center gap-xs">
            <Icon name="check-square" size={12} color={organic.neutral[600]} />
            <Text className="font-fig text-11 text-neutral-600">
              {note.taskDone}/{note.taskTotal}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

function DenseRow({ note, selected, onPress }: { note: Note; selected: boolean; onPress: () => void }) {
  const { t } = useI18n();
  const { stamp } = useDates();
  return (
    <Pressable
      {...pressA11y("button", { current: selected })}
      onPress={onPress}
      className="h-[30px] flex-row items-center gap-sm px-lg"
      style={selected ? { backgroundColor: organic.accent[100] } : undefined}
    >
      <Text numberOfLines={1} className="shrink font-fig text-13 text-fg">
        {note.title || t("common.untitled")}
      </Text>
      {note.starred ? <Icon name="star" size={11} color={organic.accent.DEFAULT} weight="fill" /> : null}
      <Text className="ml-auto font-fig text-11 text-neutral-600">{stamp(note.updatedAt)}</Text>
    </Pressable>
  );
}

interface RecencyGroup {
  label: string;
  notes: Note[];
}

function groupByRecency(notes: readonly Note[], t: Translate): RecencyGroup[] {
  const now = Date.now();
  const buckets: Record<string, Note[]> = { today: [], week: [], older: [] };
  for (const note of notes) buckets[bucket(note.updatedAt, now)]?.push(note);
  return [
    { label: t("list.today"), notes: buckets.today ?? [] },
    { label: t("list.thisWeek"), notes: buckets.week ?? [] },
    { label: t("list.older"), notes: buckets.older ?? [] },
  ].filter((group) => group.notes.length > 0);
}

export function firstName(name: string): string {
  return name.split(" ")[0] ?? name;
}


function MobileTabs() {
  const { t } = useI18n();
  const tabScreenOptions = useTabScreenOptions();
  return (
    <Tabs screenOptions={tabScreenOptions} backBehavior="history">
      <Tabs.Screen name="index" options={{ tabBarButtonTestID: "tab-home", title: t("tabs.notes"), tabBarIcon: tabIcon("notebook") }} />
      <Tabs.Screen
        name="search"
        options={{ tabBarButtonTestID: "tab-search", title: t("tabs.search"), tabBarIcon: tabIcon("magnifying-glass") }}
      />
      <Tabs.Screen
        name="shared"
        options={{ tabBarButtonTestID: "tab-shared", title: t("tabs.shared"), tabBarIcon: tabIcon("users-three") }}
      />
      <Tabs.Screen
        name="settings"
        options={{ tabBarButtonTestID: "tab-settings", title: t("tabs.settings"), tabBarIcon: tabIcon("gear-six") }}
      />
      <Tabs.Screen name="onboarding" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
      <Tabs.Screen name="connected-accounts" options={hiddenTabOptions} />
      <Tabs.Screen name="approve-device" options={hiddenTabOptions} />
      <Tabs.Screen name="notebook/[id]" options={hiddenTabOptions} />
      {
}
      <Tabs.Screen name="archive" options={hiddenTabOptions} />
      <Tabs.Screen name="trash" options={hiddenTabOptions} />
      <Tabs.Screen name="templates" options={hiddenTabOptions} />
      <Tabs.Screen name="share" options={hiddenTabOptions} />
      <Tabs.Screen name="history/[id]" options={hiddenTabOptions} />
      <Tabs.Screen name="capture" options={hiddenTabOptions} />
      {}
      <Tabs.Screen name="note/[id]" options={{ ...hiddenTabOptions, tabBarStyle: { display: "none" } }} />
    </Tabs>
  );
}

export function MobileListHeader({
  title,
  count,
  archiveLink = false,
}: {
  title: string;
  count: number;
  archiveLink?: boolean;
}) {
  const { t } = useI18n();
  const shell = useShell();
  const router = useRouter();
  const [sorting, setSorting] = useState(false);
  const sortKey =
    SORT_OPTIONS.find((option) => option.sort === shell.sort)?.labelKey ?? "list.sortUpdated";
  return (
    <>
      <ListHeader
        title={title}
        count={count}
        actions={
          <>
            <Chip label={t(sortKey)} onPress={() => setSorting(true)} active tone="accent2" />
            <Chip
              label={shell.density === "dense" ? t("list.dense") : t("list.cards")}
              onPress={() => shell.setDensity(shell.density === "dense" ? "cards" : "dense")}
              active
              tone="accent2"
            />
            {archiveLink ? (
              <IconButton
                icon="archive"
                label={t("rail.archive")}
                size={17}
                color={organic.neutral[700]}
                onPress={() => router.push("/(app)/archive")}
              />
            ) : null}
          </>
        }
      />
      <SortSheet visible={sorting} onClose={() => setSorting(false)} />
    </>
  );
}
