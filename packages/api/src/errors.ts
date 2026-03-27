import { Code, ConnectError } from "@connectrpc/connect";
import { ErrorReasonSchema } from "@fm/sdk/common/v1/errors_pb";

import { REQUEST_ID_HEADER } from "./requestId.ts";

export interface DisplayError {
  message: string;
  reference?: string;
  retryable: boolean;
}

export type ErrorTranslator = (
  key: string,
  params?: Record<string, string | number>,
) => string | undefined;

const REFERENCE = /\(ref ([0-9a-z]{1,64})\)/i;

const SAFE_REFERENCE = /^[0-9a-z]{1,64}$/i;

const SAFE_REASON = /^[a-z0-9_]{1,64}$/;

const CODE_KEYS: Partial<Record<Code, string>> = {
  [Code.Aborted]: "errors.code.aborted",
  [Code.DeadlineExceeded]: "errors.code.deadline_exceeded",
  [Code.NotFound]: "errors.code.not_found",
  [Code.PermissionDenied]: "errors.code.permission_denied",
  [Code.ResourceExhausted]: "errors.code.resource_exhausted",
  [Code.Unauthenticated]: "errors.code.unauthenticated",
  [Code.Unavailable]: "errors.code.unavailable",
};

const RETRYABLE = new Set<Code>([
  Code.Unavailable,
  Code.DeadlineExceeded,
  Code.Aborted,
  Code.Unknown,
  Code.ResourceExhausted,
]);

let translator: ErrorTranslator = () => undefined;

export function setErrorTranslator(next: ErrorTranslator): void {
  translator = next;
}

export function errorReason(error: unknown): string | undefined {
  if (!(error instanceof ConnectError)) return undefined;
  const reason = error.findDetails(ErrorReasonSchema)[0]?.reason;
  return reason && SAFE_REASON.test(reason) ? reason : undefined;
}

export function translateFailure(code: Code | undefined, reason?: string, max?: string): string | undefined {
  if (reason && SAFE_REASON.test(reason)) {
    const limit = max && /^\d+$/.test(max) ? Number(max) : undefined;
    const params = limit === undefined ? undefined : { max: limit, count: limit };
    const message = translator(`errors.reason.${reason}`, params);
    if (message !== undefined) return message;
  }
  const key = code === undefined ? undefined : CODE_KEYS[code];
  return key ? translator(key) : undefined;
}

function referenceOf(error: ConnectError): string | undefined {
  const candidates = [
    error.findDetails(ErrorReasonSchema)[0]?.params.ref,
    REFERENCE.exec(error.rawMessage)?.[1],
    error.metadata.get(REQUEST_ID_HEADER),
  ];
  return candidates.find((value): value is string => !!value && SAFE_REFERENCE.test(value));
}

export function toDisplayError(error: unknown, fallback: string): DisplayError {
  if (!(error instanceof ConnectError)) {
    return { message: fallback, retryable: false };
  }

  const max = error.findDetails(ErrorReasonSchema)[0]?.params.max;

  return {
    message: translateFailure(error.code, errorReason(error), max) ?? fallback,
    reference: referenceOf(error),
    retryable: RETRYABLE.has(error.code),
  };
}

export function toErrorText(error: unknown, fallback: string): string {
  const { message, reference } = toDisplayError(error, fallback);
  if (!reference) return message;
  const line = translator("common.errorReference", { ref: reference });
  return line === undefined ? message : `${message}\n${line}`;
}

export function isRefreshRejection(error: unknown): boolean {
  if (!(error instanceof ConnectError)) return false;

  switch (error.code) {
    case Code.Unauthenticated:
    case Code.PermissionDenied:
    case Code.InvalidArgument:
    case Code.NotFound:
      return true;
    default:
      return false;
  }
}
