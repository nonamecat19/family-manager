import {
  useCaptureSettings,
  useUpdateCaptureSettings,
} from "@fm/api";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, TextInput, View } from "react-native";

import { useI18n } from "@/components/i18n";
import { Text } from "react-native";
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
  { packageName: "com.monobank", name: "MonoBank", verified: true },
  { packageName: "com.privatbank.privat24", name: "Privat24", verified: true },
  { packageName: "com.pumb.mobile", name: "PUMB", verified: false },
  { packageName: "com.sensebank.app", name: "Sense Bank", verified: false },
  { packageName: "com.abank.mobile", name: "A-Bank", verified: false },
  { packageName: "com.raiffeisenbank.mobile", name: "Raiffeisen Bank", verified: false },
];

export default function CaptureSettingsScreen() {
  const { t } = useI18n();
  const router = useRouter();

  const settings = useCaptureSettings();
  const updateSettings = useUpdateCaptureSettings();

  const [enabled, setEnabled] = useState(false);
  const [allowedPackages, setAllowedPackages] = useState<string[]>([]);
  const [customPackage, setCustomPackage] = useState("");

  const handleEnabledChange = (value: boolean) => {
    setEnabled(value);
    if (!value) {
      setAllowedPackages([]);
    }
  };

  const togglePackage = (packageName: string) => {
    setAllowedPackages((prev) =>
      prev.includes(packageName)
        ? prev.filter((p) => p !== packageName)
        : [...prev, packageName],
    );
  };

  const addCustomPackage = () => {
    const pkg = customPackage.trim();
    if (pkg && !allowedPackages.includes(pkg)) {
      setAllowedPackages((prev) => [...prev, pkg]);
      setCustomPackage("");
    }
  };

  const removePackage = (packageName: string) => {
    setAllowedPackages((prev) => prev.filter((p) => p !== packageName));
  };

  const handleSave = async () => {
    try {
      await updateSettings.mutateAsync({ enabled, allowedPackages });
      router.back();
    } catch {
      Alert.alert(t("common.saveError"), t("capture.settingsSaveError"));
    }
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

  // Initialize from settings
  if (settings.data && allowedPackages.length === 0 && !enabled) {
    setEnabled(settings.data.enabled ?? false);
    setAllowedPackages(settings.data.allowedPackages ?? []);
  }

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
        <SettingsSection title={t("capture.settingsGeneral")}>
          <SettingsToggleRow
            label={t("capture.settingsEnabled")}
            value={enabled}
            onValueChange={handleEnabledChange}
            disabled={settings.isPending || updateSettings.isPending}
          />
        </SettingsSection>

        {enabled && (
          <>
            <SettingsSection title={t("capture.settingsAllowedApps")}>
              <Text className="text-12.5 text-neutral-600 mb-2.1">
                {t("capture.settingsAllowedAppsDesc")}
              </Text>

              <SettingsGroup>
                {BANK_PRESETS.map((bank) => (
                  <SettingsToggleRow
                    key={bank.packageName}
                    label={bank.name}
                    value={allowedPackages.includes(bank.packageName)}
                    onValueChange={() => togglePackage(bank.packageName)}
                    disabled={!enabled || updateSettings.isPending}
                  />
                ))}

                <View className="flex-row gap-1.4 pt-1.4">
                  <View className="flex-1">
                    <Text className="text-12.5 text-neutral-600 mb-0.7">{t("capture.settingsCustomPackage")}</Text>
                    <View className="flex-row gap-1.4">
                      <View className="flex-1">
                        <TextInput
                          className="w-full px-2.8 py-1.4 text-13.5 border border-neutral-300 rounded-[12px] bg-white"
                          placeholder="com.example.app"
                          value={customPackage}
                          onChangeText={setCustomPackage}
                          editable={enabled && !updateSettings.isPending}
                        />
                      </View>
                      <Button
                        title={t("common.add")}
                        onPress={addCustomPackage}
                        disabled={!enabled || !customPackage.trim() || updateSettings.isPending}
                      />
                    </View>
                  </View>
                </View>

                {allowedPackages.length > 0 && (
                  <View className="gap-1.4 pt-1.4">
                    {allowedPackages
                      .filter((pkg) => !BANK_PRESETS.some((b) => b.packageName === pkg))
                      .map((pkg) => (
                        <View
                          key={pkg}
                          className="flex-row items-center justify-between py-3.5 border-b border-divider"
                        >
                          <Text className="text-15.5 text-fg" style={{ fontFamily: "NunitoSans_700Bold" }}>
                            {pkg}
                          </Text>
                          <IconButton
                            icon="trash"
                            label={t("common.remove")}
                            onPress={() => removePackage(pkg)}
                            disabled={updateSettings.isPending}
                          />
                        </View>
                      ))}
                  </View>
                )}
              </SettingsGroup>
            </SettingsSection>

            <SettingsSection title={t("capture.settingsHowItWorks")}>
              <Text className="text-12.5 text-neutral-600 leading-[20px]">
                {t("capture.settingsHowItWorksDesc")}
              </Text>
            </SettingsSection>
          </>
        )}

        <View className="pt-2.1">
          <Button
            title={t("common.save")}
            onPress={handleSave}
            disabled={updateSettings.isPending}
            busy={updateSettings.isPending}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}