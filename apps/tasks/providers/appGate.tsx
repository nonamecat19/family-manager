import { useFamilyGate } from "@fm/api";
import { useFamilySettings } from "@fm/api/tasks";
import { GateMessage, Screen, useTabScreenOptions } from "@fm/ui";
import { useRouter, useSegments } from "expo-router";
import type { ReactNode } from "react";

import { useI18n } from "../components/i18n/index.tsx";
import { useScreenTitle } from "../components/screenTitle.ts";
import { useTaskShortcuts } from "../components/task/shortcuts.ts";

export interface AppGateView {
  t: ReturnType<typeof useI18n>["t"];
  tabScreenOptions: ReturnType<typeof useTabScreenOptions>;
  isOnboarding: boolean;
  familyLoaded: boolean;
}

export function FamilySettingsWarmup() {
  useFamilySettings();
  return null;
}

export function AppGate({ children }: { children: (view: AppGateView) => ReactNode }) {
  const { t } = useI18n();
  const tabScreenOptions = useTabScreenOptions();
  useScreenTitle();
  const router = useRouter();
  const segments = useSegments();
  const isOnboarding = segments[segments.length - 1] === "onboarding";
  const gate = useFamilyGate({ isOnboarding, loadFailed: t("common.loadFailed") });
  const creating = segments[segments.length - 1] === "new";
  useTaskShortcuts({ new: () => router.push("/tasks/new") }, gate.view === "ready" && !isOnboarding && !creating);

  if (gate.view === "loading") {
    return (
      <Screen>
        <GateMessage title={t("gate.appName")} body={t("gate.preparing")} />
      </Screen>
    );
  }

  if (gate.view === "noFamily") {
    return (
      <Screen>
        <GateMessage
          title={t("gate.noHouseholdTitle")}
          body={t("gate.noHouseholdBody")}
          actionTitle={t("gate.createHousehold")}
          onAction={() => router.push("/(app)/onboarding")}
        />
      </Screen>
    );
  }

  if (gate.view === "error") {
    return (
      <Screen>
        <GateMessage
          title={t("gate.errorTitle")}
          body={gate.error?.message ?? t("common.loadFailed")}
          reference={gate.error?.reference ? t("common.errorReference", { ref: gate.error.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={gate.retry}
        />
      </Screen>
    );
  }

  return <>{children({ t, tabScreenOptions, isOnboarding, familyLoaded: gate.family.status === "success" })}</>;
}
