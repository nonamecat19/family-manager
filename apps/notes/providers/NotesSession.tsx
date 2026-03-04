import {
  ApiProvider,
  createQueryClient,
  noteTapTarget,
  useNoteAccessChanges,
  useNotesOpen,
  useOnNotesRefused,
  useNoteOfflineSync,
  useNotificationTap,
  usePushRegistration,
} from "@fm/api";
import { sessionRedirect } from "@fm/api/session";
import { useAuth } from "@fm/auth";
import { useWidgetSync, type WidgetSessionStatus } from "@fm/widgets";
import { Loading } from "@fm/ui/notes-app";
import { Slot, useRouter, useSegments } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { thumbs } from "../components/attachments/thumbs";
import { useThumbnailLifecycle, useUploadDelivery } from "../components/attachments/useAttachments.ts";
import { useBootT } from "../components/i18n/index.ts";
import { useSeedLocale } from "../components/i18n/useSeedLocale.ts";
import { OfflineContext, useCaptureDelivery, useOfflineSession, useOnline } from "../components/offline/index.ts";
import { localNoteStore } from "../components/offline/localStore";
import { useShareArrivals, useShareDelivery } from "../components/share/useShares.ts";
import { dropFromWidgets, reloadWidgets } from "../components/widgets/membership";
import { notesWidgetController } from "../components/widgets/runtime.ts";

export interface NotesSessionProviderProps {
  apiBaseUrl: string;
  serviceUrls: Record<string, string> | undefined;
}

export function NotesSessionProvider({ apiBaseUrl, serviceUrls }: NotesSessionProviderProps) {
  const bootT = useBootT();
  const { status, getAccessToken, sessionGeneration, claims } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const getToken = useCallback(() => getAccessToken(), [getAccessToken]);
  const familyId = claims?.familyId ?? "";
  const memberId = claims?.userId ?? "";

  const queryClient = useMemo(() => createQueryClient(), [memberId, familyId]);
  const wasAuthenticated = useRef(false);

  useEffect(() => {
    setStatusBarStyle("dark");
  }, []);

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
    void localNoteStore?.wipeReplica().catch((error) => console.warn("[notes] could not erase the local copy of notes", error));
  }, [status]);

  useEffect(() => {
    const target = sessionRedirect(status, segments[0]);
    if (target) router.replace(target);
  }, [status, segments, router]);

  if (status === "loading" || !ready) return <Loading label={bootT("app.restoring")} />;

  return (
    <ApiProvider
      key={`${memberId}:${familyId}`}
      baseUrl={apiBaseUrl}
      serviceUrls={serviceUrls}
      getAccessToken={getToken}
      queryClient={queryClient}
      sessionGeneration={sessionGeneration}
      familyId={familyId}
      memberId={memberId}
      noteJournal={session ?? undefined}
      noteReplica={session ?? undefined}
    >
      <OfflineContext.Provider value={session}>
        {session ? <OfflineSyncProvider /> : null}
        <PushProvider />
        <NotificationTapProvider enabled={status === "authenticated"} familyId={familyId} />
        <WidgetSyncProvider status={status} identity={`${familyId}:${memberId}`} />
        <FileSyncProvider owner={status === "authenticated" && memberId !== "" ? `${familyId}:${memberId}` : ""} />
        <Slot />
      </OfflineContext.Provider>
    </ApiProvider>
  );
}

function OfflineSyncProvider() {
  const locale = useSeedLocale();
  useNoteOfflineSync(useOnline() && locale !== null, locale ?? "");
  useCaptureDelivery();
  useUploadDelivery();
  useShareArrivals();
  useShareDelivery();
  return null;
}

function FileSyncProvider({ owner }: { owner: string }) {
  const { closed } = useNotesOpen();
  useThumbnailLifecycle(owner, closed);
  return null;
}

function PushProvider() {
  usePushRegistration({ app: "notes" });
  return null;
}

function NotificationTapProvider({ enabled, familyId }: { enabled: boolean; familyId: string }) {
  const router = useRouter();
  useNotificationTap((data) => {
    const target = noteTapTarget(data, familyId);
    if (target) router.push(`/(app)/${target.kind}/${target.id}`);
  }, enabled);
  return null;
}

function WidgetSyncProvider({ status, identity }: { status: WidgetSessionStatus; identity: string }) {
  useWidgetSync(notesWidgetController, status, identity);
  const changes = useNoteAccessChanges();
  const { closed } = useNotesOpen();
  useOnNotesRefused(dropFromWidgets);
  useEffect(() => {
    if (changes > 0 && !closed && status === "authenticated") reloadWidgets();
  }, [changes, closed, status]);
  return null;
}
