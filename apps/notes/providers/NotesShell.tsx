import { Code } from "@connectrpc/connect";
import { isUnreachable, tokenStanding, toDisplayError, useFamily, useFamilyGateView } from "@fm/api";
import { useAuth } from "@fm/auth";
import { ActionSheet, AppShell, BootSplash, GateMessage, Screen, type ShellItem } from "@fm/ui/notes-app";
import { CaptureSheet, NameDialog, NoteList, NoteListPanel, NotesPalette, NotesRail, ShortcutList } from "@fm/ui/notes";
import { Slot, usePathname, useRouter, useSegments } from "expo-router";
import type { ReactElement } from "react";
import { useWindowDimensions } from "react-native";

import { useI18n, type Translate } from "../components/i18n/index.ts";
import { useCaptureSheet } from "../components/offline/useCaptureSheet.ts";
import { useFamilyMembership } from "../components/offline/index.ts";
import { PANE, fitPanes } from "../components/panes.ts";
import { useScreenTitle } from "../components/screenTitle.ts";
import { ShellContext, useShell, type ListView } from "../components/shell/context.ts";
import { usePalette } from "../components/shell/search.ts";
import { useListPane } from "../components/shell/useListPane.ts";
import { useRail } from "../components/shell/useRail.ts";
import { useShellState } from "../components/shell/useShellState.ts";
import { useShortcutGroups } from "../components/shortcutList.ts";
import { ownerOf } from "../components/widgets/owned.ts";

export type TabsRenderer = (t: Translate) => ReactElement;

export function FamilyGateProvider({ tabs }: { tabs: TabsRenderer }) {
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

  return <NotesShellProvider bare={isOnboarding} tabs={tabs} />;
}

function NotesShellProvider({ bare, tabs }: { bare: boolean; tabs: TabsRenderer }) {
  const { t } = useI18n();
  const router = useRouter();
  const shell = useShellState(bare);
  const palette = usePalette({
    visible: shell.palette.visible,
    onClose: shell.palette.close,
    onOpenNote: (id) => router.push(`/(app)/note/${id}`),
    onOpenNotebook: (id) => {
      shell.value.select("notebook", id);
      router.push(`/(app)/notebook/${id}`);
    },
    onCreateNote: shell.palette.createTitled,
  });

  return (
    <ShellContext.Provider value={shell.value}>
      {shell.desktop ? <DesktopShellProvider bare={bare} shortcuts={shell.shortcuts} /> : tabs(t)}
      <NotesPalette {...palette} />
    </ShellContext.Provider>
  );
}

const NAV: readonly { key: Exclude<ListView, "archive" | "notebook">; icon: ShellItem["icon"]; label: "rail.allNotes" | "rail.sharedWithMe" | "rail.recent" | "rail.starred"; path: "/(app)" | "/(app)/shared" }[] = [
  { key: "all", icon: "notebook", label: "rail.allNotes", path: "/(app)" },
  { key: "shared", icon: "users-three", label: "rail.sharedWithMe", path: "/(app)/shared" },
  { key: "recent", icon: "clock-counter-clockwise", label: "rail.recent", path: "/(app)" },
  { key: "starred", icon: "star", label: "rail.starred", path: "/(app)" },
];

function DesktopShellProvider({ bare, shortcuts }: { bare: boolean; shortcuts: { visible: boolean; close: () => void } }) {
  const { t } = useI18n();
  const shell = useShell();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const rail = useRail();
  const pane = useListPane();
  const groups = useShortcutGroups();
  const capture = useCaptureSheet({
    visible: shell.captureVisible,
    onClose: shell.closeCapture,
    notebooks: shell.notebooks,
    defaultNotebookId: shell.notebookId,
  });
  const fit = fitPanes(width, pathname.startsWith("/note/"), shell.focus, shell.panel);

  return (
    <>
      <AppShell
        title="Commonplace"
        layout="sidebar"
        items={NAV.map((item) => ({ key: item.key, icon: item.icon, label: t(item.label) }))}
        current={shell.view}
        onSelect={(key) => {
          const item = NAV.find((entry) => entry.key === key);
          if (!item) return;
          shell.select(item.key);
          router.push(item.path);
        }}
        action={{ label: t("rail.newNote"), icon: "plus", onPress: () => shell.newNote() }}
        sidebar={<NotesRail {...rail.rail} />}
        list={
          <NoteListPanel {...pane.panel}>
            <NoteList {...pane.list} />
          </NoteListPanel>
        }
        bare={bare || shell.focus}
        reserve={fit.panel === "none" ? 0 : PANE.panel}
      >
        <Slot />
      </AppShell>
      <NameDialog {...rail.create} />
      <NameDialog {...rail.rename} />
      <ActionSheet {...rail.menu} />
      <ActionSheet {...rail.remove} />
      <ActionSheet {...pane.sort} testID="action" />
      {bare ? null : <ShortcutList visible={shortcuts.visible} title={t("shortcuts.title")} closeLabel={t("common.close")} groups={groups} onClose={shortcuts.close} />}
      {bare ? null : <CaptureSheet {...capture} />}
    </>
  );
}
