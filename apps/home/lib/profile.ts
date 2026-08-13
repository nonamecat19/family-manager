import type { Characteristic } from "react-native-ble-manager";

export type LedProfile = "MELK-OA10" | "HiLighting";

export interface LedTarget {
  profile: LedProfile;
  service: string;
  characteristic: string;
  withResponse: boolean;
}

const MELK_SERVICE = "0000fff0-0000-1000-8000-00805f9b34fb";
const MELK_WRITE = "0000fff3-0000-1000-8000-00805f9b34fb";
const HILIGHTING_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const HILIGHTING_WRITE = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";

function canonicalUuid(uuid: string): string {
  const value = uuid.toLowerCase();
  return /^[0-9a-f]{4}$/.test(value)
    ? `0000${value}-0000-1000-8000-00805f9b34fb`
    : value;
}

export function identifyProfile(characteristics: readonly Characteristic[]): LedTarget | null {
  for (const item of characteristics) {
    const service = canonicalUuid(item.service);
    const characteristic = canonicalUuid(item.characteristic);
    if (
      service === MELK_SERVICE &&
      characteristic === MELK_WRITE &&
      item.properties.WriteWithoutResponse
    ) {
      return { profile: "MELK-OA10", service: item.service, characteristic: item.characteristic, withResponse: false };
    }
    if (
      service === HILIGHTING_SERVICE &&
      characteristic === HILIGHTING_WRITE &&
      (item.properties.WriteWithoutResponse || item.properties.Write)
    ) {
      return { profile: "HiLighting", service: item.service, characteristic: item.characteristic, withResponse: !item.properties.WriteWithoutResponse };
    }
  }
  return null;
}
