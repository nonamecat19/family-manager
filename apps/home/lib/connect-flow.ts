function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function connectWithin(address: string, connect: (address: string) => Promise<void>, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      connect(address),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Bluetooth connection timed out.")), timeoutMs);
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
      throw new Error(`Direct Bluetooth connection failed: ${message(directError)}. Scan failed: ${message(scanError)}`, { cause: scanError });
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
