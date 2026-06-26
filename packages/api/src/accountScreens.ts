import { Code, ConnectError } from "@connectrpc/connect";
import { tokensFromResponse, type Tokens } from "@fm/auth";
import type { Identity } from "@fm/sdk/auth/v1/auth_pb";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { toDisplayError, toErrorText } from "./errors.ts";
import { useCreateFamily } from "./hooks.ts";
import { useIdentities, useUnlinkIdentity } from "./identities.ts";
import { useApproveDeviceLogin, useDenyDeviceLogin } from "./login.ts";
import { useClients } from "./provider.tsx";

export type SignInMode = "login" | "register";

export interface SignInFields {
  email: string;
  password: string;
  name: string;
}

export interface SignInClient {
  register(request: { email: string; password: string; name: string }): Promise<unknown>;
  login(request: { email: string; password: string }): Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number | bigint;
  }>;
}

export interface SignInFallback {
  login: string;
  register: string;
}

export interface SignInFailure {
  message: string;
  reference: string | null;
}

export function canSubmitSignIn(fields: Pick<SignInFields, "email" | "password">, busy: boolean): boolean {
  return fields.email.trim() !== "" && fields.password !== "" && !busy;
}

export async function submitSignIn(
  auth: SignInClient,
  signIn: (tokens: Tokens) => Promise<void> | void,
  mode: SignInMode,
  { email, password, name }: SignInFields,
  now: () => number = () => Date.now(),
): Promise<void> {
  if (mode === "register") {
    await auth.register({ email, password, name });
  }
  const res = await auth.login({ email, password });
  await signIn(tokensFromResponse(res, now()));
}

export function signInFailure(error: unknown, mode: SignInMode, fallback: SignInFallback): SignInFailure {
  const shown = toDisplayError(error, mode === "register" ? fallback.register : fallback.login);
  return { message: shown.message, reference: shown.reference ?? null };
}

export interface SignInFormOptions {
  signIn: (tokens: Tokens) => Promise<void> | void;
  fallback: SignInFallback;
}

export interface SignInForm extends SignInFields {
  mode: SignInMode;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  setName: (value: string) => void;
  toggleMode: () => void;
  busy: boolean;
  canSubmit: boolean;
  error: string | null;
  reference: string | null;
  submit: () => Promise<void>;
}

export function useSignInForm({ signIn, fallback }: SignInFormOptions): SignInForm {
  const { auth } = useClients();
  const [mode, setMode] = useState<SignInMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setReference(null);
    setBusy(true);
    try {
      await submitSignIn(auth, signIn, mode, { email, password, name });
    } catch (e) {
      const failure = signInFailure(e, mode, fallback);
      setError(failure.message);
      setReference(failure.reference);
    } finally {
      setBusy(false);
    }
  };

  const toggleMode = () => {
    setMode(mode === "login" ? "register" : "login");
    setError(null);
  };

  return {
    mode,
    email,
    password,
    name,
    setEmail,
    setPassword,
    setName,
    toggleMode,
    busy,
    canSubmit: canSubmitSignIn({ email, password }, busy),
    error,
    reference,
    submit,
  };
}

export interface CreateFamilySteps {
  create: (name: string) => Promise<unknown>;
  refreshNow: () => Promise<void>;
  invalidate: () => Promise<void>;
  onDone: () => void;
}

export async function createFamilyAndEnter(steps: CreateFamilySteps, name: string): Promise<boolean> {
  try {
    await steps.create(name.trim());
  } catch {
    return false;
  }
  await steps.refreshNow();
  await steps.invalidate();
  steps.onDone();
  return true;
}

export function canCreateFamily(name: string, creating: boolean): boolean {
  return name.trim() !== "" && !creating;
}

export interface CreateFamilyFlowOptions {
  refreshNow: () => Promise<void>;
  onDone: () => void;
}

export interface CreateFamilyFlow {
  name: string;
  setName: (value: string) => void;
  creating: boolean;
  canSubmit: boolean;
  create: () => Promise<void>;
}

