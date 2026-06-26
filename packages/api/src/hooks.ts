import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import {
  Role as FamilyMemberRole,
  InvitationStatus,
  type Family,
  type Invitation,
  type Member as FamilyMember,
} from "@fm/sdk/family/v1/family_pb";

import { toDisplayError, type DisplayError } from "./errors.ts";
import {
  familyGateState,
  familyGateView,
  isNoFamily,
  type FamilyGateInput,
  type FamilyGateState,
  type FamilyGateView,
} from "./family.ts";
import { useClients, useSessionScope } from "./provider.tsx";
import { queryKeys, sessionScopedKey } from "./queryKeys.ts";
import { sessionQuery } from "./sessionQuery.ts";

export { useClients };

function scopedKey<T extends readonly unknown[]>(baseKey: T) {
  const { sessionGeneration, familyId } = useSessionScope();
  return sessionScopedKey(baseKey, sessionGeneration, familyId);
}

export function useUserSettings(options: { enabled?: boolean } = {}) {
  const { family } = useClients();
  const userSettingsKey = scopedKey(queryKeys.userSettings());
  return useQuery({
    queryKey: userSettingsKey,
    queryFn: () => family.getMySettings({}),
    enabled: options.enabled ?? true,
    staleTime: 5 * 60_000,
  });
}

export function useUpdateUserSettings() {
  const { family } = useClients();
  const qc = useQueryClient();
  const userSettingsKey = scopedKey(queryKeys.userSettings());
  return useMutation({
    mutationFn: (input: { locale?: string; timezone?: string }) =>
      family.updateMySettings({ locale: input.locale ?? "", timezone: input.timezone ?? "" }),
    onSuccess: (res) => {
      qc.setQueryData(userSettingsKey, res);
      void qc.invalidateQueries({ queryKey: userSettingsKey });
    },
  });
}

export function useFamily() {
  const { family } = useClients();
  const { memberId } = useSessionScope();
  const familyDetailKey = scopedKey(queryKeys.familyDetail());
  return useQuery(sessionQuery(familyDetailKey, () => family.getFamily({}), memberId));
}

export function useFamilyGateView(
  status: FamilyGateInput["status"],
  isOnboarding: boolean,
  offline: { hasLocalFamily?: boolean; unreachable?: boolean } = {},
): FamilyGateView {
  const { memberId } = useSessionScope();
  const [mountedFor, setMountedFor] = useState<string | null>(null);
  const view = familyGateView({ status, isOnboarding, memberId, mountedFor, ...offline });
  const nextMountedFor = view === "navigator" ? memberId : null;
  if (mountedFor !== nextMountedFor) setMountedFor(nextMountedFor);
  return view;
}

export interface FamilyGateOptions {
  isOnboarding: boolean;
  loadFailed: string;
  offline?: { hasLocalFamily?: boolean; unreachable?: boolean };
}

export interface FamilyGate {
  view: FamilyGateState;
  error: DisplayError | null;
  noFamily: boolean;
  retry: () => void;
  family: ReturnType<typeof useFamily>;
}

export function useFamilyGate({ isOnboarding, loadFailed, offline }: FamilyGateOptions): FamilyGate {
  const family = useFamily();
  const view = familyGateState(useFamilyGateView(family.status, isOnboarding, offline), family.error);
  const { refetch } = family;
  const retry = useCallback(() => void refetch(), [refetch]);
  return {
    view,
    error: view === "error" ? toDisplayError(family.error, loadFailed) : null,
    noFamily: isNoFamily(family.error),
    retry,
    family,
  };
}

export function useMembers(familyId: string) {
  const { family } = useClients();
  const membersKey = scopedKey(queryKeys.members());
  return useQuery({
    queryKey: membersKey,
    queryFn: () => family.listMembers({ familyId }),
    enabled: familyId !== "",
  });
}

export function useCreateFamily() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (name: string) => family.createFamily({ name }),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export function useInviteMember() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (input: { familyId: string; email: string }) => family.inviteMember(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export function useUpdateFamily() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (input: { familyId: string; name: string }) => family.updateFamily(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export function useInvitations(familyId: string, opts: { enabled?: boolean } = {}) {
  const { family } = useClients();
  const invitationsKey = scopedKey(queryKeys.invitations());
  return useQuery({
    queryKey: invitationsKey,
    queryFn: () => family.listInvitations({ familyId }),
    enabled: familyId !== "" && (opts.enabled ?? true),
  });
}

export function useRevokeInvitation() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (invitationId: string) => family.revokeInvitation({ invitationId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export function useRemoveMember() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (input: { familyId: string; userId: string }) => family.removeMember(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export function useLeaveFamily() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (familyId: string) => family.leaveFamily({ familyId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export function useAcceptInvitation() {
  const { family } = useClients();
  const qc = useQueryClient();
  const familyKey = scopedKey(queryKeys.family);
  return useMutation({
    mutationFn: (token: string) => family.acceptInvitation({ token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: familyKey }),
  });
}

export { FamilyMemberRole, InvitationStatus };

export type { Family, FamilyMember, Invitation };
