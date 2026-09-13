import { HomeError } from "./errors.ts";

async function connectWithin(address: string, connect: (address: string) => Promise<void>, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      connect(address),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new HomeError("error.timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function connectByAddress(
  address: string,
  connect: (address: string) => Promise<void>,
  scan: (address: string) => Promise<string>,
  disconnect: (address: string) => Promise<void>,
  timeoutMs = 12_000,
): Promise<string> {
  try {
    await connectWithin(address, connect, timeoutMs);
    return address;
  } catch (directError) {
    await disconnect(address).catch(() => undefined);
    let scannedAddress: string;
    try {
      scannedAddress = await scan(address);
    } catch (scanError) {
      if (scanError instanceof HomeError) throw scanError;
      throw new HomeError("error.connectFailed", { cause: [directError, scanError] });
    }
    try {
      await connectWithin(scannedAddress, connect, timeoutMs);
    } catch (retryError) {
      await disconnect(scannedAddress).catch(() => undefined);
      throw retryError;
    }
    return scannedAddress;
  }
}
