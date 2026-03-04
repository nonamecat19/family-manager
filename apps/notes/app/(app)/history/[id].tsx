import { toErrorText, useNote, useNoteVersion, useNoteVersions, useRestoreNoteVersion } from "@fm/api";
import {
  Button,
  EmptyState,
  ErrorText,
  Heading,
  Loading,
  Screen,
  ScreenHeader,
  ScrollBody,
} from "@fm/ui/notes-app";
import { VersionCompare, VersionList } from "@fm/ui/notes";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { compareLines, type LineChange } from "../../../components/history.ts";
import { useDates, useI18n } from "../../../components/i18n/index.ts";
import { useMemberDirectory } from "../../../components/share/members.ts";

const CHANGE_LABELS = {
  added: "history.added",
  removed: "history.removed",
  changed: "history.changed",
} as const satisfies Record<Exclude<LineChange["change"], "same">, string>;

export default function HistoryScreen() {
  const { t } = useI18n();
  const { relative, longDate } = useDates();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const noteId = id ?? "";
  const note = useNote(noteId);
  const versions = useNoteVersions(noteId);
  const [selected, setSelected] = useState("");
  const version = useNoteVersion(noteId, selected);
  const restore = useRestoreNoteVersion();
  const { nameOf } = useMemberDirectory();
  const failed = versions.error ?? version.error ?? restore.error;
  const shown = version.data;
  const current = note.data;

  if (note.unavailable) {
    return (
      <Screen>
        <EmptyState
          title={t("note.notFound")}
          body={t("note.notFoundBody")}
          action={{ label: t("common.back"), onPress: () => router.back() }}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("history.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        {failed ? <ErrorText>{toErrorText(failed, t("common.loadFailed"))}</ErrorText> : null}
        {versions.isPending ? <Loading /> : null}
        {versions.data?.length === 0 ? (
          <EmptyState title={t("history.empty")} body={t("history.emptyBody")} />
        ) : null}
        <VersionList
          selectedId={selected}
          onSelect={setSelected}
          entries={(versions.data ?? []).map((entry) => ({
            id: entry.id,
            title: `${longDate(entry.createdAt)} · ${relative(entry.createdAt)}`,
            detail: [nameOf(entry.authorUserId), entry.preview].filter(Boolean).join(" · "),
          }))}
        />
        {shown && current ? (
          <>
            <Heading>{shown.title || t("common.untitled")}</Heading>
            <VersionCompare
              lines={compareLines(shown.blocks, current.blocks).map((line) => ({
                ...line,
                label: line.change === "same" ? undefined : t(CHANGE_LABELS[line.change]),
              }))}
            />
            <Button
              title={t("history.restore")}
              busy={restore.isPending}
              onPress={() =>
                restore.mutate({ noteId, versionId: shown.id }, { onSuccess: () => router.back() })
              }
            />
          </>
        ) : null}
      </ScrollBody>
    </Screen>
  );
}
