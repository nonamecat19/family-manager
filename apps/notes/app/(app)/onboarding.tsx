import { useCreateFamily } from "@fm/api";
import { useAuth } from "@fm/auth";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.ts";
import { Display, Field, PrimaryButton, Screen, LanguageSection } from "@fm/ui/notes-app";

export default function OnboardingScreen() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const { refreshNow } = useAuth();
  const createFamily = useCreateFamily();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  const create = async () => {
    try {
      await createFamily.mutateAsync(name.trim());
    } catch {
      return;
    }
    await refreshNow();
    await queryClient.invalidateQueries();
    router.replace("/(app)");
  };

  return (
    <Screen>
      <View className="flex-1 justify-center gap-5 px-xl">
        <View>
          <Display size={33}>{t("onboarding.title")}</Display>
          <Text className="mt-2.5 font-fig text-15.5 leading-[23px] text-neutral-700">
            {t("onboarding.body")}
          </Text>
        </View>
        <Field
          testID="onboarding-name"
          label={t("onboarding.familyName")}
          value={name}
          onChangeText={setName}
          placeholder={t("onboarding.familyNamePlaceholder")}
        />
        <PrimaryButton
          testID="onboarding-submit"
          title={createFamily.isPending ? t("onboarding.creating") : t("onboarding.create")}
          disabled={name.trim() === "" || createFamily.isPending}
          onPress={() => void create()}
        />
        <LanguageSection compact value={locale} onChange={setLocale} />
      </View>
    </Screen>
  );
}
