import { toErrorText, useFamily, useNotificationPreferences, useSetNotificationPreferences, useTelegramLink } from "@fm/api";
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
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.ts";
import { refusalText, useCaptureQueue } from "../../components/offline/index.ts";
import { useHiddenContent } from "../../components/widgets/useHiddenContent";

const SIGN_OUT_FLUSH_MS = 4_000;

const telegramBot = (Constants.expoConfig?.extra as { telegramBot?: string } | undefined)?.telegramBot;

export default function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  const family = useFamily();
  const router = useRouter();
  const { signOut } = useAuth();
  const queue = useCaptureQueue();
  const [signingOut, setSigningOut] = useState(false);
  const widgetContent = useHiddenContent();
  const telegram = useTelegramLink({ bot: telegramBot, open: Linking.openURL });
  const notifications = useNotificationPreferences();
  const setNotifications = useSetNotificationPreferences();
  const members = family.data?.members ?? [];
  const telegramError = telegram.error
    ? toErrorText(telegram.error, t("settings.telegramFailed"))
    : null;

  const endSession = async () => {
    setSigningOut(true);
    try {
      if (queue.online && queue.pending.length > 0) {
        await Promise.race([
          queue.flush(),
          new Promise((resolve) => setTimeout(resolve, SIGN_OUT_FLUSH_MS)),
        ]);
      }
    } catch (error) {
      console.warn("[notes] the last sync before sign-out did not finish", error);
    }
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  const unsynced = queue.queued.length;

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
              {queue.pending.length === 0
                ? t("settings.queueEmpty")
                : t("capture.queued", { count: queue.pending.length })}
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

        {queue.rejected.length > 0 ? (
          <SettingsSection title={t("offline.refusedTitle")}>
            <SettingsGroup className="gap-3 py-3.5">
              <Text className="font-fig text-13.5 text-neutral-700">
                {t("offline.refusedBody", { count: queue.rejected.length })}
              </Text>
              {queue.rejected.map((item) => (
                <View key={item.clientId} className="gap-1.5">
                  <Text className="font-fig-bold text-14 text-fg">
                    {item.title || t("common.untitled")}
                  </Text>
                  <Text className="font-fig text-11.5 text-neutral-600">
                    {item.rejection ? refusalText(item.rejection.reason, t("offline.refusedReason")) : ""}
                  </Text>
                  <PrimaryButton
                    title={t("offline.refile")}
                    disabled={queue.syncing || !queue.online}
                    onPress={() => void queue.refile(item.clientId)}
                  />
                </View>
              ))}
            </SettingsGroup>
          </SettingsSection>
        ) : null}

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
          {unsynced > 0 ? (
            <Text className="text-center font-fig text-12 text-neutral-700">
              {t("offline.unsyncedOnSignOut", { count: unsynced })}
            </Text>
          ) : null}
          <DangerLink
            title={signingOut ? t("offline.signingOut") : t("settings.signOut")}
            onPress={() => {
              if (signingOut) return;
              void endSession();
            }}
          />
        </View>
      </ScrollBody>
    </Screen>
  );
}
