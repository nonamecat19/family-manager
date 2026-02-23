import {
  toDisplayError,
  useFamily,
  useNotificationPreferences,
  useSetNotificationPreferences,
} from "@fm/api";
import { useFamilySettings } from "@fm/api/tasks";
import { useAuth } from "@fm/auth";
import Constants from "expo-constants";
import * as Linking from "expo-linking";

import { useI18n } from "../../components/i18n/index.tsx";
import { useGoogleCalendar } from "../../components/settings/useGoogleCalendar.ts";
import {
  Avatar,
  DangerLink,
  Display,
  GateMessage,
  initialOf,
  LanguageSection,
  NotificationsSection,
  Screen,
  ScreenHeader,
  ScrollBody,
  SettingsList,
  Stack,
  Inline,
  Text,
  SettingsLinkRow,
  SettingsSection,
} from "@fm/ui";
import { GoogleCalendarSection } from "@fm/ui/tasks";

export default function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  const { signOut } = useAuth();
  const family = useFamily();
  const familySettings = useFamilySettings();
  const notificationPreferences = useNotificationPreferences();
  const setNotificationPreferences = useSetNotificationPreferences();
  const googleCalendar = useGoogleCalendar();
  const queries = [family, familySettings];
  const pending = queries.some((query) => query.isPending);
  const failed = queries.find((query) => query.isError);

  if (pending) {
    return (
      <Screen>
        <GateMessage title={t("settings.title")} body={t("common.loadingEllipsis")} />
      </Screen>
    );
  }

  if (failed) {
    const shown = toDisplayError(failed.error, t("common.loadFailed"));
    return (
      <Screen>
        <GateMessage
          title={t("gate.errorTitle")}
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={() => queries.forEach((query) => void query.refetch())}
        />
      </Screen>
    );
  }

  const familyData = family.data?.family;
  const familyName = familyData?.name ?? "";
  const memberCount = family.data?.members.length ?? 0;
  const timezone = familySettings.data?.timezone;
  const version = Constants.expoConfig?.version ?? "";

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("settings.title")} />

        <Inline gap="lg">
          <Avatar initial={initialOf(familyName)} size={64} />
          <Stack grow gap="xs">
            <Display size={19}>{familyName}</Display>
            <Text variant="note" tone="muted">
              {t("settings.members", { count: memberCount })}
            </Text>
          </Stack>
        </Inline>

        <LanguageSection hint={t("settings.languageHint")} value={locale} onChange={setLocale} />

        <NotificationsSection
          title={t("settings.notifications")}
          failedText={t("common.loadFailed")}
          isError={notificationPreferences.isError}
          topics={notificationPreferences.data?.topics ?? []}
          muted={notificationPreferences.data?.muted ?? []}
          onChange={(muted) => setNotificationPreferences.mutate(muted)}
        />

        <GoogleCalendarSection {...googleCalendar} />

        <SettingsSection title={t("settings.timezone")} hint={t("settings.timezoneHint")}>
          <SettingsList inset="content">
            <Text variant="title">{timezone || t("settings.timezoneAuto")}</Text>
          </SettingsList>
        </SettingsSection>

        <SettingsSection title={t("settings.about")}>
          <SettingsList inset="rows">
            <SettingsLinkRow
              icon="lock-simple"
              iconTone="accent"
              label={t("settings.privacyPolicy")}
              onPress={() => void Linking.openURL("https://family-manager.app/privacy")}
            />
            <SettingsLinkRow
              icon="file-text"
              iconTone="accent"
              label={t("settings.termsOfService")}
              onPress={() => void Linking.openURL("https://family-manager.app/terms")}
            />
          </SettingsList>
        </SettingsSection>

        <Text variant="caption" tone="muted" align="center">
          {t("settings.version", { version })}
        </Text>
        <DangerLink title={t("settings.signOut")} onPress={() => void signOut()} />
      </ScrollBody>
    </Screen>
  );
}
