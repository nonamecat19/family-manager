import { Code, ConnectError } from "@connectrpc/connect";
import {
  toDisplayError,
  useConnectGoogle,
  useDisconnectGoogle,
  useGoogleCalendars,
  useGoogleConnection,
  useSetGoogleCalendar,
} from "@fm/api";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import Constants from "expo-constants";
import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { useI18n } from "../i18n/index.tsx";
import {
  Button,
  SettingsGroup,
  SettingsLinkRow,
  SettingsSection,
  useTheme,
} from "@fm/ui";

export function GoogleCalendarSection() {
  const { t } = useI18n();
  const theme = useTheme();
  const connectionQuery = useGoogleConnection();
  const calendarsQuery = useGoogleCalendars();
  const connectGoogle = useConnectGoogle();
  const disconnectGoogle = useDisconnectGoogle();
  const setGoogleCalendar = useSetGoogleCalendar();
  const [showCalendarPicker, setShowCalendarPicker] = useState(false);
  const [error, setError] = useState<string>();
  const connection = connectionQuery.data;
  const calendars = calendarsQuery.data ?? [];
  const extraClientId = Constants.expoConfig?.extra?.googleWebClientId;
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || connection?.clientId || extraClientId;
  const isConfigured = connection?.configured === true;
  const isConnected = connection?.connected === true;
  const busy = connectGoogle.isPending || disconnectGoogle.isPending || setGoogleCalendar.isPending;

  const messageForError = (caught: unknown) => {
    if (caught instanceof ConnectError && caught.code === Code.FailedPrecondition) {
      return t("settings.calendarNotConfigured");
    }
    return toDisplayError(caught, t("settings.googleConnectError")).message;
  };

  const handleConnect = async () => {
    setError(undefined);
    if (typeof webClientId !== "string" || webClientId === "") {
      setError(t("settings.calendarNotConfigured"));
      return;
    }

    try {
      GoogleSignin.configure({
        webClientId,
        offlineAccess: true,
        forceCodeForRefreshToken: true,
        scopes: ["email", "https://www.googleapis.com/auth/calendar"],
      });
      await GoogleSignin.hasPlayServices();
      const result = await GoogleSignin.signIn();
      if (result.type !== "success") return;
      const serverAuthCode = result.data.serverAuthCode;
      if (!serverAuthCode) {
        setError(t("settings.googleConnectError"));
        return;
      }
      await connectGoogle.mutateAsync({
        code: serverAuthCode,
        codeVerifier: "",
        redirectUri: "",
      });
      await Promise.all([connectionQuery.refetch(), calendarsQuery.refetch()]);
      setShowCalendarPicker(true);
    } catch (caught) {
      setError(messageForError(caught));
    }
  };

  const handleDisconnect = async () => {
    setError(undefined);
    try {
      await disconnectGoogle.mutateAsync();
      await GoogleSignin.signOut().catch(() => null);
      await Promise.all([connectionQuery.refetch(), calendarsQuery.refetch()]);
    } catch (caught) {
      setError(messageForError(caught));
    }
  };

  const handleCalendarSelect = async (calendarId: string) => {
    setError(undefined);
    try {
      await setGoogleCalendar.mutateAsync(calendarId);
      setShowCalendarPicker(false);
      await connectionQuery.refetch();
    } catch (caught) {
      setError(messageForError(caught));
    }
  };

  return (
    <>
      <SettingsSection title={t("settings.googleCalendar")} hint={t("settings.googleCalendarHint")}>
        <SettingsGroup className="py-3.5">
          {connectionQuery.isPending ? (
            <Text className="text-14 text-neutral-600">{t("common.loadingEllipsis")}</Text>
          ) : connection?.connected ? (
            <>
              <Text className="text-15.5 text-fg font-fig-bold">
                {t("settings.googleConnected", { email: connection.email })}
              </Text>
              {connection.calendarName ? (
                <Text className="mt-1 text-13 text-neutral-600">
                  {t("settings.calendarSelected", { name: connection.calendarName })}
                </Text>
              ) : null}
              {connection.lastError ? (
                <Text className="mt-2 text-13 text-error">
                  {t("settings.lastError", { error: connection.lastError })}
                </Text>
              ) : null}
            </>
          ) : (
            <Text className="text-15.5 text-fg font-fig-bold">
              {isConfigured ? t("settings.googleNotConnected") : t("settings.calendarNotConfigured")}
            </Text>
          )}
        </SettingsGroup>

        {isConnected ? (
          <View className="mt-3 gap-3">
            <Button
              title={t("settings.disconnectGoogle")}
              onPress={() => void handleDisconnect()}
              disabled={busy}
              busy={disconnectGoogle.isPending}
            />
            <Button
              title={t("settings.selectCalendar")}
              tone="quiet"
              onPress={() => setShowCalendarPicker(true)}
              disabled={busy || calendars.length === 0}
            />
          </View>
        ) : isConfigured ? (
          <View className="mt-3">
            <Button
              title={t("settings.connectGoogle")}
              onPress={() => void handleConnect()}
              disabled={busy}
              busy={connectGoogle.isPending}
            />
          </View>
        ) : null}

        {error ? <Text className="mt-2 text-13 text-error">{error}</Text> : null}
        {calendarsQuery.isError && isConnected ? (
          <Text className="mt-2 text-13 text-error">
            {messageForError(calendarsQuery.error)}
          </Text>
        ) : null}
      </SettingsSection>

      <SettingsSection title={t("settings.connectedAccounts")}>
        <SettingsLinkRow
          icon="calendar-dots"
          iconTone="accent"
          label={t("settings.googleCalendar")}
          meta={
            isConnected
              ? t("settings.googleConnected", { email: connection.email })
              : t("settings.googleNotConnected")
          }
          onPress={() => {
            if (isConnected) setShowCalendarPicker(true);
            else if (isConfigured) void handleConnect();
          }}
        />
      </SettingsSection>

      <Modal
        visible={showCalendarPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCalendarPicker(false)}
      >
        <View className="flex-1 justify-center p-4">
          <View
            className="absolute inset-0"
            style={{ backgroundColor: theme.neutral[900], opacity: 0.5 }}
          />
          <Pressable
            accessibilityLabel={t("common.cancel")}
            className="absolute inset-0"
            onPress={() => setShowCalendarPicker(false)}
          />
          <View
            className="max-h-[80%] w-full rounded-2xl p-4"
            style={{ backgroundColor: theme.bg }}
          >
            <View className="mb-4 flex-row items-center justify-between">
              <Text className="text-19 font-fig-bold text-fg">
                {t("settings.selectCalendar")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.cancel")}
                onPress={() => setShowCalendarPicker(false)}
                hitSlop={16}
              >
                <Text className="text-24 text-neutral-600">×</Text>
              </Pressable>
            </View>
            <ScrollView className="max-h-64">
              {calendars.map((calendar) => (
                <Pressable
                  key={calendar.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: connection?.calendarId === calendar.id }}
                  onPress={() => void handleCalendarSelect(calendar.id)}
                  disabled={busy}
                  className={`mb-2 flex-row items-center justify-between rounded-xl px-4 py-3.5 ${connection?.calendarId === calendar.id ? "bg-accent/10" : "bg-neutral-100"}`}
                >
                  <View>
                    <Text className="text-15.5 text-fg font-fig-bold">{calendar.name}</Text>
                    {calendar.primary ? (
                      <Text className="text-11 text-accent-600">
                        {t("settings.primaryCalendar")}
                      </Text>
                    ) : null}
                  </View>
                  {connection?.calendarId === calendar.id ? (
                    <Text className="text-15 text-accent-600">✓</Text>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
