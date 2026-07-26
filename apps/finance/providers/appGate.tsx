import { useFamilyGate } from "@fm/api";
import { usePendingSuggestionsCount } from "@fm/api/capture";
import { GateMessage, Screen, useTabScreenOptions } from "@fm/ui";
import { useRouter, useSegments } from "expo-router";
import type { ReactNode } from "react";

import { useI18n, type TranslationKey } from "../i18n/index.tsx";
import { familyGateScreen } from "../lib/familyGate.ts";
import { useScreenTitle } from "../hooks/screenTitle.ts";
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
  const pendingSuggestions = usePendingSuggestionsCount();
  const router = useRouter();
  const segments = useSegments();
  const gate = useFamilyGate({ isOnboarding: segments[segments.length - 1] === "onboarding", loadFailed: t("common.loadFailed") });

  useCaptureUploadOnForeground(baseUrl, serviceUrls);

  const screen = familyGateScreen(gate.view, gate.error, t, {
    createHousehold: () => router.push("/(app)/onboarding"),
    retry: gate.retry,
  });
  if (screen) {
    return (
      <Screen>
        <GateMessage title={screen.title} body={screen.body} reference={screen.reference} actionTitle={screen.actionTitle} onAction={screen.onAction} />
      </Screen>
    );
  }

  return <>{children({ t, tabScreenOptions, pendingSuggestions: pendingSuggestions.data ?? 0 })}</>;
}
