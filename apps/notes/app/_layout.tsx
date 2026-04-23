import "../global.css";

import {
  ApiProvider,
  createQueryClient,
  isRefreshRejection,
  noteTapTarget,
  useNoteAccessChanges,
  useNotesOpen,
  useOnNotesRefused,
  useNoteOfflineSync,
  useNotificationTap,
  usePushRegistration,
} from "@fm/api";
import { AuthProvider, secureTokenStore, tokensFromResponse, useAuth, type Tokens } from "@fm/auth";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { appTheme, ErrorBoundary, Loading, ThemeProvider } from "@fm/ui/notes-app";
import { useAppFonts } from "@fm/ui/fonts";
import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { AuthService } from "@fm/sdk/auth/v1/auth_pb";
import Constants from "expo-constants";
import { Slot, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { thumbs } from "../components/attachments/thumbs";
import { useThumbnailLifecycle, useUploadDelivery } from "../components/attachments/useAttachments.ts";
import { useBootT } from "../components/i18n/index.ts";
import { useSeedLocale } from "../components/i18n/useSeedLocale.ts";
import { OfflineContext, useCaptureDelivery, useOfflineSession, useOnline } from "../components/offline/index.ts";
import { localNoteStore } from "../components/offline/localStore";
import { dropFromWidgets, reloadWidgets } from "../components/widgets/membership";
import { useShareArrivals, useShareDelivery } from "../components/share/useShares.ts";
import { notesWidgetController } from "../components/widgets/runtime.ts";

const extra = Constants.expoConfig?.extra as
  | { apiBaseUrl?: string; serviceUrls?: Record<string, string> }
  | undefined;

const API_BASE_URL = extra?.apiBaseUrl ?? "http://localhost:8085";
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
  const fontsLoaded = useAppFonts();
  const bootT = useBootT();

  if (!fontsLoaded) {
    return (
      <ThemeProvider theme={appTheme}>
        <Loading label={bootT("app.booting")} />
      </ThemeProvider>
    );
  }

  return (
    <ErrorBoundary
      message={bootT("app.crashed")}
      retryLabel={bootT("common.tryAgain")}
      onError={(error) => console.error("[notes] unhandled render error", error)}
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

  const queryClient = useMemo(() => createQueryClient(), [memberId, familyId]);
  const wasAuthenticated = useRef(false);

  useEffect(
    () => () => {
      void queryClient.cancelQueries();
      queryClient.clear();
    },
    [queryClient],
  );

  useEffect(() => {
    if (status === "authenticated") {
      wasAuthenticated.current = true;
      return;
    }
    if (status !== "anonymous" || !wasAuthenticated.current) return;
    wasAuthenticated.current = false;

    void (async () => {
      try {
        await queryClient.cancelQueries();
      } catch (error) {
        console.warn("[notes] could not cancel in-flight queries on sign-out", error);
      }
      queryClient.clear();
    })();
  }, [status, queryClient]);

  const { session, ready } = useOfflineSession(status === "authenticated", memberId, familyId);

  useEffect(() => {
    if (status !== "anonymous") return;
    thumbs.forgetAll();
    void localNoteStore
      ?.wipeReplica()
      .catch((error) => console.warn("[notes] could not erase the local copy of notes", error));
  }, [status]);

  useEffect(() => {
    if (status === "loading") return;
    const inAuthGroup = segments[0] === "(auth)";

    if (status === "anonymous" && !inAuthGroup) {
      router.replace("/(auth)/login");
    } else if (status === "authenticated" && inAuthGroup) {
      router.replace("/(app)");
    }
  }, [status, segments, router]);

  if (status === "loading" || !ready) return <Loading label={bootT("app.restoring")} />;

  return (
    <ApiProvider
      key={`${memberId}:${familyId}`}
      baseUrl={API_BASE_URL}
      serviceUrls={SERVICE_URLS}
      getAccessToken={getToken}
      queryClient={queryClient}
      sessionGeneration={sessionGeneration}
      familyId={familyId}
      memberId={memberId}
      noteJournal={session ?? undefined}
      noteReplica={session ?? undefined}
    >
      <OfflineContext.Provider value={session}>
      {session ? <OfflineSync /> : null}
      <PushRegistration />
      <NotificationTaps enabled={status === "authenticated"} familyId={familyId} />
      <WidgetSync status={status} identity={`${familyId}:${memberId}`} />
      <FileSync owner={status === "authenticated" && memberId !== "" ? `${familyId}:${memberId}` : ""} />
      <Slot />
      </OfflineContext.Provider>
    </ApiProvider>
  );
}

function OfflineSync() {
  const locale = useSeedLocale();
  useNoteOfflineSync(useOnline() && locale !== null, locale ?? "");
  useCaptureDelivery();
  useUploadDelivery();
  useShareArrivals();
  useShareDelivery();
  return null;
}

function FileSync({ owner }: { owner: string }) {
  const { closed } = useNotesOpen();
  useThumbnailLifecycle(owner, closed);
  return null;
}

function PushRegistration() {
  usePushRegistration({ app: "notes" });
  return null;
}

function NotificationTaps({ enabled, familyId }: { enabled: boolean; familyId: string }) {
  const router = useRouter();
  useNotificationTap((data) => {
    const target = noteTapTarget(data, familyId);
    if (target) router.push(`/(app)/${target.kind}/${target.id}`);
  }, enabled);
  return null;
}

function WidgetSync({ status, identity }: { status: WidgetSessionStatus; identity: string }) {
  useWidgetSync(notesWidgetController, status, identity);
  const changes = useNoteAccessChanges();
  const { closed } = useNotesOpen();
  useOnNotesRefused(dropFromWidgets);
  useEffect(() => {
    if (changes > 0 && !closed && status === "authenticated") reloadWidgets();
  }, [changes, closed, status]);
  return null;
}
