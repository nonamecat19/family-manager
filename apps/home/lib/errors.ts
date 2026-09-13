export type HomeErrorKey =
  | "error.bluetooth"
  | "error.androidOnly"
  | "error.permissions"
  | "error.location"
  | "error.notFound"
  | "error.bluetoothOff"
  | "error.unsupported"
  | "error.timeout"
  | "error.connectFailed"
  | "error.disconnectFirst"
  | "error.address"
  | "error.sameAddress"
  | "error.name"
  | "error.colorLimit"
  | "error.color"
  | "error.hex"
  | "error.brightness";

export class HomeError extends Error {
  readonly key: HomeErrorKey;
  readonly params?: Record<string, string>;

  constructor(key: HomeErrorKey, options?: { params?: Record<string, string>; cause?: unknown }) {
    super(key, { cause: options?.cause });
    this.key = key;
    this.params = options?.params;
  }
}

export function describeError(error: unknown): { key: HomeErrorKey; params?: Record<string, string> } {
  return error instanceof HomeError ? { key: error.key, params: error.params } : { key: "error.bluetooth" };
}
