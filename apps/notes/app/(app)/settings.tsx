import {
  blocksToPlainText,
  toErrorText,
  useFamily,
  useNotificationPreferences,
  useSetNotificationPreferences,
  useTelegramLink,
  useUnsentNoteEdits,
} from "@fm/api";
import { useAuth } from "@fm/auth";
import {
  Avatar,
  DangerLink,
  LanguageSection,
  NotificationsSection,
  PrimaryButton,
  Screen,
  ScreenHeader,
  ScrollBody,
  SettingsGroup,
  SettingsLinkRow,
  SettingsSection,
  SettingsToggleRow,
  TelegramSection,
} from "@fm/ui";
import { UnsentList, type UnsentItem } from "@fm/ui/notes";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.ts";
import {
  FAMILY_CHANGED,
  FAMILY_UNKNOWN,
  refusalText,
  resetCaptureQueue,
  useCaptureQueue,
  useOffline,
  useOfflineSnapshot,
} from "../../components/offline/index.ts";
import { useHiddenContent } from "../../components/widgets/useHiddenContent";
import { ActionSheet } from "./_layout.tsx";

const SIGN_OUT_FLUSH_MS = 4_000;

const telegramBot = (Constants.expoConfig?.extra as { telegramBot?: string } | undefined)?.telegramBot;

export default function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  const family = useFamily();
  const router = useRouter();
  const { signOut, claims } = useAuth();
  const queue = useCaptureQueue();
  const [signingOut, setSigningOut] = useState(false);
  const [confirmOut, setConfirmOut] = useState(0);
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

  const signOutNow = async () => {
    setSigningOut(true);
    try {
      await session?.wipeOwn();
      await resetCaptureQueue();
    } catch (error) {
      console.warn("[notes] unsent text could not be deleted and stays on this device", error);
    }
    try {
      await signOut();
    } finally {
      setSigningOut(false);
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
    let held = 1;
    try {
      held = (await session?.held()) ?? 0;
    } catch (error) {
      console.warn("[notes] could not count the text held on this device", error);
    }
    const unsent = Math.max(
      held,
      new Set([...unsentEdits.unsentIds(), ...snapshot.unreadable]).size + queue.queued.length,
      session?.broken ? 1 : 0,
    );
    setSigningOut(false);
    if (unsent > 0) {
      setConfirmOut(unsent);
      return;
    }
    await signOutNow();
  };

  const reasonOf = (code: string) =>
    code === "InvalidArgument" ? t("offline.reasonInvalid") : t("offline.reasonLostAccess");

  const refusedEdits: UnsentItem[] = snapshot.edits
    .filter((edit) => edit.rejected)
    .map((edit) => ({
      id: `edit-${edit.noteId}`,
      title: edit.draft.title || t("common.untitled"),
      text: blocksToPlainText(edit.draft.blocks),
      reason: reasonOf(edit.rejected ?? ""),
      actions: [
        {
          label: t("offline.saveAsNew"),
          onPress: () => {
            void (async () => {
              try {
                await queue.capture({ notebookId: "", title: edit.draft.title, blocks: edit.draft.blocks });
                if (session?.restore(edit.noteId) === edit) await unsentEdits.discard(edit.noteId);
              } catch (error) {
                console.warn("[notes] the unsent edit was kept because it could not be saved as a note", error);
              }
            })();
          },
        },
        {
          label: t("offline.discard"),
          tone: "danger" as const,
          onPress: () => setDiscarding(() => () => unsentEdits.discard(edit.noteId)),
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

  const waitingEdits = snapshot.edits.filter((edit) => !edit.rejected).length;
  const waiting = queue.pending.length + waitingEdits;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("settings.title")} />

        <SettingsSection title={t("settings.family")}>
          <SettingsGroup className="py-3.5">
            <Text className="font-fig-bold text-15.5 text-fg">{family.data?.family?.name ?? ""}</Text>
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.members")}>
          <SettingsGroup className="py-xs">
            {members.map((member, i) => (
              <View
                key={member.userId}
                className={`flex-row items-center gap-2.5 py-3 ${
                  i === members.length - 1 ? "" : "border-b border-divider"
                }`}
              >
                <Avatar name={member.displayName || member.email} size={32} />
                <View className="flex-1">
                  <Text className="font-fig-bold text-14.5 text-fg" numberOfLines={1}>
                    {member.displayName || member.email}
                  </Text>
                  <Text className="font-fig text-11.5 text-neutral-600">{member.email}</Text>
                </View>
              </View>
            ))}
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.offlineQueue")}>
          <SettingsGroup className="gap-2.5 py-3.5">
            <Text className="font-fig text-13.5 text-neutral-700">
              {waiting === 0 ? t("settings.queueEmpty") : t("capture.queued", { count: waiting })}
            </Text>
            {queue.pending.length > 0 ? (
              <PrimaryButton
                title={t("settings.flushNow")}
                disabled={queue.syncing || !queue.online}
                onPress={() => void queue.flush()}
              />
            ) : null}
          </SettingsGroup>
        </SettingsSection>

        <UnsentList
          title={t("offline.unsentTitle")}
          body={t("offline.unsentBody")}
          items={[...refusedEdits, ...refusedCaptures, ...unreadable]}
        />

        <LanguageSection
          hint={t("settings.languageHint")}
          value={locale}
          onChange={setLocale}
        />

        {widgetContent ? (
          <SettingsSection title={t("settings.widgets")} hint={t("settings.widgetsHint")}>
            <SettingsGroup>
              <SettingsToggleRow
                label={t("settings.widgetsHide")}
                value={widgetContent.hidden}
                onValueChange={widgetContent.setHidden}
              />
            </SettingsGroup>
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
          <View className="gap-2.5">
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
          </View>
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
          <Text className="font-fig text-13 leading-[20px] text-neutral-700">
            {t("settings.aboutBody")}
          </Text>
        </SettingsSection>

        <View className="gap-sm">
          <DangerLink
            title={signingOut ? t("offline.signingOut") : t("settings.signOut")}
            onPress={() => {
              if (signingOut) return;
              void endSession();
            }}
          />
        </View>
      </ScrollBody>
      <ActionSheet
        visible={confirmOut > 0}
        title={t("offline.confirmSignOutTitle", { count: confirmOut })}
        onClose={() => setConfirmOut(0)}
        actions={[
          {
            key: "delete",
            label: t("offline.deleteAndSignOut"),
            icon: "trash",
            tone: "danger",
            onPress: () => {
              setConfirmOut(0);
              void signOutNow();
            },
          },
        ]}
      />
      <ActionSheet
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
