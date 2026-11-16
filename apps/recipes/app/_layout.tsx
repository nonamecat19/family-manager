import "../global.css";

import { ApiProvider, isRefreshRejection, usePushRegistration } from "@fm/api";
import { AuthProvider, secureTokenStore, tokensFromResponse, useAuth, type Tokens } from "@fm/auth";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { appTheme, ErrorBoundary, Loading, ThemeProvider } from "@fm/ui";
import { Alegreya_800ExtraBold } from "@expo-google-fonts/alegreya/800ExtraBold";
import { NunitoSans_400Regular } from "@expo-google-fonts/nunito-sans/400Regular";
import { NunitoSans_500Medium } from "@expo-google-fonts/nunito-sans/500Medium";
import { NunitoSans_600SemiBold } from "@expo-google-fonts/nunito-sans/600SemiBold";
import { NunitoSans_700Bold } from "@expo-google-fonts/nunito-sans/700Bold";
import { NunitoSans_800ExtraBold } from "@expo-google-fonts/nunito-sans/800ExtraBold";
import { useFonts } from "expo-font";

import { useBootT } from "../components/i18n/index.tsx";
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import Constants from "expo-constants";
import { Slot, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect } from "react";

import { cleanUpBaskets } from "../components/basketState.ts";
import { nativeBasketStore } from "../components/basketStorage.ts";
import { recipesWidgetController } from "../components/widgets/runtime.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

const API_BASE_URL = extra?.apiBaseUrl ?? "http://localhost:8084";
const SERVICE_URLS = extra?.serviceUrls;

const refreshClient = createClient(
  AuthService,
  createConnectTransport({
    baseUrl: SERVICE_URLS?.auth ?? API_BASE_URL,
    useBinaryFormat: false,
  }),
);

async function refresh(refreshToken: string): Promise<Tokens> {
  const res = await refreshClient.refresh({ refreshToken });
  return tokensFromResponse(res, Date.now());
}

async function revoke(refreshToken: string): Promise<void> {
  await refreshClient.logout({ refreshToken });
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Alegreya_800ExtraBold,
    NunitoSans_400Regular,
    NunitoSans_500Medium,
    NunitoSans_600SemiBold,
    NunitoSans_700Bold,
    NunitoSans_800ExtraBold,
  });
  const bootT = useBootT();

  if (!fontsLoaded) {
    return (
      <ThemeProvider theme={appTheme}>
        <Loading label={bootT("kitchen.warmingOven")} />
      </ThemeProvider>
    );
  }

  return (
    <ErrorBoundary
      message={bootT("kitchen.somethingBurned")}
      retryLabel={bootT("common.tryAgain")}
      onError={(error) => console.error("[recipes] unhandled render error", error)}
    >
      <ThemeProvider theme={appTheme}>
        <AuthProvider
          store={secureTokenStore}
          refresh={refresh}
          revoke={revoke}
          isRefreshRejection={isRefreshRejection}
        >
          <ApiGate />
          <StatusBar style="dark" />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

function ApiGate() {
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
    <ApiProvider baseUrl={API_BASE_URL} serviceUrls={SERVICE_URLS} getAccessToken={getToken} sessionGeneration={sessionGeneration} familyId={familyId} memberId={memberId}>
      <PushRegistration />
      <BasketCleanup status={status} userId={memberId} familyId={familyId} />
      <WidgetSync status={status} identity={`${familyId}:${memberId}`} />
      <Slot />
    </ApiProvider>
  );
}

function PushRegistration() {
  usePushRegistration({ app: "recipes" });
  return null;
}

function WidgetSync({ status, identity }: { status: WidgetSessionStatus; identity: string }) {
  useWidgetSync(recipesWidgetController, status, identity);
  return null;
}

function BasketCleanup({ status, userId, familyId }: { status: string; userId: string; familyId: string }) {
  useEffect(() => {
    cleanUpBaskets(nativeBasketStore, status, userId, familyId);
  }, [status, userId, familyId]);
  return null;
}
