import {
  useClearPrefillRules,
  useCaptureSettings,
  useDeletePrefillRule,
  usePrefillRules,
  useUpdateCaptureSettings,
} from "@fm/api/capture";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, ScrollView, Text, TextInput, View } from "react-native";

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
  Screen,
  ScreenHeader,
  SettingsGroup,
  SettingsSection,
  SettingsToggleRow,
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
      Alert.alert(t("common.saveError"), t("capture.settingsSaveError"));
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
      Alert.alert(t("common.saveError"), t("capture.settingsSaveError"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const settingsSaving = saving || updateSettings.isPending;

  const confirmDeletePrefillRule = (rule: NonNullable<typeof prefillRules.data>[number]) => {
    Alert.alert(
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
              Alert.alert(t("capture.prefillRuleDeleted"));
            } catch {
              Alert.alert(t("common.saveError"), t("common.loadFailed"));
            }
          },
        },
      ],
    );
  };

  const confirmClearPrefillRules = () => {
    Alert.alert(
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
              Alert.alert(t("capture.prefillRulesCleared"));
            } catch {
              Alert.alert(t("common.saveError"), t("common.loadFailed"));
            }
          },
        },
      ],
    );
  };

  if (settings.isPending) {
    return (
      <Screen>
        <View className="flex-1 items-center justify-center">
          <Text className="text-13 text-neutral-600">{t("common.loadingEllipsis")}</Text>
        </View>
      </Screen>
    );
  }

  if (settings.isError) {
    return (
      <Screen>
        <View className="flex-1 justify-center gap-2.8 px-5.6">
          <Text className="text-13.5 leading-[21px] text-neutral-600">{t("common.loadFailed")}</Text>
          <Button title={t("common.tryAgain")} onPress={() => void settings.refetch()} />
        </View>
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
      <View className="gap-lg px-5.5 pt-sm">
        <ScreenHeader
          title={t("capture.settingsTitle")}
          onBack={() => router.back()}
          backLabel={t("common.back")}
        />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 11.2, paddingBottom: 96, gap: 12 }}
        showsVerticalScrollIndicator={false}
      >
        <SettingsSection title={t("capture.notificationAccessTitle")}>
          <SettingsGroup>
            {Platform.OS === "android" ? (
              <>
                <Text className="px-3.5 py-2.1 text-12.5 text-neutral-600">
                  {notificationAccess
                    ? t("capture.notificationAccessGranted")
                    : t("capture.notificationAccessNotGranted")}
                </Text>
                <Text className="px-3.5 pb-2.1 text-12.5 text-neutral-600">
                  {t("capture.notificationAccessDesc")}
                </Text>
                {!notificationAccess && (
                  <Button
                    title={t("capture.settingsOpenSystemSettings")}
                    onPress={() => void handleOpenNotificationSettings()}
                  />
                )}
              </>
            ) : (
              <Text className="px-3.5 py-2.1 text-12.5 text-neutral-600">
                {t("capture.iosAndroidNote")}
              </Text>
            )}
          </SettingsGroup>
        </SettingsSection>

        <SettingsSection title={t("capture.settingsGeneral")}>
          <SettingsToggleRow
            label={t("capture.settingsEnabled")}
            value={enabled}
            onValueChange={handleEnabledChange}
            disabled={settingsSaving}
          />
        </SettingsSection>

        {enabled && (
          <>
            <SettingsSection title={t("capture.installedBankApps")}>
              <Text className="mb-2.1 text-12.5 text-neutral-600">
                {t("capture.settingsAllowedAppsDesc")}
              </Text>
              <SettingsGroup>
                {Platform.OS === "android" && installedBankApps.length === 0 && (
                  <Text className="px-3.5 py-2.1 text-12.5 text-neutral-600">
                    {t("capture.allowListEmpty")}
                  </Text>
                )}
                {banksToRender.map((bank) => (
                  <SettingsToggleRow
                    key={bank.packageName}
                    label={bank.name}
                    value={allowedPackages.includes(bank.packageName)}
                    onValueChange={() => togglePackage(bank.packageName)}
                    disabled={settingsSaving}
                  />
                ))}

                <View className="flex-row gap-1.4 pt-1.4">
                  <View className="flex-1">
                    <Text className="mb-0.7 text-12.5 text-neutral-600">
                      {t("capture.settingsCustomPackage")}
                    </Text>
                    <View className="flex-row gap-1.4">
                      <View className="flex-1">
                        <TextInput
                          className="w-full rounded-[12px] border border-neutral-300 bg-white px-2.8 py-1.4 text-13.5"
                          placeholder={PACKAGE_EXAMPLE}
                          value={customPackage}
                          onChangeText={setCustomPackage}
                          editable={!settingsSaving}
                        />
                      </View>
                      <Button
                        title={t("common.add")}
                        onPress={addCustomPackage}
                        disabled={!customPackage.trim() || settingsSaving}
                      />
                    </View>
                  </View>
                </View>

                {allowedPackages
                  .filter((packageName) => !BANK_PRESETS.some((bank) => bank.packageName === packageName))
                  .map((packageName) => (
                    <View
                      key={packageName}
                      className="flex-row items-center justify-between border-b border-divider py-3.5"
                    >
                      <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>
                        {packageName}
                      </Text>
                      <IconButton
                        icon="trash"
                        label={t("common.remove")}
                        onPress={() => removePackage(packageName)}
                        disabled={settingsSaving}
                      />
                    </View>
                  ))}
              </SettingsGroup>
            </SettingsSection>

            <SettingsSection title={t("capture.settingsHowItWorks")}>
              <Text className="text-12.5 leading-[20px] text-neutral-600">
                {t("capture.settingsHowItWorksDesc")}
              </Text>
            </SettingsSection>
          </>
        )}

        <SettingsSection title={t("capture.historyTitle")}>
          <Button
            title={t("capture.historyTitle")}
            onPress={() => router.push("../../captured")}
          />
        </SettingsSection>

        <SettingsSection title={t("capture.prefillRulesTitle")}>
          {prefillRules.isPending ? (
            <Text className="text-12.5 text-neutral-600">{t("common.loadingEllipsis")}</Text>
          ) : prefillRules.isError ? (
            <View className="gap-1.4">
              <Text className="text-12.5 text-neutral-600">{t("common.loadFailed")}</Text>
              <Button title={t("common.tryAgain")} onPress={() => void prefillRules.refetch()} />
            </View>
          ) : (prefillRules.data?.length ?? 0) === 0 ? (
            <Text className="text-12.5 text-neutral-600">{t("capture.prefillRulesEmpty")}</Text>
          ) : (
            <SettingsGroup>
              {prefillRules.data?.map((rule) => (
                <View
                  key={`${rule.matchKind}:${rule.matchValue}`}
                  className="flex-row items-center justify-between border-b border-divider py-2.8"
                >
                  <Text className="flex-1 text-13.5 text-fg">{rule.matchValue}</Text>
                  <IconButton
                    icon="trash"
                    label={t("capture.deletePrefillRule")}
                    onPress={() => confirmDeletePrefillRule(rule)}
                    disabled={deletePrefillRule.isPending || clearPrefillRules.isPending}
                  />
                </View>
              ))}
              <Button
                title={t("capture.clearPrefillRules")}
                onPress={confirmClearPrefillRules}
                disabled={deletePrefillRule.isPending || clearPrefillRules.isPending}
              />
            </SettingsGroup>
          )}
        </SettingsSection>

        <View className="pt-2.1">
          <Button
            title={t("common.save")}
            onPress={handleSave}
            disabled={settingsSaving}
            busy={settingsSaving}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}
