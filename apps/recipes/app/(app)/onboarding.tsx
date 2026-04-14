import { useCreateFamily } from "@fm/api";
import { useAuth } from "@fm/auth";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { CreateFamilyForm, KeyboardArea, Screen, ScrollArea } from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";

export default function OnboardingScreen() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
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
      <KeyboardArea>
        <ScrollArea centered padding="xl">
          <CreateFamilyForm
            strings={{
              title: t("onboarding.title"),
              body: t("onboarding.body"),
              nameLabel: t("onboarding.familyName"),
              namePlaceholder: t("onboarding.familyNamePlaceholder"),
              submit: t("onboarding.create"),
              submitting: t("onboarding.creating"),
            }}
            name={name}
            onChangeName={setName}
            busy={createFamily.isPending}
            canSubmit={name.trim() !== "" && !createFamily.isPending}
            onSubmit={() => void create()}
            language={{ value: locale, onChange: setLocale }}
          />
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
