import { toErrorText } from "@fm/api";
import {
  useConnectGoogle,
  useDisconnectGoogle,
  useGoogleCalendars,
  useGoogleConnection,
  useSetGoogleCalendar,
} from "@fm/api/tasks";
import Constants from "expo-constants";
import { useState } from "react";

import { useI18n } from "../i18n/index.tsx";
import { canConnectGoogleHere, requestGoogleServerAuthCode, signOutGoogle } from "./googleSignIn";
import type { GoogleCalendarSectionProps } from "@fm/ui/tasks";

export function useGoogleCalendar(): GoogleCalendarSectionProps {
  const { t } = useI18n();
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

  const messageForError = (caught: unknown) => toErrorText(caught, t("settings.googleConnectError"));

  const handleConnect = async () => {
    setError(undefined);
    if (!canConnectGoogleHere) {
      setError(t("settings.googleConnectOnPhone"));
      return;
    }
    if (typeof webClientId !== "string" || webClientId === "") {
      setError(t("settings.calendarNotConfigured"));
      return;
    }

    try {
      const serverAuthCode = await requestGoogleServerAuthCode(webClientId);
      if (serverAuthCode === undefined) return;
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
      await signOutGoogle();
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

  const connectableHere = isConfigured && canConnectGoogleHere;
  const status = connectionQuery.isPending ? "loading" : isConnected ? "connected" : connectableHere ? "notConnected" : "notConfigured";
  const notConfiguredText = isConfigured ? t("settings.googleConnectOnPhone") : t("settings.calendarNotConfigured");
  const calendarsError = calendarsQuery.isError && isConnected ? messageForError(calendarsQuery.error) : undefined;

  return {
    status,
    strings: {
      title: t("settings.googleCalendar"),
      hint: canConnectGoogleHere ? t("settings.googleCalendarHint") : t("settings.googleCalendarHintOtherDevice"),
      loading: t("common.loadingEllipsis"),
      notConfigured: notConfiguredText,
      notConnected: t("settings.googleNotConnected"),
      connected: t("settings.googleConnected", { email: connection?.email ?? "" }),
      selectedCalendar: connection?.calendarName ? t("settings.calendarSelected", { name: connection.calendarName }) : undefined,
      syncFailed: t("settings.syncFailed"),
      connect: t("settings.connectGoogle"),
      disconnect: t("settings.disconnectGoogle"),
      selectCalendar: t("settings.selectCalendar"),
      primary: t("settings.primaryCalendar"),
      connectedAccounts: t("settings.connectedAccounts"),
    },
    calendars: calendars.map((calendar) => ({ id: calendar.id, name: calendar.name, primary: calendar.primary })),
    calendarId: connection?.calendarId,
    syncFailed: Boolean(connection?.lastError),
    error: [error, calendarsError].filter(Boolean).join("\n") || undefined,
    busy,
    connecting: connectGoogle.isPending,
    disconnecting: disconnectGoogle.isPending,
    pickerOpen: showCalendarPicker,
    onConnect: () => void handleConnect(),
    onDisconnect: () => void handleDisconnect(),
    onOpenPicker: () => setShowCalendarPicker(true),
    onClosePicker: () => setShowCalendarPicker(false),
    onSelectCalendar: (calendarId) => void handleCalendarSelect(calendarId),
  };
}
