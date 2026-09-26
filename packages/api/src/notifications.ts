import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getInstallId, useAuth } from "@fm/auth";
import { useEffect, useMemo, useRef } from "react";
import { Platform as RNPlatform } from "react-native";

import type { App, Platform } from "@fm/sdk/notifications/v1/notifications_pb";

import { importNotifications } from "./notificationsModule";
import { watchNotificationTaps } from "./notificationTap.ts";
import { useClients } from "./provider.tsx";
import { queryKeys } from "./queryKeys.ts";
import { PushRegistration } from "./pushRegistration.ts";
import { appToProto, isExpoPushToken, platformToProto, type PushApp } from "./pushToken.ts";

export interface RegisterPushTokenInput {
  token: string;
  platform: Platform;
  app: App;
  deviceId?: string;
}

export function useRegisterPushToken() {
  const { notifications } = useClients();
  return useMutation({
    mutationFn: (input: RegisterPushTokenInput) =>
      notifications.registerPushToken({
        token: input.token,
        platform: input.platform,
        app: input.app,
        deviceId: input.deviceId ?? "",
      }),
  });
}

export function useUnregisterPushToken() {
  const { notifications } = useClients();
  return useMutation({
    mutationFn: (token: string) => notifications.unregisterPushToken({ token }),
  });
}

export function useNotificationPreferences(opts: { enabled?: boolean } = {}) {
  const { notifications } = useClients();
  return useQuery({
    queryKey: queryKeys.notificationPreferences(),
    queryFn: () => notifications.getPreferences({}),
    enabled: opts.enabled ?? true,
  });
}

export function useSetNotificationPreferences() {
  const { notifications } = useClients();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (muted: string[]) => (await notifications.setPreferences({ muted })).muted,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notificationPreferences() }),
  });
}

async function resolveExpoPushToken(): Promise<string | null> {
  if (RNPlatform.OS === "web") return null;

  const [Notifications, { default: Constants }] = await Promise.all([
    importNotifications(),
    import("expo-constants"),
  ]);

  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) return null;

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;
  if (finalStatus !== "granted") {
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }
  if (finalStatus !== "granted") return null;

  const response = await Notifications.getExpoPushTokenAsync({ projectId });
  return isExpoPushToken(response.data) ? response.data : null;
}

export function usePushRegistration({ app }: { app: PushApp }): void {
  const { status, claims, registerBeforeSignOut } = useAuth();
  const { notifications } = useClients();

  const registration = useMemo(
    () =>
      new PushRegistration({
        resolveToken: resolveExpoPushToken,
        register: async (token) =>
          notifications.registerPushToken({
            token,
            platform: platformToProto(RNPlatform.OS),
            app: appToProto(app),
            deviceId: await getInstallId().catch(() => ""),
          }),
        unregister: (token) => notifications.unregisterPushToken({ token }),
      }),
    [notifications, app],
  );

  useEffect(() => {
    if (RNPlatform.OS === "web") return;
    void importNotifications().catch((error) => console.warn("[notifications] not available", error));
  }, []);

  useEffect(() => {
    if (RNPlatform.OS === "web") return;
    return registerBeforeSignOut(() => registration.signOut());
  }, [registerBeforeSignOut, registration]);

  useEffect(() => {
    if (RNPlatform.OS === "web") return;
    if (status !== "authenticated") {
      registration.reset();
      return;
    }
    void registration.sync(claims?.userId ?? "");
  }, [status, claims?.userId, registration]);
}

export function useNotificationTap(onTap: (data: unknown) => void, enabled: boolean): void {
  const latest = useRef(onTap);
  latest.current = onTap;

  useEffect(() => {
    if (!enabled || RNPlatform.OS === "web") return;
    let stopped = false;
    let stop: (() => void) | undefined;
    void importNotifications()
      .then((notifications) => {
        if (!stopped) stop = watchNotificationTaps(notifications, (data) => latest.current(data));
      })
      .catch((error) => console.warn("[notifications] taps are not available", error));
    return () => {
      stopped = true;
      stop?.();
    };
  }, [enabled]);
}

export type { Topic, GetPreferencesResponse } from "@fm/sdk/notifications/v1/notifications_pb";
