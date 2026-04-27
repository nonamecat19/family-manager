import { create } from "@bufbuild/protobuf";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  ConnectGoogleRequestSchema,
  DisconnectGoogleRequestSchema,
  GetFamilySettingsRequestSchema,
  GetGoogleConnectionRequestSchema,
  ListGoogleCalendarsRequestSchema,
  SetFamilySettingsRequestSchema,
  SetGoogleCalendarRequestSchema,
} from "@fm/sdk/tasks/v1/tasks_pb";

import { useClients } from "./provider.tsx";
import { queryKeys } from "./queryKeys.ts";

export interface ConnectGoogleInput {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

export function familySettingsRequest(deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  return create(GetFamilySettingsRequestSchema, { deviceTimezone });
}

export function connectGoogleRequest(input: ConnectGoogleInput) {
  return create(ConnectGoogleRequestSchema, {
    code: input.code,
    codeVerifier: input.codeVerifier,
    redirectUri: input.redirectUri,
  });
}

export function setGoogleCalendarRequest(calendarId: string) {
  return create(SetGoogleCalendarRequestSchema, { calendarId });
}

export function googleConnectionQueryKey() {
  return [...queryKeys.taskSettings({ includeGoogle: true }), "connection"] as const;
}

export function googleCalendarsQueryKey() {
  return [...queryKeys.taskSettings({ includeGoogle: true }), "calendars"] as const;
}

export function useFamilySettings() {
  const { tasks } = useClients();

  return useQuery({
    queryKey: queryKeys.taskSettings(),
    queryFn: async () => {
      const response = await tasks.getFamilySettings(familySettingsRequest());
      return response.settings;
    },
  });
}

export function useSetFamilySettings() {
  const { tasks } = useClients();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (timezone: string) => {
      const response = await tasks.setFamilySettings(create(SetFamilySettingsRequestSchema, { timezone }));
      return response.settings;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskSettings() }),
  });
}

export function useGoogleConnection() {
  const { tasks } = useClients();

  return useQuery({
    queryKey: googleConnectionQueryKey(),
    queryFn: async () => {
      const response = await tasks.getGoogleConnection(create(GetGoogleConnectionRequestSchema, {}));
      return response.connection;
    },
  });
}

export function useGoogleCalendars() {
  const { tasks } = useClients();

  return useQuery({
    queryKey: googleCalendarsQueryKey(),
    queryFn: async () => {
      const response = await tasks.listGoogleCalendars(create(ListGoogleCalendarsRequestSchema, {}));
      return response.calendars;
    },
  });
}

export function useConnectGoogle() {
  const { tasks } = useClients();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: ConnectGoogleInput) => {
      const response = await tasks.connectGoogle(connectGoogleRequest(input));
      return response.connection;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskSettings({ includeGoogle: true }) }),
  });
}

export function useDisconnectGoogle() {
  const { tasks } = useClients();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      await tasks.disconnectGoogle(create(DisconnectGoogleRequestSchema, {}));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskSettings({ includeGoogle: true }) }),
  });
}

export function useSetGoogleCalendar() {
  const { tasks } = useClients();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (calendarId: string) => {
      const response = await tasks.setGoogleCalendar(setGoogleCalendarRequest(calendarId));
      return response.connection;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.taskSettings({ includeGoogle: true }) }),
  });
}
