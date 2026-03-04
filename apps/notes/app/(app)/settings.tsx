import {
  TITLE_LIMIT,
  blocksToPlainText,
  isNoteLost,
  ownText,
  toErrorText,
  useFamily,
  useNotificationPreferences,
  useSetNotificationPreferences,
  useTelegramLink,
  useUnsentNoteEdits,
} from "@fm/api";
import { appExtra } from "@fm/api/app-extra";
import { useAuth } from "@fm/auth";
import {
  ActionSheet,
  Button,
  DangerLink,
  LanguageSection,
  NotificationsSection,
  Screen,
  ScreenHeader,
  ScrollBody,
  SettingsLinkRow,
  SettingsList,
  SettingsSection,
  SettingsToggleRow,
  Stack,
  TelegramSection,
  Text,
} from "@fm/ui/notes-app";
import { MemberRows, UnsentList, type UnsentItem } from "@fm/ui/notes";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useState } from "react";

import { makeBlock } from "../../components/editor/blocks.ts";
import { useI18n } from "../../components/i18n/index.ts";
import { splitTitle } from "../../components/newNote.ts";
import {
  FAMILY_CHANGED,
  FAMILY_UNKNOWN,
  refusalText,
  useCaptureQueue,
  useOffline,
  useOfflineSnapshot,
} from "../../components/offline/index.ts";
import { useHiddenContent } from "../../components/widgets/useHiddenContent";
import { clearShares, countShares } from "../../components/share/holder.ts";

type Held = Awaited<ReturnType<NonNullable<ReturnType<typeof useOffline>>["held"]>>;

const SIGN_OUT_FLUSH_MS = 4_000;

const telegramBot = appExtra(Constants.expoConfig?.extra, "").telegramBot;

