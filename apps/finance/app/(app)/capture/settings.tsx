import {
  useClearPrefillRules,
  useCaptureSettings,
  useDeletePrefillRule,
  usePrefillRules,
  useUpdateCaptureSettings,
} from "@fm/api/capture";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import { useI18n } from "@/components/i18n";
import {
  getInstalledNotificationApps,
  getNotificationAccessStatus,
  openNotificationAccessSettings,
  updateNotificationListenerSettings,
  type InstalledNotificationApp,
} from "@/modules/notification-listener";
import {
  Button,
  IconButton,
  Inline,
  ListRow,
  Loading,
  Screen,
  ScreenHeader,
  ScrollArea,
  SettingsList,
  SettingsSection,
  SettingsToggleRow,
  Spacer,
  Stack,
  Text,
  TextField,
  showAlert,
} from "@fm/ui";

const BANK_PRESETS = [
  { packageName: "com.ftband.mono", name: "Monobank", verified: true },
  { packageName: "ua.privatbank.ap24", name: "Privat24", verified: true },
  { packageName: "ua.com.pumb.mobile", name: "PUMB", verified: false },
  { packageName: "ua.alfabank.mobile.android", name: "Sense Bank", verified: false },
  { packageName: "ru.alfabank.mobile.ua.android", name: "Sense Bank", verified: false },
  { packageName: "com.abank.mobile", name: "A-Bank", verified: false },
  { packageName: "com.raiffeisenbank.mobile", name: "Raiffeisen Bank", verified: false },
];

const PACKAGE_EXAMPLE = "com.example.app";

