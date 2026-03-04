import { useCreateNotebook, useDeleteNotebook, useUpdateNotebook } from "@fm/api";
import type { Notebook } from "@fm/sdk/notes/v1/notes_pb";
import type { ActionSheetProps } from "@fm/ui/notes-app";
import type { NameDialogProps, NotesRailProps, RailNotebook } from "@fm/ui/notes";
import { useRouter } from "expo-router";
import { useState } from "react";

import { useI18n } from "../i18n/index.ts";
import { useMemberDirectory } from "../share/members.ts";
import { shortcut } from "../shortcuts.ts";
import { useShell } from "./context.ts";

export interface Rail {
  rail: NotesRailProps;
  create: NameDialogProps;
  rename: NameDialogProps;
  menu: ActionSheetProps;
  remove: ActionSheetProps;
}

export function useRail(): Rail {
  const { t } = useI18n();
  const shell = useShell();
  const router = useRouter();
  const { members } = useMemberDirectory();

  const createNotebook = useCreateNotebook();
  const updateNotebook = useUpdateNotebook();
  const deleteNotebook = useDeleteNotebook();

  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Notebook | null>(null);
  const [menuFor, setMenuFor] = useState<Notebook | null>(null);
  const [deleting, setDeleting] = useState<Notebook | null>(null);

  const failed = createNotebook.isError || updateNotebook.isError || deleteNotebook.isError;
  const active = (id: string) => shell.view === "notebook" && shell.notebookId === id;
  const byId = (id: string) => shell.notebooks.find((n) => n.id === id) ?? null;

  const notebooks: RailNotebook[] = shell.notebooks
    .filter((n) => n.parentId === "")
    .map((notebook) => ({
      id: notebook.id,
      name: notebook.name,
      count: notebook.noteCount,
      active: active(notebook.id),
      children: shell.notebooks
        .filter((n) => n.parentId === notebook.id)
        .map((child) => ({ id: child.id, name: child.name, count: child.noteCount, active: active(child.id) })),
    }));

  const go = (view: "archive", path: "/(app)") => {
    shell.select(view);
    router.push(path);
  };

  return {
    rail: {
      searchLabel: t("rail.search"),
      searchShortcut: shortcut("K"),
      onSearch: shell.openPalette,
      notebooksLabel: t("rail.notebooks"),
      newNotebookLabel: t("rail.newNotebook"),
      notebookMenuLabel: t("rail.notebookActions"),
      notebooks,
      onNewNotebook: () => setCreating(true),
      onOpenNotebook: (id) => {
        shell.select("notebook", id);
        router.push(`/(app)/notebook/${id}`);
      },
      onNotebookMenu: (id) => setMenuFor(byId(id)),
      links: [
        { key: "archive", icon: "archive", label: t("rail.archive"), active: shell.view === "archive", onPress: () => go("archive", "/(app)") },
        { key: "templates", icon: "file-text", label: t("templates.title"), onPress: () => router.push("/(app)/templates") },
        { key: "trash", icon: "trash", label: t("trash.title"), onPress: () => router.push("/(app)/trash") },
        { key: "shortcuts", icon: "text-aa", label: t("shortcuts.title"), onPress: shell.openShortcuts },
      ],
      familyNames: members.map((m) => m.displayName || m.email),
      familyLabel: t("rail.familyCount", { count: members.length }),
      settingsLabel: t("rail.settings"),
      onSettings: () => router.push("/(app)/settings"),
      failure: failed ? t("rail.notebookFailed") : undefined,
    },
    create: {
      visible: creating,
      title: t("rail.createNotebook"),
      label: t("rail.notebookName"),
      placeholder: t("rail.notebookNamePlaceholder"),
      confirmLabel: t("rail.create"),
      cancelLabel: t("common.cancel"),
      initialName: "",
      busy: createNotebook.isPending,
      onClose: () => setCreating(false),
      onSubmit: (name) => {
        createNotebook.mutate({ name });
        setCreating(false);
      },
    },
    rename: {
      visible: renaming !== null,
      title: t("rail.renameNotebook"),
      label: t("rail.notebookName"),
      placeholder: t("rail.notebookNamePlaceholder"),
      confirmLabel: t("rail.rename"),
      cancelLabel: t("common.cancel"),
      initialName: renaming?.name ?? "",
      busy: updateNotebook.isPending,
      onClose: () => setRenaming(null),
      onSubmit: (name) => {
        if (renaming) {
          updateNotebook.mutate({ notebookId: renaming.id, name, parentId: renaming.parentId, archived: renaming.archived });
        }
        setRenaming(null);
      },
    },
    menu: {
      visible: menuFor !== null,
      title: menuFor?.name ?? t("rail.notebookActions"),
      onClose: () => setMenuFor(null),
      testID: "action",
      actions: menuFor
        ? [
            { key: "rename", label: t("rail.rename"), icon: "pencil-simple", onPress: () => setRenaming(menuFor) },
            {
              key: "archive",
              label: menuFor.archived ? t("rail.restoreNotebook") : t("rail.archiveNotebook"),
              icon: "archive",
              onPress: () => updateNotebook.mutate({ notebookId: menuFor.id, name: menuFor.name, parentId: menuFor.parentId, archived: !menuFor.archived }),
            },
            { key: "delete", label: t("rail.deleteNotebook"), icon: "trash", tone: "danger", onPress: () => setDeleting(menuFor) },
          ]
        : [],
    },
    remove: {
      visible: deleting !== null,
      title: t("rail.deleteNotebookConfirm"),
      onClose: () => setDeleting(null),
      testID: "action",
      actions: [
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
      ],
    },
  };
}
