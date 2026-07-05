import { toDisplayError, useNotificationPreferences, useSetNotificationPreferences, useTelegramLink } from "@fm/api";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import {
  LanguageSection,
  LinkSection,
  NotificationsSection,
  ScreenHeader,
  ScrollBody,
  Screen,
  TelegramSection,
} from "@fm/ui";

import { useI18n, type Locale } from "../../components/i18n/index.tsx";

const telegramBot = (Constants.expoConfig?.extra as { telegramBot?: string } | undefined)?.telegramBot;

export default function PreferencesScreen() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const telegram = useTelegramLink({ bot: telegramBot, open: Linking.openURL });
  const telegramError = telegram.error
    ? toDisplayError(telegram.error, t("settings.telegramFailed")).message
    : null;
  const notificationPrefs = useNotificationPreferences();
  const setNotificationPrefs = useSetNotificationPreferences();

  const options: { value: Locale; label: string }[] = [
    { value: "en", label: t("settings.english") },
    { value: "uk", label: t("settings.ukrainian") },
  ];

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("preferences.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        <LanguageSection
          title={t("settings.language")}
          hint={t("preferences.languageHint")}
          options={options}
          value={locale}
          onChange={setLocale}
        />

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

        <LinkSection
          title={t("settings.connectedAccounts")}
          label={t("settings.connectedAccounts")}
          onPress={() => router.push("/(app)/connected-accounts")}
        />

        <NotificationsSection
          title={t("settings.notifications")}
          failedText={t("settings.notificationsFailed")}
          isError={notificationPrefs.isError}
          topics={notificationPrefs.data?.topics ?? []}
          muted={notificationPrefs.data?.muted ?? []}
          onChange={(nextMuted) => setNotificationPrefs.mutate(nextMuted)}
        />

        <LinkSection
          title={t("settings.approveDevice")}
          label={t("settings.approveDevice")}
          onPress={() => router.push("/(app)/approve-device")}
        />
      </ScrollBody>
    </Screen>
  );
}
