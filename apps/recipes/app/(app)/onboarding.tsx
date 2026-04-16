import { useCreateFamilyFlow } from "@fm/api/account";
import { useAuth } from "@fm/auth";
import { useRouter } from "expo-router";
import { CreateFamilyForm, KeyboardArea, Screen, ScrollArea } from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";

export default function OnboardingScreen() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const { refreshNow } = useAuth();
  const flow = useCreateFamilyFlow({ refreshNow, onDone: () => router.replace("/(app)") });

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
            name={flow.name}
            onChangeName={flow.setName}
            busy={flow.creating}
            canSubmit={flow.canSubmit}
            onSubmit={() => void flow.create()}
            language={{ value: locale, onChange: setLocale }}
          />
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
