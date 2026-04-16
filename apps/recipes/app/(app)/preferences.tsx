import { toErrorText, useNotificationPreferences, useSetNotificationPreferences, useTelegramLink } from "@fm/api";
import { appExtra } from "@fm/api/app-extra";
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

import { useI18n } from "../../components/i18n/index.tsx";

const { telegramBot } = appExtra(Constants.expoConfig?.extra, "");

export default function PreferencesScreen() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const telegram = useTelegramLink({ bot: telegramBot, open: Linking.openURL });
  const telegramError = telegram.error
    ? toErrorText(telegram.error, t("settings.telegramFailed"))
    : null;
  const notificationPrefs = useNotificationPreferences();
  const setNotificationPrefs = useSetNotificationPreferences();


  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("preferences.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        <LanguageSection
          hint={t("preferences.languageHint")}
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
