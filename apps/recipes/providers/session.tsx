import { ApiProvider, usePushRegistration } from "@fm/api";
import { useAuth } from "@fm/auth";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { Loading } from "@fm/ui";
import { useRouter, useSegments } from "expo-router";
import { useCallback, useEffect, type ReactNode } from "react";

import { cleanUpBaskets } from "../components/basketState.ts";
import { nativeBasketStore } from "../components/basketStorage.ts";
import { I18nProvider, useBootT } from "../components/i18n/index.tsx";
import { recipesWidgetController } from "../components/widgets/runtime.ts";

export interface SessionProviderProps {
  apiBaseUrl: string;
  serviceUrls: Record<string, string> | undefined;
  children: ReactNode;
}

export function SessionProvider({ apiBaseUrl, serviceUrls, children }: SessionProviderProps) {
  const bootT = useBootT();
  const { status, getAccessToken, sessionGeneration, claims } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const getToken = useCallback(() => getAccessToken(), [getAccessToken]);
  const familyId = claims?.familyId ?? "";
  const memberId = claims?.userId ?? "";

  useEffect(() => {
    if (status === "loading") return;
    const inAuthGroup = segments[0] === "(auth)";

    if (status === "anonymous" && !inAuthGroup) {
      router.replace("/(auth)/login");
    } else if (status === "authenticated" && inAuthGroup) {
      router.replace("/(app)");
    }
  }, [status, segments, router]);

  if (status === "loading") return <Loading label={bootT("kitchen.restoringSession")} />;

  return (
    <ApiProvider
      baseUrl={apiBaseUrl}
      serviceUrls={serviceUrls}
      getAccessToken={getToken}
      sessionGeneration={sessionGeneration}
      familyId={familyId}
      memberId={memberId}
    >
      <SessionEffectsProvider status={status} userId={memberId} familyId={familyId}>
        <I18nProvider>{children}</I18nProvider>
      </SessionEffectsProvider>
    </ApiProvider>
  );
}

interface SessionEffectsProviderProps {
  status: WidgetSessionStatus;
  userId: string;
  familyId: string;
  children: ReactNode;
}

function SessionEffectsProvider({ status, userId, familyId, children }: SessionEffectsProviderProps) {
  usePushRegistration({ app: "recipes" });
  useEffect(() => {
    cleanUpBaskets(nativeBasketStore, status, userId, familyId);
  }, [status, userId, familyId]);
  useWidgetSync(recipesWidgetController, status, `${familyId}:${userId}`);
  return children;
}