export default function CaptureSettingsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const settings = useCaptureSettings();
  const updateSettings = useUpdateCaptureSettings();
  const prefillRules = usePrefillRules();
  const deletePrefillRule = useDeletePrefillRule();
  const clearPrefillRules = useClearPrefillRules();
  const [enabled, setEnabled] = useState(false);
  const [allowedPackages, setAllowedPackages] = useState<string[]>([]);
  const [customPackage, setCustomPackage] = useState("");
  const [installedApps, setInstalledApps] = useState<InstalledNotificationApp[]>([]);
  const [notificationAccess, setNotificationAccess] = useState(false);
  const [deviceAppsLoaded, setDeviceAppsLoaded] = useState(Platform.OS !== "android");
  const [settingsInitialized, setSettingsInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (settings.isPending || !deviceAppsLoaded || settingsInitialized) return;
    const savedPackages = settings.data?.allowedPackages ?? [];
    setEnabled(settings.data?.enabled ?? false);
    setAllowedPackages(
      settings.data?.configured
        ? savedPackages
        : BANK_PRESETS.filter((bank) => installedApps.some((app) => app.packageName === bank.packageName))
            .map((bank) => bank.packageName),
    );
    setSettingsInitialized(true);
  }, [deviceAppsLoaded, installedApps, settings.data, settings.isPending, settingsInitialized]);

  const refreshDeviceState = useCallback(async () => {
    if (Platform.OS !== "android") return;
    const [access, apps] = await Promise.all([
      getNotificationAccessStatus(),
      getInstalledNotificationApps(),
    ]);
    setNotificationAccess(access);
    setInstalledApps(apps);
    setDeviceAppsLoaded(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshDeviceState();
    }, [refreshDeviceState]),
  );

  const handleEnabledChange = (value: boolean) => {
    setEnabled(value);
    if (!value) setAllowedPackages([]);
  };

  const togglePackage = (packageName: string) => {
    setAllowedPackages((previous) =>
      previous.includes(packageName)
        ? previous.filter((item) => item !== packageName)
        : [...previous, packageName],
    );
  };

  const addCustomPackage = () => {
    const packageName = customPackage.trim();
    if (packageName && !allowedPackages.includes(packageName)) {
      setAllowedPackages((previous) => [...previous, packageName]);
      setCustomPackage("");
    }
  };

  const removePackage = (packageName: string) => {
    setAllowedPackages((previous) => previous.filter((item) => item !== packageName));
  };

  const handleOpenNotificationSettings = async () => {
    try {
      await openNotificationAccessSettings();
    } catch {
      showAlert(t("common.saveError"), t("capture.settingsSaveError"));
    }
  };

  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await updateSettings.mutateAsync({ enabled, allowedPackages });
      if (Platform.OS === "android") {
        await updateNotificationListenerSettings({ enabled, allowedPackages });
      }
      router.back();
    } catch {
      showAlert(t("common.saveError"), t("capture.settingsSaveError"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const settingsSaving = saving || updateSettings.isPending;

  const confirmDeletePrefillRule = (rule: NonNullable<typeof prefillRules.data>[number]) => {
    showAlert(
      t("capture.deletePrefillRule"),
      t("capture.deletePrefillRuleBody", { value: rule.matchValue }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("capture.deletePrefillRule"),
          style: "destructive",
          onPress: async () => {
            try {
              await deletePrefillRule.mutateAsync({
                matchKind: rule.matchKind,
                matchValue: rule.matchValue,
              });
              showAlert(t("capture.prefillRuleDeleted"));
            } catch {
              showAlert(t("common.saveError"), t("common.loadFailed"));
            }
          },
        },
      ],
    );
  };

  const confirmClearPrefillRules = () => {
    showAlert(
      t("capture.clearPrefillRulesTitle"),
      t("capture.clearPrefillRulesBody"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("capture.clearPrefillRules"),
          style: "destructive",
          onPress: async () => {
            try {
              await clearPrefillRules.mutateAsync();
              showAlert(t("capture.prefillRulesCleared"));
            } catch {
              showAlert(t("common.saveError"), t("common.loadFailed"));
            }
          },
        },
      ],
    );
  };

  if (settings.isPending) {
    return (
      <Screen>
        <Loading label={t("common.loadingEllipsis")} />
      </Screen>
    );
  }

  if (settings.isError) {
    return (
      <Screen>
        <Stack grow justify="center" gap="md" paddingX="xl">
          <Text variant="small" tone="muted">
            {t("common.loadFailed")}
          </Text>
          <Button title={t("common.tryAgain")} onPress={() => void settings.refetch()} />
        </Stack>
      </Screen>
    );
  }

  const installedBankApps = BANK_PRESETS.flatMap((bank) => {
    const app = installedApps.find((installed) => installed.packageName === bank.packageName);
    return app ? [{ ...bank, label: app.label }] : [];
  });
  const banksToRender = Platform.OS === "android"
    ? installedBankApps.map((bank) => ({ ...bank, name: bank.label }))
    : BANK_PRESETS;

  return (
    <Screen>
      <Stack paddingX="xl" paddingY="sm">
        <ScreenHeader title={t("capture.settingsTitle")} onBack={() => router.back()} backLabel={t("common.back")} />
      </Stack>

      <ScrollArea grow padding="md" gap="md">
        <SettingsSection title={t("capture.notificationAccessTitle")}>
          <SettingsList inset="content" gap="sm">
            {Platform.OS === "android" ? (
              <>
                <Text variant="note" tone="muted">
                  {notificationAccess ? t("capture.notificationAccessGranted") : t("capture.notificationAccessNotGranted")}
                </Text>
                <Text variant="note" tone="muted">
                  {t("capture.notificationAccessDesc")}
                </Text>
                {!notificationAccess ? (
                  <Button title={t("capture.settingsOpenSystemSettings")} onPress={() => void handleOpenNotificationSettings()} />
                ) : null}
              </>
            ) : (
              <Text variant="note" tone="muted">
                {t("capture.iosAndroidNote")}
              </Text>
            )}
          </SettingsList>
        </SettingsSection>

        <SettingsSection title={t("capture.settingsGeneral")}>
          <SettingsToggleRow label={t("capture.settingsEnabled")} value={enabled} onValueChange={handleEnabledChange} disabled={settingsSaving} />
        </SettingsSection>

        {enabled ? (
          <>
            <SettingsSection title={t("capture.installedBankApps")} hint={t("capture.settingsAllowedAppsDesc")}>
              <SettingsList gap="sm">
                {Platform.OS === "android" && installedBankApps.length === 0 ? (
                  <Text variant="note" tone="muted">
                    {t("capture.allowListEmpty")}
                  </Text>
                ) : null}
                {banksToRender.map((bank) => (
                  <SettingsToggleRow
                    key={bank.packageName}
                    label={bank.name}
                    value={allowedPackages.includes(bank.packageName)}
                    onValueChange={() => togglePackage(bank.packageName)}
                    disabled={settingsSaving}
                  />
                ))}
                <Inline gap="sm" align="end">
                  <Stack grow>
                    <TextField
                      label={t("capture.settingsCustomPackage")}
                      placeholder={PACKAGE_EXAMPLE}
                      value={customPackage}
                      onChangeText={setCustomPackage}
                      editable={!settingsSaving}
                      autoCapitalize="none"
                    />
                  </Stack>
                  <Button title={t("common.add")} onPress={addCustomPackage} disabled={!customPackage.trim() || settingsSaving} />
                </Inline>
                {allowedPackages
                  .filter((packageName) => !BANK_PRESETS.some((bank) => bank.packageName === packageName))
                  .map((packageName) => (
                    <ListRow
                      key={packageName}
                      title={packageName}
                      divider
                      trailing={<IconButton icon="trash" label={t("common.remove")} onPress={() => removePackage(packageName)} disabled={settingsSaving} />}
                    />
                  ))}
              </SettingsList>
            </SettingsSection>

            <SettingsSection title={t("capture.settingsHowItWorks")}>
              <Text variant="note" tone="muted">
                {t("capture.settingsHowItWorksDesc")}
              </Text>
            </SettingsSection>
          </>
        ) : null}

        <SettingsSection title={t("capture.historyTitle")}>
          <Button title={t("capture.historyTitle")} onPress={() => router.push("../../captured")} />
        </SettingsSection>

        <SettingsSection title={t("capture.prefillRulesTitle")}>
          {prefillRules.isPending ? (
            <Text variant="note" tone="muted">
              {t("common.loadingEllipsis")}
            </Text>
          ) : prefillRules.isError ? (
            <Stack gap="sm">
              <Text variant="note" tone="muted">
                {t("common.loadFailed")}
              </Text>
              <Button title={t("common.tryAgain")} onPress={() => void prefillRules.refetch()} />
            </Stack>
          ) : (prefillRules.data?.length ?? 0) === 0 ? (
            <Text variant="note" tone="muted">
              {t("capture.prefillRulesEmpty")}
            </Text>
          ) : (
            <SettingsList gap="sm">
              {prefillRules.data?.map((rule) => (
                <ListRow
                  key={`${rule.matchKind}:${rule.matchValue}`}
                  title={rule.matchValue}
                  divider
                  trailing={
                    <IconButton
                      icon="trash"
                      label={t("capture.deletePrefillRule")}
                      onPress={() => confirmDeletePrefillRule(rule)}
                      disabled={deletePrefillRule.isPending || clearPrefillRules.isPending}
                    />
                  }
                />
              ))}
              <Button
                title={t("capture.clearPrefillRules")}
                onPress={confirmClearPrefillRules}
                disabled={deletePrefillRule.isPending || clearPrefillRules.isPending}
              />
            </SettingsList>
          )}
        </SettingsSection>

        <Button title={t("common.save")} onPress={handleSave} disabled={settingsSaving} busy={settingsSaving} />
        <Spacer size="2xl" />
      </ScrollArea>
    </Screen>
  );
}
