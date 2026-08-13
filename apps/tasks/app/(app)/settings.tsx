import {
  toDisplayError,
  useFamily,
  useFamilySettings,
  useNotificationPreferences,
  useSetNotificationPreferences,
  useUserSettings,
  useUpdateUserSettings,
} from "@fm/api";
import { useAuth } from "@fm/auth";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { Text, View } from "react-native";

import { useI18n, type Locale } from "../../components/i18n/index.tsx";
import { GoogleCalendarSection } from "../../components/settings/GoogleCalendarSection.tsx";
import {
  Avatar,
  DangerLink,
  Display,
  GateMessage,
  initialOf,
  NotificationsSection,
  Screen,
  ScreenHeader,
  ScrollBody,
  SettingsChoiceRow,
  SettingsGroup,
  SettingsLinkRow,
  SettingsSection,
} from "@fm/ui";

export default function SettingsScreen() {
  const { t, locale } = useI18n();
  const { signOut } = useAuth();
  const family = useFamily();
  const familySettings = useFamilySettings();
  const userSettings = useUserSettings({ enabled: true });
  const updateUserSettings = useUpdateUserSettings();
  const notificationPreferences = useNotificationPreferences();
  const setNotificationPreferences = useSetNotificationPreferences();
  const queries = [family, familySettings, userSettings];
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
  const languageOptions: { value: Locale; label: string }[] = [
    { value: "uk", label: t("settings.ukrainian") },
    { value: "en", label: t("settings.english") },
  ];

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("settings.title")} />

        <View className="flex-row items-center gap-lg">
          <Avatar initial={initialOf(familyName)} size={64} />
          <View className="flex-1">
            <Display size={19}>{familyName}</Display>
            <Text className="mt-0.5 text-13 font-fig-bold text-neutral-600">
              {t("settings.members", { count: memberCount })}
            </Text>
          </View>
        </View>

        <SettingsSection title={t("settings.language")} hint={t("settings.languageHint")}>
          <SettingsGroup className="py-xs">
            {languageOptions.map((option, index) => (
              <SettingsChoiceRow
                key={option.value}
                label={option.label}
                selected={option.value === locale}
                divider={index < languageOptions.length - 1}
                onPress={() => updateUserSettings.mutate({ locale: option.value })}
              />
            ))}
          </SettingsGroup>
        </SettingsSection>

        <NotificationsSection
          title={t("settings.notifications")}
          failedText={t("common.loadFailed")}
          isError={notificationPreferences.isError}
          topics={notificationPreferences.data?.topics ?? []}
          muted={notificationPreferences.data?.muted ?? []}
          onChange={(muted) => setNotificationPreferences.mutate(muted)}
        />

        <GoogleCalendarSection />

        <SettingsSection title={t("settings.timezone")} hint={t("settings.timezoneHint")}>
          <SettingsGroup className="py-3.5">
            <Text className="text-15.5 text-fg font-fig-bold">
              {timezone || t("settings.timezoneAuto")}
            </Text>
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.about")}>
          <SettingsGroup className="py-xs">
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
          </SettingsGroup>
        </SettingsSection>

        <Text className="text-center text-10.5 text-neutral-600">{t("settings.version", { version })}</Text>
        <DangerLink title={t("settings.signOut")} onPress={() => void signOut()} />
      </ScrollBody>
    </Screen>
  );
}