export default function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  const family = useFamily();
  const router = useRouter();
  const { signOut, claims } = useAuth();
  const queue = useCaptureQueue();
  const [signingOut, setSigningOut] = useState(false);
  const [confirmOut, setConfirmOut] = useState<{ count: number; held: Held } | null>(null);
  const [discarding, setDiscarding] = useState<(() => Promise<void>) | null>(null);
  const session = useOffline();
  const snapshot = useOfflineSnapshot();
  const unsentEdits = useUnsentNoteEdits();
  const widgetContent = useHiddenContent();
  const telegram = useTelegramLink({ bot: telegramBot, open: Linking.openURL });
  const notifications = useNotificationPreferences();
  const setNotifications = useSetNotificationPreferences();
  const members = family.data?.members ?? [];
  const telegramError = telegram.error
    ? toErrorText(telegram.error, t("settings.telegramFailed"))
    : null;

  const signOutNow = async (confirmed: Held) => {
    const owner = session?.scope.userId ?? "";
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
    try {
      await session?.wipe(confirmed);
    } catch (error) {
      console.warn("[notes] unsent text could not be deleted and stays on this device", error);
    }
    try {
      await clearShares(owner);
    } catch (error) {
      console.warn("[notes] shared items could not be deleted and stay on this device", error);
    }
  };

  const endSession = async () => {
    setSigningOut(true);
    try {
      if (queue.online) {
        await Promise.race([
          Promise.all([queue.flush(), unsentEdits.send()]),
          new Promise((resolve) => setTimeout(resolve, SIGN_OUT_FLUSH_MS)),
        ]);
      }
    } catch (error) {
      console.warn("[notes] the last sync before sign-out did not finish", error);
    }
    let held: Held | null = null;
    try {
      held = (await session?.held()) ?? [];
    } catch (error) {
      console.warn("[notes] could not count the text held on this device", error);
    }
    const unsent = Math.max(
      held?.length ?? 1,
      unsentEdits.unsentIds().length + (session?.typed() ?? 0) + countShares(session?.scope.userId ?? ""),
      session?.snapshot().broken ? 1 : 0,
    );
    setSigningOut(false);
    if (unsent > 0) {
      setConfirmOut({ count: unsent, held: held ?? [] });
      return;
    }
    await signOutNow([]);
  };

  const reasonOf = (code: string) =>
    code === "InvalidArgument" ? t("offline.reasonInvalid") : t("offline.reasonLostAccess");

  const refusedEdits: UnsentItem[] = snapshot.edits
    .filter(({ edit }) => edit.rejected)
    .map(({ key, edit }) => ({ key, edit, text: isNoteLost(edit) ? ownText(edit) : edit.draft }))
    .map(({ key, edit, text }) => ({
      id: `edit-${key}`,
      title: text.title || t("common.untitled"),
      text: blocksToPlainText(text.blocks),
      reason: reasonOf(edit.rejected ?? ""),
      actions: [
        ...(text.title === "" && text.blocks.length === 0 ? [] : [{
          label: t("offline.saveAsNew"),
          onPress: () => {
            void (async () => {
              try {
                const { title, rest } = splitTitle(text.title || t("common.untitled"), TITLE_LIMIT);
                const overflow = rest === "" ? [] : [makeBlock({ text: rest })];
                await queue.capture({ notebookId: "", title, blocks: [...overflow, ...text.blocks] });
                if (session?.restore(key) === edit) await unsentEdits.discard(key);
              } catch (error) {
                console.warn("[notes] the unsent edit was kept because it could not be saved as a note", error);
              }
            })();
          },
        }]),
        {
          label: t("offline.discard"),
          tone: "danger" as const,
          onPress: () => setDiscarding(() => () => unsentEdits.discard(key)),
        },
      ],
    }));

  const refusedCaptures: UnsentItem[] = queue.rejected.map((item) => {
    const wrongFamily =
      item.rejection?.reason === FAMILY_CHANGED || (!!item.familyId && item.familyId !== claims?.familyId);
    const unknownFamily = item.rejection?.reason === FAMILY_UNKNOWN;
    return {
      id: `capture-${item.clientId}`,
      title: item.title || t("common.untitled"),
      text: blocksToPlainText(item.blocks),
      reason: unknownFamily
        ? t("offline.reasonFamilyUnknown")
        : wrongFamily
        ? t("offline.reasonFamily")
        : item.rejection
          ? refusalText(item.rejection.reason, t("offline.refusedReason"))
          : "",
      actions: [
        ...(wrongFamily
          ? []
          : [
              {
                label: t("offline.refile"),
                disabled: queue.syncing || !queue.online,
                onPress: () => void queue.refile(item.clientId),
              },
            ]),
        {
          label: t("offline.discard"),
          tone: "danger" as const,
          onPress: () => setDiscarding(() => () => queue.discard(item.clientId)),
        },
      ],
    };
  });

  const unreadable: UnsentItem[] = snapshot.unreadable.map((id) => ({
    id,
    title: t("offline.unreadable"),
    text: "",
    reason: t("offline.reasonUnreadable"),
    actions: [
      {
        label: t("offline.discard"),
        tone: "danger" as const,
        onPress: () => setDiscarding(() => () => session?.discardUnreadable(id) ?? Promise.resolve()),
      },
    ],
  }));

  const drafts: UnsentItem[] = snapshot.drafts
    .filter((draft) => draft.stray || draft.key.startsWith("comment-"))
    .map((draft) => ({
      id: `draft-${draft.key}`,
      title: t("offline.draft"),
      text: draft.text,
      reason: draft.familyId === claims?.familyId ? t("offline.reasonDraft") : t("offline.reasonFamily"),
      actions: [
        {
          label: t("offline.discard"),
          tone: "danger" as const,
          onPress: () => setDiscarding(() => async () => session?.setDraft(draft.key, "")),
        },
      ],
    }));

  const refusedFiles: UnsentItem[] = snapshot.uploads
    .filter((item) => item.rejection)
    .map((item) => ({
      id: `upload-${item.id}`,
      title: item.fileName,
      text: "",
      reason:
        item.rejection?.reason === FAMILY_CHANGED || item.familyId !== claims?.familyId
          ? t("offline.reasonFamily")
          : refusalText(item.rejection?.reason ?? "", t("offline.refusedReason")),
      actions: [
        {
          label: t("offline.discard"),
          tone: "danger" as const,
          onPress: () => setDiscarding(() => async () => session?.discardUpload(item.id)),
        },
      ],
    }));

  const waitingEdits = snapshot.edits.filter(({ edit }) => !edit.rejected).length;
  const waitingFiles = snapshot.uploads.filter((item) => !item.rejection).length;
  const waiting = queue.pending.length + waitingEdits + waitingFiles;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("settings.title")} />

        <SettingsSection title={t("settings.family")}>
          <SettingsList inset="content">
            <Text variant="title">{family.data?.family?.name ?? ""}</Text>
          </SettingsList>
        </SettingsSection>

        <SettingsSection title={t("settings.members")}>
          <SettingsList inset="rows">
            <MemberRows members={members.map((member) => ({ id: member.userId, name: member.displayName || member.email, email: member.email }))} />
          </SettingsList>
        </SettingsSection>

        <SettingsSection title={t("settings.offlineQueue")}>
          <SettingsList inset="content" gap="sm">
            <Text variant="small" tone="muted">
              {waiting === 0 ? t("settings.queueEmpty") : t("capture.queued", { count: waiting })}
            </Text>
            {queue.pending.length > 0 ? (
              <Button
                title={t("settings.flushNow")}
                disabled={queue.syncing || !queue.online}
                onPress={() => void queue.flush()}
              />
            ) : null}
          </SettingsList>
        </SettingsSection>

        <UnsentList
          title={t("offline.unsentTitle")}
          body={t("offline.unsentBody")}
          items={[...refusedEdits, ...refusedCaptures, ...refusedFiles, ...drafts, ...unreadable]}
        />

        <LanguageSection
          hint={t("settings.languageHint")}
          value={locale}
          onChange={setLocale}
        />

        {widgetContent ? (
          <SettingsSection title={t("settings.widgets")} hint={t("settings.widgetsHint")}>
            <SettingsList inset="none">
              <SettingsToggleRow
                label={t("settings.widgetsHide")}
                value={widgetContent.hidden}
                onValueChange={widgetContent.setHidden}
              />
            </SettingsList>
          </SettingsSection>
        ) : null}

        <TelegramSection
          strings={{
            title: t("settings.telegram"),
            hint: t("settings.telegramHint"),
            waiting: t("settings.telegramWaiting"),
            connected: t("settings.telegramConnected"),
            notConnected: t("settings.telegramNotConnected"),
            connect: t("settings.telegramConnect"),
            disconnect: t("settings.telegramDisconnect"),
          }}
          telegram={telegram}
          error={telegramError}
        />

        <SettingsSection title={t("settings.account")}>
          <Stack gap="sm">
            <SettingsLinkRow label={t("templates.title")} onPress={() => router.push("/(app)/templates")} />
            <SettingsLinkRow label={t("trash.title")} onPress={() => router.push("/(app)/trash")} />
            <SettingsLinkRow
              label={t("settings.connectedAccounts")}
              onPress={() => router.push("/(app)/connected-accounts")}
            />
            <SettingsLinkRow
              label={t("settings.approveDevice")}
              onPress={() => router.push("/(app)/approve-device")}
            />
          </Stack>
        </SettingsSection>

        <NotificationsSection
          title={t("settings.notifications")}
          failedText={t("settings.notificationsFailed")}
          isError={notifications.isError}
          topics={notifications.data?.topics ?? []}
          muted={notifications.data?.muted ?? []}
          onChange={(next) => setNotifications.mutate(next)}
        />

        <SettingsSection title={t("settings.about")}>
          <Text variant="small" tone="muted">
            {t("settings.aboutBody")}
          </Text>
        </SettingsSection>

        <Stack gap="sm">
          <DangerLink
            testID="settings-sign-out"
            title={signingOut ? t("offline.signingOut") : t("settings.signOut")}
            onPress={() => {
              if (signingOut) return;
              void endSession();
            }}
          />
        </Stack>
      </ScrollBody>
      <ActionSheet
        testID="action"
        visible={confirmOut !== null}
        title={t("offline.confirmSignOutTitle", { count: confirmOut?.count ?? 0 })}
        onClose={() => setConfirmOut(null)}
        actions={[
          {
            key: "delete",
            label: t("offline.deleteAndSignOut"),
            icon: "trash",
            tone: "danger",
            onPress: () => {
              setConfirmOut(null);
              void signOutNow(confirmOut?.held ?? []);
            },
          },
        ]}
      />
      <ActionSheet
        testID="action"
        visible={discarding !== null}
        title={t("offline.discardTitle")}
        onClose={() => setDiscarding(null)}
        actions={[
          {
            key: "discard",
            label: t("offline.discard"),
            icon: "trash",
            tone: "danger",
            onPress: () => {
              const run = discarding;
              setDiscarding(null);
              void run?.().catch((error: unknown) => console.warn("[notes] could not discard", error));
            },
          },
        ]}
      />
    </Screen>
  );
}
