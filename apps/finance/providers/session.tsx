import { ApiProvider, usePushRegistration } from "@fm/api";
import { useAuth } from "@fm/auth";
import { BootSplash } from "@fm/ui";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { Slot, useRouter, useSegments } from "expo-router";
import { useCallback, useEffect, type ReactNode } from "react";

import { useBootT } from "../components/i18n/index.tsx";
import { financeWidgetController } from "../components/widgets/runtime.ts";

function PushProvider({ children }: { children: ReactNode }) {
  usePushRegistration({ app: "finance" });
  return <>{children}</>;
}

function WidgetSyncProvider({ status, identity, children }: { status: WidgetSessionStatus; identity: string; children: ReactNode }) {
  useWidgetSync(financeWidgetController, status, identity);
  return <>{children}</>;
}

export function SessionGate({ baseUrl, serviceUrls }: { baseUrl: string; serviceUrls?: Record<string, string> }) {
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

  if (status === "loading") {
    return <BootSplash title={bootT("gate.appName")} label={bootT("gate.restoringSession")} />;
  }

  return (
    <ApiProvider baseUrl={baseUrl} serviceUrls={serviceUrls} getAccessToken={getToken} sessionGeneration={sessionGeneration} familyId={familyId} memberId={memberId}>
      <PushProvider>
        <WidgetSyncProvider status={status} identity={`${familyId}:${memberId}`}>
          <Slot />
        </WidgetSyncProvider>
      </PushProvider>
    </ApiProvider>
  );
}
