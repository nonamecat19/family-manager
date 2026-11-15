import { useNotes } from "@fm/api";
import { useAuth } from "@fm/auth";
import type { Note } from "@fm/sdk/notes/v1/notes_pb";
import type { HomeAction, HomeNote, NotesHomeProps } from "@fm/ui/notes";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { useDates, useI18n, type Translate, type TranslationKey } from "../i18n/index.ts";
import { useCaptureQueue, useSyncStatus } from "../offline/index.ts";
import { useMemberDirectory } from "../share/members.ts";
import { arrangeHome, HOME_FILTERS, homeQuery, type HomeFilterKey, type Recency } from "./feed.ts";

const FILTER_LABEL: Record<HomeFilterKey, TranslationKey> = {
  all: "home.filterAll",
  mine: "home.filterMine",
  shared: "home.filterShared",
  starred: "home.filterStarred",
  inbox: "home.filterInbox",
};

const RECENCY_LABEL: Record<Recency, TranslationKey> = {
  today: "list.today",
  week: "list.thisWeek",
  older: "list.older",
};

const MINE_SCREENFUL = 12;

export type HomeFeed = Omit<NotesHomeProps, "capture" | "notice">;

export interface HomeFeedOptions {
  title: string;
  notebookId?: string;
  enabled?: boolean;
  sort?: number;
  actions?: HomeAction[];
}

export function useHomeFeed({ title, notebookId = "", enabled = true, sort, actions }: HomeFeedOptions): HomeFeed {
  const { t } = useI18n();
  const { relative } = useDates();
  const router = useRouter();
  const { claims } = useAuth();
  const userId = claims?.userId ?? "";
  const { nameOf } = useMemberDirectory();
  const status = useSyncStatus();
  const queue = useCaptureQueue();
  const [filter, setFilter] = useState<HomeFilterKey>("all");
  const offered = notebookId === "" ? HOME_FILTERS : HOME_FILTERS.filter((key) => key !== "inbox");

  const listed = useNotes({ ...homeQuery(filter, notebookId), sort }, { enabled });
  const pinning = filter === "all" || filter === "mine";
  const starred = useNotes({ ...homeQuery("starred", notebookId), sort }, { enabled: enabled && pinning });
  const arranged = arrangeHome(listed.data ?? [], pinning ? (starred.data ?? []) : [], filter, userId);

  const shown = arranged.pinned.length + arranged.groups.reduce((sum, group) => sum + group.notes.length, 0);
  const thin = filter === "mine" && shown < MINE_SCREENFUL;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = listed;
  useEffect(() => {
    if (thin && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [thin, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const open = (id: string) => router.push(`/(app)/note/${id}`);
  const row = (note: Note): HomeNote => {
    const editor = nameOf(note.lastEditedByUserId);
    const when = relative(note.updatedAt);
    return {
      key: note.id,
      title: note.title || t("common.untitled"),
      preview: note.preview || undefined,
      meta: editor !== "" && note.lastEditedByUserId !== userId ? t("note.editedBy", { who: firstName(editor), when }) : when,
      access: note.shared ? "shared" : "private",
      accessLabel: note.shared ? t("home.shared") : t("home.private"),
      progress:
        note.taskTotal > 0
          ? { done: note.taskDone, total: note.taskTotal, label: t("widgets.checklistProgress", { done: note.taskDone, total: note.taskTotal }) }
          : undefined,
      onPress: () => open(note.id),
    };
  };

  const waiting = filter === "shared" || filter === "starred" ? [] : queue.queued.filter((item) => item.notebookId === notebookId || (notebookId === "" && filter !== "inbox"));
  const queuedRows: HomeNote[] = waiting.map((item) => ({
    key: `queued:${item.clientId}`,
    title: item.title || t("common.untitled"),
    meta: t("list.notSynced"),
    access: "private",
    accessLabel: t("home.private"),
  }));

  const sections = [
    ...(queuedRows.length > 0 ? [{ key: "queued", title: t("settings.offlineQueue"), notes: queuedRows }] : []),
    ...arranged.groups.map((group) => ({ key: group.key, title: t(RECENCY_LABEL[group.key]), notes: group.notes.map(row) })),
  ];

  return {
    title,
    countLabel: hasNextPage ? "" : t("list.noteCount", { count: shown }),
    actions,
    filtersLabel: t("home.filters"),
    filters: offered.map((key) => ({
      key,
      label: t(FILTER_LABEL[key]),
      active: filter === key,
      onPress: () => setFilter(key),
      testID: `home-filter-${key}`,
    })),
    status: status ? { label: status.label, tone: status.tone, onPress: status.press } : undefined,
    pinnedLabel: t("home.pinned"),
    pinned: arranged.pinned.map((note) => {
      const { key, title: name, preview, progress, access, accessLabel, onPress } = row(note);
      return { key, title: name, preview, progress, access, accessLabel, onPress: onPress ?? (() => open(note.id)) };
    }),
    sections,
    loading: (listed.isPending || (thin && shown === 0 && hasNextPage)) && queuedRows.length === 0,
    loadingLabel: t("home.loading"),
    loadingMore: listed.isFetchingNextPage,
    onEndReached: () => {
      if (listed.hasNextPage && !listed.isFetchingNextPage) void listed.fetchNextPage();
    },
    empty: emptyFor(filter, t),
  };
}

function emptyFor(filter: HomeFilterKey, t: Translate) {
  if (filter === "shared") return { title: t("list.emptySharedTitle"), body: t("list.emptySharedBody") };
  if (filter === "starred") return { title: t("home.emptyStarredTitle"), body: t("home.emptyStarredBody") };
  if (filter === "inbox") return { title: t("home.emptyInboxTitle"), body: t("home.emptyInboxBody") };
  return { title: t("list.emptyTitle"), body: t("list.emptyBody") };
}

function firstName(name: string): string {
  return name.split(" ")[0] ?? name;
}
