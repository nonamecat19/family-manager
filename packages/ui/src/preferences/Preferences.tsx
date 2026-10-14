import { View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { useUiTranslate } from "../labels.tsx";
import { SettingsChoiceRow, SettingsLinkRow, SettingsList, SettingsSection, SettingsToggleRow } from "../settings/Settings.tsx";
import { Text } from "../text/Text.tsx";
import { LanguageChips, LANGUAGES, type LanguageValue } from "./LanguageChips.tsx";

export interface LanguageSectionProps {
  value: LanguageValue;
  onChange: (next: LanguageValue) => void;
  hint?: string;
  compact?: boolean;
}

export function LanguageSection({ value, onChange, hint, compact = false }: LanguageSectionProps) {
  const tLabel = useUiTranslate();
  if (compact) return <LanguageChips value={value} onChange={onChange} />;
  return (
    <SettingsSection title={tLabel("settings.language")} hint={hint}>
      <SettingsList inset="rows">
        {LANGUAGES.map((option, i) => (
          <SettingsChoiceRow
            key={option.value}
            testID={`language-${option.value}`}
            label={tLabel(option.labelKey)}
            selected={option.value === value}
            divider={i < LANGUAGES.length - 1}
            onPress={() => onChange(option.value)}
          />
        ))}
      </SettingsList>
    </SettingsSection>
  );
}

export interface TelegramSectionStrings {
  title: string;
  hint: string;
  waiting: string;
  connected: string;
  notConnected: string;
  connect: string;
  disconnect: string;
}

export interface TelegramLinkState {
  available: boolean;
  awaiting: boolean;
  identity: unknown;
  connecting: boolean;
  loading: boolean;
  unlinking: boolean;
  connect: () => Promise<unknown>;
  unlink: () => Promise<unknown>;
}

export interface TelegramSectionProps {
  strings: TelegramSectionStrings;
  telegram: TelegramLinkState;
  error?: string | null;
}

export function TelegramSection({ strings, telegram, error }: TelegramSectionProps) {
  if (!telegram.available) return null;
  return (
    <SettingsSection title={strings.title} hint={telegram.awaiting ? strings.waiting : strings.hint}>
      <View className="mb-3">
        <SettingsList inset="content">
          <Text variant="title">{telegram.identity ? strings.connected : strings.notConnected}</Text>
        </SettingsList>
      </View>
      {error ? (
        <View className="mb-3">
          <ErrorText>{error}</ErrorText>
        </View>
      ) : null}
      {telegram.identity ? (
        <Button
          testID="telegram-disconnect"
          title={strings.disconnect}
          size="lg"
          disabled={telegram.unlinking}
          busy={telegram.unlinking}
          onPress={() => void telegram.unlink().catch(() => undefined)}
        />
      ) : (
        <Button
          testID="telegram-connect"
          title={strings.connect}
          size="lg"
          disabled={telegram.connecting || telegram.loading}
          busy={telegram.connecting}
          onPress={() => void telegram.connect().catch(() => undefined)}
        />
      )}
    </SettingsSection>
  );
}

export interface NotificationTopic {
  key: string;
  domain: string;
}

export interface NotificationsSectionProps {
  title: string;
  failedText: string;
  isError: boolean;
  topics: readonly NotificationTopic[];
  muted: readonly string[];
  onChange: (nextMuted: string[]) => void;
}

export function NotificationsSection({ title, failedText, isError, topics, muted, onChange }: NotificationsSectionProps) {
  const tLabel = useUiTranslate();
  const labelOf = (key: string) => {
    const id = `notifications.topic.${key}`;
    const label = tLabel(id);
    return label === id ? humanizeTopic(key) : label;
  };
  const domains = [...new Set(topics.map((topic) => topic.domain))];
  const toggle = (key: string, muteIt: boolean) => {
    const next = new Set(muted);
    if (muteIt) next.add(key);
    else next.delete(key);
    onChange([...next]);
  };

  return (
    <SettingsSection title={title}>
      {isError ? (
        <Text testID="notifications-failed" variant="note" tone="muted">
          {failedText}
        </Text>
      ) : (
        <SettingsList inset="rows">
          {domains.map((domain) => (
            <View key={domain}>
              <SettingsToggleRow
                testID={`notifications-${domain}`}
                label={labelOf(domain)}
                value={!muted.includes(domain)}
                onValueChange={(next) => toggle(domain, !next)}
              />
              {topics
                .filter((topic) => topic.domain === domain)
                .map((topic) => (
                  <SettingsToggleRow
                    key={topic.key}
                    testID={`notifications-${topic.key}`}
                    label={labelOf(topic.key)}
                    indent={16}
                    value={!muted.includes(domain) && !muted.includes(topic.key)}
                    disabled={muted.includes(domain)}
                    onValueChange={(next) => toggle(topic.key, !next)}
                  />
                ))}
            </View>
          ))}
        </SettingsList>
      )}
    </SettingsSection>
  );
}

function humanizeTopic(key: string): string {
  const words = key.split(".").slice(-2).join(" ").replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface LinkSectionProps {
  title: string;
  label: string;
  onPress: () => void;
}

export function LinkSection({ title, label, onPress }: LinkSectionProps) {
  return (
    <SettingsSection title={title}>
      <SettingsLinkRow label={label} onPress={onPress} />
    </SettingsSection>
  );
}
