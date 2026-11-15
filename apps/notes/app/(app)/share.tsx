import { TITLE_LIMIT, useNotebooks } from "@fm/api";
import { PhotoBlock } from "@fm/ui/notes";
import {
  Box,
  Button,
  Chip,
  EmptyState,
  ErrorText,
  Field,
  Screen,
  ScreenHeader,
  ScrollBody,
  SettingsSection,
  Text,
} from "@fm/ui/notes-app";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { makeBlock } from "../../components/editor/blocks.ts";
import { useI18n, type TranslationKey } from "../../components/i18n/index.ts";
import { splitTitle } from "../../components/newNote.ts";
import { newClientId } from "../../components/offline/captures.ts";
import { useOffline } from "../../components/offline/context.ts";
import { discardShare, dismissRefusals, photoUri, saveShare, useHeldShares } from "../../components/share/holder.ts";
import { draftOf, visibleTo } from "../../components/share/inbox.ts";
import { useShareViewer } from "../../components/share/useShares.ts";

const REASONS: Record<string, TranslationKey> = {
  inbox_full: "incoming.refused.inbox_full",
  too_large: "incoming.refused.too_large",
  unsupported_type: "incoming.refused.unsupported_type",
  too_many: "incoming.refused.too_many",
  photo_failed: "incoming.refused.photo_failed",
};

function reasonKey(reason: string): TranslationKey {
  return REASONS[reason] ?? "incoming.refused.unreadable";
}

export default function ShareScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const viewer = useShareViewer();
  const { held, refused } = useHeldShares();
  const shown = visibleTo(held, viewer);
  const current = shown.find((item) => !item.saved);
  const others = shown.filter((item) => item.saved);
  const session = useOffline();
  const notebooks = useNotebooks(false);
  const refetchNotebooks = notebooks.refetch;

  const shareId = current?.id ?? "";

  useFocusEffect(
    useCallback(() => {
      void refetchNotebooks();
    }, [refetchNotebooks, shareId]),
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [notebookId, setNotebookId] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const drafted = useRef<string | null>(null);

  useEffect(() => {
    const id = current?.id ?? "";
    if (drafted.current === id) return;
    drafted.current = id;
    const draft = current ? draftOf(current, TITLE_LIMIT) : { title: "", body: "" };
    setTitle(draft.title);
    setBody(draft.body);
    setNotebookId("");
    setFailed(false);
  }, [current]);

  useEffect(() => {
    if (notebookId !== "" && notebooks.data && !notebooks.data.some((item) => item.id === notebookId)) setNotebookId("");
  }, [notebookId, notebooks.data]);

  const photos = current?.photos ?? [];
  const fallback = photos.length > 0 ? t("incoming.photoTitle") : t("common.untitled");
  const empty = title.trim() === "" && body.trim() === "" && photos.length === 0;

  const save = async () => {
    if (busy || empty || !session || !current) return;
    setBusy(true);
    setFailed(false);
    try {
      const named = splitTitle(title.trim(), TITLE_LIMIT);
      const text = [named.rest, body.trim()].filter((part) => part !== "").join("\n");
      const finalTitle = named.title || fallback;
      if (photos.length === 0) {
        await session.capture({
          clientId: newClientId(),
          notebookId,
          title: finalTitle,
          blocks: [makeBlock({ text })],
          capturedAt: Date.now(),
        });
        await discardShare(current.id, viewer);
      } else {
        await saveShare(current.id, viewer, { notebookId, title: finalTitle, body: text, clientId: newClientId() });
      }
      if (shown.length <= 1) router.back();
    } catch (error) {
      console.warn("[notes] the shared item was not saved", error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("incoming.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        {refused > 0 ? (
          <Box testID="share-refused">
            <SettingsSection title={t("incoming.refusedTitle")} hint={t("incoming.refusedBody", { count: refused })}>
              <Button testID="share-refused-dismiss" title={t("incoming.dismiss")} tone="quiet" onPress={dismissRefusals} />
            </SettingsSection>
          </Box>
        ) : null}
        {current ? (
          <Box>
            {current.shortened ? (
              <Box testID="share-shortened">
                <Text variant="caption" tone="muted">{t("incoming.shortened")}</Text>
              </Box>
            ) : null}
            {current.refused.map((reason, index) => (
              <Box key={`${reason}-${index}`} testID={`share-reason-${reason}`}>
                <Text variant="caption" tone="muted">{t(reasonKey(reason))}</Text>
              </Box>
            ))}
            {photos.map((photo, index) => (
              <Box key={photo.file} testID={`share-photo-${index}`}>
                <PhotoBlock uri={photoUri(photo.file)} label={photo.name || t("incoming.photoTitle")} status="" />
              </Box>
            ))}
            <Field testID="share-title" label={t("incoming.titleLabel")} value={title} onChangeText={setTitle} maxLength={TITLE_LIMIT} />
            <Field
              testID="share-body"
              label={t("incoming.bodyLabel")}
              value={body}
              onChangeText={setBody}
              multiline
              numberOfLines={8}
              scrollEnabled
            />
            <SettingsSection title={t("incoming.notebook")}>
              <Chip testID="share-notebook-inbox" label={t("incoming.inbox")} active={notebookId === ""} onPress={() => setNotebookId("")} />
              {(notebooks.data ?? []).map((notebook) => (
                <Chip
                  key={notebook.id}
                  testID={`share-notebook-${notebook.id}`}
                  label={notebook.name}
                  tone="accent2"
                  active={notebookId === notebook.id}
                  onPress={() => setNotebookId(notebook.id)}
                />
              ))}
            </SettingsSection>
            {failed ? <ErrorText>{t("incoming.failed")}</ErrorText> : null}
            <Button testID="share-save" title={t("incoming.save")} onPress={() => void save()} busy={busy} disabled={empty || !session} />
            <Button
              testID="share-discard"
              title={t("incoming.discard")}
              tone="dangerLink"
              onPress={() => {
                void discardShare(current.id, viewer).then(() => shown.length <= 1 && router.back());
              }}
            />
          </Box>
        ) : others.length === 0 ? (
          <Box testID="share-empty">
            <EmptyState title={t("incoming.emptyTitle")} body={t("incoming.emptyBody")} />
          </Box>
        ) : null}
        {others.map((item) => (
          <Box key={item.id} testID="share-waiting">
            <SettingsSection
              title={item.saved?.title || t("common.untitled")}
              hint={
                item.saved?.rejection
                  ? t("incoming.notSaved", { reason: t(reasonKey(item.saved.rejection)) })
                  : t("incoming.waitingUpload")
              }
            >
              <Button
                testID="share-waiting-discard"
                title={t("incoming.discard")}
                tone="dangerLink"
                onPress={() => void discardShare(item.id, viewer)}
              />
            </SettingsSection>
          </Box>
        ))}
      </ScrollBody>
    </Screen>
  );
}
