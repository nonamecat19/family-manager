import { toDisplayError, useFamily, useFamilyGateView } from "@fm/api";
import { usePendingSuggestionsCount } from "@fm/api/capture";
import { Code } from "@connectrpc/connect";
import { GateMessage, Screen, useTabScreenOptions } from "@fm/ui";
import { useRouter, useSegments } from "expo-router";
import type { ReactNode } from "react";

import { useI18n, type TranslationKey } from "../components/i18n/index.tsx";
import { useScreenTitle } from "../components/screenTitle.ts";
import { useCaptureUploadOnForeground } from "./captureUpload.ts";

export interface AppGateView {
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  tabScreenOptions: ReturnType<typeof useTabScreenOptions>;
  pendingSuggestions: number;
}

export interface AppGateProps {
  baseUrl: string;
  serviceUrls?: Record<string, string>;
  children: (view: AppGateView) => ReactNode;
}

export function AppGate({ baseUrl, serviceUrls, children }: AppGateProps) {
  const { t } = useI18n();
  const tabScreenOptions = useTabScreenOptions();
  useScreenTitle();
  const family = useFamily();
  const pendingSuggestions = usePendingSuggestionsCount();
  const router = useRouter();
  const segments = useSegments();
  const isOnboarding = segments[segments.length - 1] === "onboarding";
  const view = useFamilyGateView(family.status, isOnboarding);

  useCaptureUploadOnForeground(baseUrl, serviceUrls);

  if (view === "loading") {
    return (
      <Screen>
        <GateMessage title={t("gate.appName")} body={t("gate.preparing")} />
      </Screen>
    );
  }

  if (view === "blocked") {
    const code = (family.error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) {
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

    const shown = toDisplayError(family.error, t("common.loadFailed"));
    return (
      <Screen>
        <GateMessage
          title={t("gate.errorTitle")}
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={() => void family.refetch()}
        />
      </Screen>
    );
  }

  return <>{children({ t, tabScreenOptions, pendingSuggestions: pendingSuggestions.data ?? 0 })}</>;
}
