import {
  fromWire,
  toDisplayError,
  useFamily,
  useNotificationPreferences,
  useSetNotificationPreferences,
  useTelegramLink,
} from "@fm/api";
import {
  useAccounts,
  useFinanceMembers,
  useFinanceSettings,
  useTemplates,
  useUpdateFinanceSettings,
  useWidgets,
} from "@fm/api/finance";
import { useAuth } from "@fm/auth";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useState } from "react";

import { useI18n } from "@/components/i18n";
import { weekdayName } from "@/components/kit/format.ts";
import { formatMoney } from "@/components/kit/money.ts";
import { clockTime, currentMember } from "@/components/screens/settings/currentMember.ts";
import {
  Avatar,
  DangerLink,
  Display,
  GateMessage,
  initialOf,
  Inline,
  LanguageSection,
  LinkSection,
  ListRow,
  Money,
  NotificationsSection,
  PillButton,
  Screen,
  ScreenHeader,
  ScrollBody,
  SettingsLinkRow,
  SettingsList,
  SettingsToggleRow,
  Sheet,
  Stack,
  StatGroup,
  StatTile,
  TelegramSection,
  Text,
} from "@fm/ui";

type SheetName = "privacy" | "pin" | "data" | "advanced";

const telegramBot = (Constants.expoConfig?.extra as { telegramBot?: string } | undefined)?.telegramBot;

