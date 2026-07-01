import { toJsonString, type DescField, type DescMessage, type MessageShape } from "@bufbuild/protobuf";
import { Code, ConnectError, type Interceptor } from "@connectrpc/connect";

export const AMBIGUOUS_KEY_TTL_MS = 10 * 60_000;

const NOT_APPLIED = new Set<Code>([
  Code.InvalidArgument,
  Code.NotFound,
  Code.AlreadyExists,
  Code.PermissionDenied,
  Code.FailedPrecondition,
  Code.OutOfRange,
  Code.Unimplemented,
  Code.Unauthenticated,
]);

const SETS_STATE = /^(Update|Set|Archive|Reorder|Move|Upsert)/;

export function newIdempotencyKey(): string {
  const random = () => Math.random().toString(36).slice(2);
  return `${Date.now().toString(36)}-${random()}-${random()}`;
}

function firstField(fields: DescField[], message: object): { name: string; value: unknown } {
  const field = fields[0];
  if (!field) return { name: "", value: undefined };
  const values = message as Record<string, unknown>;
  if (!field.oneof) return { name: field.localName, value: values[field.localName] };
  const chosen = values[field.oneof.localName] as { case?: string; value?: unknown } | undefined;
  return { name: chosen?.case ?? "", value: chosen?.value };
}

function targetsOf(fields: DescField[], message: object): string[] {
  const { name, value } = firstField(fields, message);
  if (name.endsWith("IdsInOrder")) return Array.isArray(value) ? (value as string[]) : [];
  if (!name.endsWith("Id") || typeof value !== "string") return [""];
  const id = value.trim();
  return id ? [id] : [];
}

type Unresolved = { key: string; expiresAt: number; method: string; targets: string[] };

export function idempotencyInterceptor(now: () => number = Date.now): Interceptor {
  const unresolved = new Map<string, Unresolved[]>();

  return (next) => async (req) => {
    if (req.stream || !req.method.input.fields.some((field) => field.localName === "idempotencyKey")) {
      return next(req);
    }
    const message = req.message as MessageShape<DescMessage> & { idempotencyKey: string };
    if (message.idempotencyKey) return next(req);

    const fingerprint = `${req.method.name} ${toJsonString(req.method.input, message)}`;
    const waiting = (unresolved.get(fingerprint) ?? []).filter((entry) => entry.expiresAt > now());
    const retained = waiting.shift();
    if (waiting.length > 0) unresolved.set(fingerprint, waiting);
    else unresolved.delete(fingerprint);

    const key = retained?.key ?? newIdempotencyKey();
    const method = req.method.name;
    const targets = targetsOf(req.method.input.fields, message);
    const keyed: typeof message = { ...message, idempotencyKey: key };
    try {
      const response = await next({ ...req, message: keyed });
      if (SETS_STATE.test(method)) {
        for (const [other, entries] of unresolved) {
          const overlaps = entries.some(
            (entry) => entry.method === method && entry.targets.some((target) => targets.includes(target)),
          );
          if (overlaps) unresolved.delete(other);
        }
      }
      return response;
    } catch (error) {
      if (retained || !NOT_APPLIED.has(ConnectError.from(error).code)) {
        const entry = { key, expiresAt: retained?.expiresAt ?? now() + AMBIGUOUS_KEY_TTL_MS, method, targets };
        unresolved.set(fingerprint, [...(unresolved.get(fingerprint) ?? []), entry]);
      }
      throw error;
    }
  };
}