export function useCreateFamilyFlow({ refreshNow, onDone }: CreateFamilyFlowOptions): CreateFamilyFlow {
  const createFamily = useCreateFamily();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  const create = async () => {
    await createFamilyAndEnter(
      {
        create: (trimmed) => createFamily.mutateAsync(trimmed),
        refreshNow,
        invalidate: () => queryClient.invalidateQueries(),
        onDone,
      },
      name,
    );
  };

  return {
    name,
    setName,
    creating: createFamily.isPending,
    canSubmit: canCreateFamily(name, createFamily.isPending),
    create,
  };
}

export interface ApproveDeviceMessages {
  notFound: string;
  tooManyAttempts: string;
  failed: string;
}

export function approveDeviceError(error: unknown, messages: ApproveDeviceMessages): string {
  const code = error instanceof ConnectError ? error.code : undefined;
  if (code === Code.NotFound) return messages.notFound;
  if (code === Code.ResourceExhausted) return messages.tooManyAttempts;
  return toErrorText(error, messages.failed);
}

export interface DeviceDecision {
  isError: boolean;
  error: unknown;
}

export function deviceDecisionError(
  approve: DeviceDecision,
  deny: DeviceDecision,
  messages: ApproveDeviceMessages,
): string | null {
  if (approve.isError) return approveDeviceError(approve.error, messages);
  if (deny.isError) return approveDeviceError(deny.error, messages);
  return null;
}

export interface ApproveDevice {
  busy: boolean;
  error: string | null;
  approve: (userCode: string, done: () => void) => void;
  deny: (userCode: string, done: () => void) => void;
}

export function useApproveDevice({ messages }: { messages: ApproveDeviceMessages }): ApproveDevice {
  const approve = useApproveDeviceLogin();
  const deny = useDenyDeviceLogin();
  const { mutate: approveMutate } = approve;
  const { mutate: denyMutate } = deny;

  return {
    busy: approve.isPending || deny.isPending,
    error: deviceDecisionError(approve, deny, messages),
    approve: useCallback((code, done) => approveMutate(code, { onSuccess: done }), [approveMutate]),
    deny: useCallback((code, done) => denyMutate(code, { onSuccess: done }), [denyMutate]),
  };
}

export type ConnectedAccountsStatus = "loading" | "error" | "empty" | "ready";

export function connectedAccountsStatus(isPending: boolean, isError: boolean, rows: number): ConnectedAccountsStatus {
  if (isPending) return "loading";
  if (isError) return "error";
  return rows === 0 ? "empty" : "ready";
}

export interface ConnectedAccountsMessages {
  unlinkFailed: string;
  loadFailed: string;
}

export interface ConnectedAccounts {
  status: ConnectedAccountsStatus;
  rows: Identity[];
  loadError: string | null;
  unlinkError: string | null;
  unlinkBusy: boolean;
  unlinking: Identity | null;
  ask: (identity: Identity) => void;
  dismiss: () => void;
  confirm: () => void;
}

export function useConnectedAccounts({ unlinkFailed, loadFailed }: ConnectedAccountsMessages): ConnectedAccounts {
  const identities = useIdentities();
  const unlink = useUnlinkIdentity();
  const [unlinking, setUnlinking] = useState<Identity | null>(null);

  const rows = identities.data ?? [];

  const confirm = () => {
    if (!unlinking) return;
    unlink.mutate(
      { provider: unlinking.provider, externalId: unlinking.externalId },
      { onSuccess: () => setUnlinking(null) },
    );
  };

  return {
    status: connectedAccountsStatus(identities.isPending, identities.isError, rows.length),
    rows,
    loadError: identities.isError ? toErrorText(identities.error, loadFailed) : null,
    unlinkError: unlink.isError ? toErrorText(unlink.error, unlinkFailed) : null,
    unlinkBusy: unlink.isPending,
    unlinking,
    ask: setUnlinking,
    dismiss: () => setUnlinking(null),
    confirm,
  };
}