export default function SettingsScreen() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const { signOut } = useAuth();

  const members = useFinanceMembers();
  const templates = useTemplates();
  const widgets = useWidgets();
  const accounts = useAccounts();
  const settings = useFinanceSettings();
  const family = useFamily();
  const updateSettings = useUpdateFinanceSettings();
  const telegram = useTelegramLink({ bot: telegramBot, open: Linking.openURL });
  const prefs = useNotificationPreferences();
  const setPrefs = useSetNotificationPreferences();

  const [sheet, setSheet] = useState<SheetName | null>(null);

  const queries = [members, templates, widgets, accounts, settings, family];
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

  const memberList = members.data ?? [];
  const privateOwn = accounts.data?.privateOwn ?? [];
  const me = currentMember(memberList, templates.data, privateOwn);
  const currencyCode = settings.data?.baseCurrencyCode ?? "UAH";
  const version = t("settings.version", { version: Constants.expoConfig?.version ?? "" });
  const familyName = family.data?.family?.name ?? "";
  const templateCount = templates.data?.length ?? 0;
  const widgetCount = widgets.data?.length ?? 0;
  const accountCount =
    (accounts.data?.shared.length ?? 0) + (accounts.data?.privateOwn.length ?? 0);


  const weekday = settings.data?.weekStartsOn ? weekdayName(settings.data.weekStartsOn) : "";
  const facts = settings.data ? [settings.data.baseCurrencyCode, settings.data.timezone, weekday].filter((fact) => fact !== "").join(" · ") : "";

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("settings.title")} />

        <Inline gap="lg">
          <Avatar initial={initialOf(me?.displayName || familyName)} size={64} />
          <Stack grow gap="xs">
            <Display size={19}>{me?.displayName || familyName}</Display>
            <Text variant="note" tone="muted">
              {familyName}
            </Text>
          </Stack>
        </Inline>

        <StatGroup>
          <StatTile value={String(templateCount)} label={t("settings.statTemplates")} />
          <StatTile value={String(widgetCount)} label={t("settings.statWidgets")} />
          <StatTile value={String(accountCount)} label={t("settings.statAccounts")} />
        </StatGroup>

        <Stack gap="md">
          <SettingsLinkRow
            icon="users-three"
            iconTone="accent"
            label={t("settings.family")}
            meta={t("settings.familyMeta", { members: t("common.memberCount", { count: memberList.length }) })}
            onPress={() => router.push("/(app)/household")}
          />
          <SettingsLinkRow
            icon="lightning"
            iconTone="accent"
            label={t("settings.templates")}
            meta={t("settings.templatesMeta", { count: templateCount, name: me?.displayName ?? "" })}
            onPress={() => router.push("/(app)/templates")}
          />
          <SettingsLinkRow
            icon="squares-four"
            iconTone="accent"
            label={t("settings.widgets")}
            meta={t("common.activeCount", { count: widgetCount })}
            onPress={() => router.push("/(app)/widgets")}
          />
          <SettingsLinkRow icon="chart-bar" iconTone="accent" label={t("nav.charts")} onPress={() => router.push("/(app)/charts")} />
          <SettingsLinkRow icon="squares-four" iconTone="accent" label={t("nav.categories")} onPress={() => router.push("/(app)/categories")} />
          <SettingsLinkRow icon="arrows-clockwise" iconTone="accent" label={t("nav.recurring")} onPress={() => router.push("/(app)/recurring")} />
          <SettingsLinkRow icon="trend-up" iconTone="accent" label={t("nav.investments")} onPress={() => router.push("/(app)/investments")} />
          <SettingsLinkRow icon="credit-card" iconTone="accent" label={t("nav.installments")} onPress={() => router.push("/(app)/installments")} />
          <SettingsLinkRow icon="credit-card" iconTone="accent" label={t("subscriptions.title")} onPress={() => router.push("/(app)/subscriptions")} />
          <SettingsLinkRow icon="bell" iconTone="accent" label={t("nav.reminders")} onPress={() => router.push("/(app)/reminders")} />
          <SettingsLinkRow icon="tray" iconTone="accent" label={t("capture.settingsTitle")} onPress={() => router.push("/(app)/capture/settings")} />
        </Stack>

        <Inline gap="md">
          <Stack grow>
            <PillButton title={t("settings.privacy")} onPress={() => setSheet("privacy")} />
          </Stack>
          <Stack grow>
            <PillButton title={t("settings.pin")} onPress={() => setSheet("pin")} />
          </Stack>
        </Inline>

        <LanguageSection hint={t("settings.languageHint")} value={locale} onChange={setLocale} />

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
        />

        <NotificationsSection
          title={t("settings.notifications")}
          failedText={t("settings.notificationsFailed")}
          isError={prefs.isError}
          topics={prefs.data?.topics ?? []}
          muted={prefs.data?.muted ?? []}
          onChange={(next) => setPrefs.mutate(next)}
        />

        <LinkSection title={t("settings.connectedAccounts")} label={t("settings.connectedAccounts")} onPress={() => router.push("/(app)/connected-accounts")} />
        <LinkSection title={t("settings.approveDevice")} label={t("settings.approveDevice")} onPress={() => router.push("/(app)/approve-device")} />

        <SettingsLinkRow icon="database" label={t("settings.data")} onPress={() => setSheet("data")} />
        <SettingsLinkRow icon="sliders-horizontal" label={t("settings.advanced")} onPress={() => setSheet("advanced")} />

        <Text variant="caption" tone="muted" align="center">
          {version}
        </Text>

        <DangerLink title={t("settings.signOut")} onPress={() => void signOut()} />
      </ScrollBody>

      <Sheet visible={sheet === "privacy"} onClose={() => setSheet(null)} title={t("settings.privacy")} scroll>
        {privateOwn.length === 0 ? (
          <Text variant="note" tone="muted">
            {t("common.none")}
          </Text>
        ) : (
          <SettingsList inset="none">
            {privateOwn.map((account, index) => (
              <ListRow
                key={account.id}
                title={account.name}
                divider={index < privateOwn.length - 1}
                trailing={<Money amount={formatMoney(fromWire(account.balance, currencyCode))} size="sm" />}
              />
            ))}
          </SettingsList>
        )}
      </Sheet>
      <Sheet visible={sheet === "pin"} onClose={() => setSheet(null)} title={t("settings.pin")}>
        <SettingsList>
          <SettingsToggleRow
            label={t("settings.pin")}
            value={settings.data?.pinLockEnabled ?? false}
            onValueChange={(next) => updateSettings.mutate({ pinLockEnabled: next })}
          />
        </SettingsList>
      </Sheet>
      <Sheet visible={sheet === "data"} onClose={() => setSheet(null)} title={t("settings.data")}>
        <Stack gap="sm">
          <Text variant="note" tone="muted">
            {facts}
          </Text>
          <Text variant="caption" tone="muted">
            {t("nav.syncedAt", { time: clockTime(settings.dataUpdatedAt) })}
          </Text>
        </Stack>
      </Sheet>
      <Sheet visible={sheet === "advanced"} onClose={() => setSheet(null)} title={t("settings.advanced")}>
        <Text variant="caption" tone="muted">
          {version}
        </Text>
      </Sheet>
    </Screen>
  );
}
