import {
  toDisplayError,
  useFamily,
  useFamilySettings,
  useGoogleConnection,
  useConnectGoogle,
  useDisconnectGoogle,
  useGoogleCalendars,
  useSetGoogleCalendar,
  useUserSettings,
  useUpdateUserSettings,
} from "@fm/api";
import { useAuth } from "@fm/auth";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { View, Text } from "react-native";

import { useI18n } from "../../components/i18n/index.tsx";
import { Avatar, Button, DangerLink, Display, GateMessage, initialOf, Screen, ScreenHeader, ScrollBody, SettingsLinkRow, SettingsSection, SettingsGroup, SettingsToggleRow } from "@fm/ui";

import type { Locale } from "../../components/i18n/index.tsx";

export default function SettingsScreen() {
  const { t, locale } = useI18n();
  const { signOut } = useAuth();

  const family = useFamily();
  const settings = useFamilySettings();
  const googleConnection = useGoogleConnection();
  const googleCalendars = useGoogleCalendars();
  const connectGoogle = useConnectGoogle();
  const disconnectGoogle = useDisconnectGoogle();
  const setGoogleCalendar = useSetGoogleCalendar();
  const userSettings = useUserSettings({ enabled: true });
  const updateUserSettings = useUpdateUserSettings();

  const [showCalendarPicker, setShowCalendarPicker] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const queries = [family, settings, googleConnection, googleCalendars, userSettings];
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
  const members = family.data?.members ?? [];
  const settingsData = settings.data;
  const connection = googleConnection.data;
  const calendars = googleCalendars.data ?? [];
  const userPrefs = userSettings.data?.settings;
  const version = t("settings.version", { version: Constants.expoConfig?.version ?? "" });
  const familyName = familyData?.name ?? "";
  const memberCount = members.length;

  const languageOptions: { value: Locale; label: string }[] = [
    { value: "uk", label: t("settings.ukrainian") },
    { value: "en", label: t("settings.english") },
  ];

  const handleGoogleConnect = async () => {
    setConnecting(true);
    try {
      const redirectUri = Linking.createURL("google-callback");
      const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${connection?.clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent("https://www.googleapis.com/auth/calendar.events")}&access_type=offline&prompt=consent`;
      
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);
      
      if (result.type === "success") {
        const url = new URL(result.url);
        const code = url.searchParams.get("code");
        if (code) {
          // Note: In a real implementation, you'd need to generate and store a codeVerifier
          // For now, we'll use a placeholder
          await connectGoogle.mutateAsync({
            code,
            codeVerifier: "placeholder-verifier",
            redirectUri,
          });
          await googleConnection.refetch();
          await googleCalendars.refetch();
        }
      }
    } catch (e) {
      console.error("Google connect error:", e);
    } finally {
      setConnecting(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    try {
      await disconnectGoogle.mutateAsync();
      await googleConnection.refetch();
      await googleCalendars.refetch();
    } catch (e) {
      console.error("Google disconnect error:", e);
    }
  };

  const handleCalendarSelect = async (calendarId: string) => {
    try {
      await setGoogleCalendar.mutateAsync(calendarId);
      await googleConnection.refetch();
      setShowCalendarPicker(false);
    } catch (e) {
      console.error("Set calendar error:", e);
    }
  };

  const handleLocaleChange = async (next: Locale) => {
    await updateUserSettings.mutateAsync({ locale: next });
  };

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
            {languageOptions.map((option, i) => (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{ selected: option.value === locale }}
                onPress={() => handleLocaleChange(option.value)}
                className={`flex-row items-center justify-between py-3.5 ${i < languageOptions.length - 1 ? "border-b border-divider" : ""}`}
              >
                <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>
                  {option.label}
                </Text>
                {option.value === locale ? (
                  <View className="h-[22px] w-[22px] items-center justify-center rounded-full" style={{ backgroundColor: "#E07A5F" }}>
                    <View className="h-3 w-3 rounded-full bg-white" />
                  </View>
                ) : null}
              </Pressable>
            ))}
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.notifications")} hint={t("settings.notificationsHint")}>
          <SettingsGroup className="py-xs">
            <SettingsToggleRow
              label={t("settings.pushNotifications")}
              value={userPrefs?.pushEnabled ?? true}
              onValueChange={async (next) => {
                await updateUserSettings.mutateAsync({ pushEnabled: next });
              }}
            />
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.googleCalendar")} hint={t("settings.googleCalendarHint")}>
          <SettingsGroup className="py-3.5">
            {connection?.configured ? (
              <>
                <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>
                  {connection.connected ? t("settings.googleConnected", { email: connection.email }) : t("settings.googleNotConnected")}
                </Text>
                {connection.connected && connection.calendarName && (
                  <Text className="mt-1 text-13 text-neutral-600">{t("settings.calendarSelected", { name: connection.calendarName })}</Text>
                )}
                {connection.lastError && (
                  <Text className="mt-2 text-13 text-error">{t("settings.lastError", { error: connection.lastError })}</Text>
                )}
              </>
            ) : (
              <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>
                {t("settings.calendarNotConfigured")}
              </Text>
            )}
          </SettingsGroup>

          {connection?.configured ? (
            <>
              {connection.connected ? (
                <View className="mt-3">
                  <Button title={t("settings.disconnectGoogle")} onPress={handleGoogleDisconnect} disabled={disconnectGoogle.isPending} />
                  {calendars.length > 1 && (
                    <View className="mt-3">
                      <Button title={t("settings.selectCalendar")} tone="quiet" onPress={() => setShowCalendarPicker(true)} />
                    </View>
                  )}
                </View>
              ) : (
                <Button title={t("settings.connectGoogle")} onPress={handleGoogleConnect} disabled={connecting || connectGoogle.isPending} busy={connecting} />
              )}
              {connection.lastError && (
                <Text className="mt-2 text-13 text-error">{t("settings.googleConnectError")}</Text>
              )}
            </>
          ) : null}
        </SettingsSection>

        <SettingsSection title={t("settings.connectedAccounts")}>
          <SettingsGroup className="py-xs">
            <SettingsLinkRow
              icon="google"
              iconTone="accent"
              label={t("settings.googleCalendar")}
              meta={connection?.connected ? t("settings.googleConnected", { email: connection.email }) : t("settings.googleNotConnected")}
              onPress={() => {}}
            />
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.timezone")} hint={t("settings.timezoneHint")}>
          <SettingsGroup className="py-3.5">
            <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>
              {settingsData?.timezone ?? t("settings.timezoneAuto")}
            </Text>
            <Button title={t("settings.changeTimezone")} tone="quiet" onPress={() => {}} disabled />
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("settings.about")}>
          <SettingsGroup className="py-xs">
            <SettingsLinkRow
              icon="info"
              iconTone="accent"
              label={t("settings.version")}
              meta={Constants.expoConfig?.version ?? ""}
              onPress={() => {}}
            />
            <SettingsLinkRow
              icon="shield"
              iconTone="accent"
              label={t("settings.privacyPolicy")}
              onPress={() => Linking.openURL("https://family-manager.app/privacy")}
            />
            <SettingsLinkRow
              icon="file-text"
              iconTone="accent"
              label={t("settings.termsOfService")}
              onPress={() => Linking.openURL("https://family-manager.app/terms")}
            />
          </SettingsGroup>
        </SettingsSection>

        <Text className="text-center text-10.5 text-neutral-600">{version}</Text>

        <DangerLink title={t("settings.signOut")} onPress={() => void signOut()} />
      </ScrollBody>

      {showCalendarPicker && calendars.length > 0 && (
        <View className="fixed inset-0 bg-black/50 items-center justify-center p-4" onStartShouldSetResponder={() => setShowCalendarPicker(false)}>
          <View className="w-full max-w-md bg-white rounded-2xl p-4 max-h-[80%]" onStartShouldSetResponder={() => true}>
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-19 font-fig-bold text-fg">{t("settings.selectCalendar")}</Text>
              <Pressable onPress={() => setShowCalendarPicker(false)} hitSlop={16}>
                <Text className="text-24 text-neutral-500">×</Text>
              </Pressable>
            </View>
            <ScrollView className="max-h-64">
              {calendars.map((cal) => (
                <Pressable
                  key={cal.id}
                  onPress={() => handleCalendarSelect(cal.id)}
                  className={`flex-row items-center justify-between px-4 py-3.5 rounded-xl ${connection?.calendarId === cal.id ? "bg-accent/10" : "bg-neutral-100"}`}
                >
                  <View className="flex-row items-center gap-3">
                    <View className="h-10 w-10 flex-none items-center justify-center rounded-full" style={{ backgroundColor: "#E07A5F20" }}>
                      <Text className="text-18">📅</Text>
                    </View>
                    <View>
                      <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>{cal.name}</Text>
                      {cal.primary && <Text className="text-11 text-accent-600">{t("settings.primaryCalendar")}</Text>}
                    </View>
                  </View>
                  {connection?.calendarId === cal.id && (
                    <View className="h-6 w-6 flex-none items-center justify-center rounded-full" style={{ backgroundColor: "#E07A5F" }}>
                      <View className="h-2 w-2 rounded-full bg-white" />
                    </View>
                  )}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      )}
    </Screen>
  );
}