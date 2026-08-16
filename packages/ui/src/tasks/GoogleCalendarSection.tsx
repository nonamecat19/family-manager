import { View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { PickerSheet } from "../overlays/PickerSheet.tsx";
import { SettingsLinkRow, SettingsList, SettingsSection } from "../settings/Settings.tsx";
import { Text } from "../text/Text.tsx";

export type GoogleCalendarStatus = "loading" | "notConfigured" | "notConnected" | "connected";

export interface GoogleCalendarView {
  id: string;
  name: string;
  primary: boolean;
}

export interface GoogleCalendarStrings {
  title: string;
  hint: string;
  loading: string;
  notConfigured: string;
  notConnected: string;
  connected: string;
  selectedCalendar?: string;
  syncFailed: string;
  connect: string;
  disconnect: string;
  selectCalendar: string;
  primary: string;
  connectedAccounts: string;
}

export interface GoogleCalendarSectionProps {
  status: GoogleCalendarStatus;
  strings: GoogleCalendarStrings;
  calendars: readonly GoogleCalendarView[];
  calendarId?: string;
  syncFailed?: boolean;
  error?: string;
  busy?: boolean;
  connecting?: boolean;
  disconnecting?: boolean;
  pickerOpen: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onOpenPicker: () => void;
  onClosePicker: () => void;
  onSelectCalendar: (calendarId: string) => void;
}

export function GoogleCalendarSection({
  status,
  strings,
  calendars,
  calendarId,
  syncFailed = false,
  error,
  busy = false,
  connecting = false,
  disconnecting = false,
  pickerOpen,
  onConnect,
  onDisconnect,
  onOpenPicker,
  onClosePicker,
  onSelectCalendar,
}: GoogleCalendarSectionProps) {
  const connected = status === "connected";
  const headline =
    status === "loading" ? strings.loading : connected ? strings.connected : status === "notConnected" ? strings.notConnected : strings.notConfigured;
  return (
    <>
      <SettingsSection title={strings.title} hint={strings.hint}>
        <SettingsList inset="content" gap="xs">
          <Text variant={status === "loading" ? "small" : "title"} tone={status === "loading" ? "muted" : "default"}>
            {headline}
          </Text>
          {connected && strings.selectedCalendar ? (
            <Text variant="note" tone="muted">
              {strings.selectedCalendar}
            </Text>
          ) : null}
          {connected && syncFailed ? (
            <Text variant="note" tone="danger">
              {strings.syncFailed}
            </Text>
          ) : null}
        </SettingsList>
        {connected ? (
          <View style={{ marginTop: 12, gap: 12 }}>
            <Button title={strings.disconnect} onPress={onDisconnect} disabled={busy} busy={disconnecting} />
            <Button title={strings.selectCalendar} tone="quiet" onPress={onOpenPicker} disabled={busy || calendars.length === 0} />
          </View>
        ) : status === "notConnected" ? (
          <View style={{ marginTop: 12 }}>
            <Button title={strings.connect} onPress={onConnect} disabled={busy} busy={connecting} />
          </View>
        ) : null}
        {error ? (
          <View style={{ marginTop: 8 }}>
            <ErrorText>{error}</ErrorText>
          </View>
        ) : null}
      </SettingsSection>

      <SettingsSection title={strings.connectedAccounts}>
        <SettingsLinkRow
          icon="calendar-dots"
          iconTone="accent"
          label={strings.title}
          meta={connected ? strings.connected : strings.notConnected}
          onPress={() => {
            if (connected) onOpenPicker();
            else if (status === "notConnected") onConnect();
          }}
        />
      </SettingsSection>

      <PickerSheet
        visible={pickerOpen}
        title={strings.selectCalendar}
        options={calendars.map((calendar) => ({ value: calendar.id, label: calendar.name, description: calendar.primary ? strings.primary : undefined, disabled: busy }))}
        value={calendarId ?? null}
        onChange={onSelectCalendar}
        onClose={onClosePicker}
        testID="google-calendars"
      />
    </>
  );
}
