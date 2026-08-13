import { PermissionsAndroid, Platform } from "react-native";
import BleManager, { BleScanMode } from "react-native-ble-manager";

import { normalizeAddress } from "./address.ts";
import { connectByAddress } from "./connect-flow.ts";
import { identifyProfile, type LedTarget } from "./profile.ts";

export interface LedConnection extends LedTarget {
  address: string;
  deviceId: string;
}

async function requestBluetoothPermissions(): Promise<void> {
  if (Platform.OS !== "android") {
    throw new Error("Bluetooth address connections are available on Android only.");
  }
  const version = Number(Platform.Version);
  if (version >= 31) {
    const results = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    ]);
    if (
      results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] !== PermissionsAndroid.RESULTS.GRANTED ||
      results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] !== PermissionsAndroid.RESULTS.GRANTED ||
      results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] !== PermissionsAndroid.RESULTS.GRANTED
    ) {
      throw new Error("Allow Nearby devices and location access to find the LED controller.");
    }
    return;
  }
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  if (result !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error("Allow location access to scan for LED controllers on this Android version.");
  }
}

async function scanForAddress(address: string): Promise<string> {
  let found: string | null = null;
  let finish: (() => void) | null = null;
  const discovered = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const deviceListener = BleManager.onDiscoverPeripheral((device) => {
    if (device.id.toUpperCase() === address) {
      found = device.id;
      finish?.();
    }
  });
  const stopListener = BleManager.onStopScan(() => finish?.());
  const timer = setTimeout(() => finish?.(), 9_000);
  try {
    await BleManager.scan({ seconds: 8, scanMode: BleScanMode.LowLatency });
    await discovered;
  } finally {
    clearTimeout(timer);
    deviceListener.remove();
    stopListener.remove();
    await BleManager.stopScan().catch(() => undefined);
  }
  if (!found) throw new Error(`LED controller ${address} was not found during the scan.`);
  return found;
}

export async function connectController(value: string): Promise<LedConnection> {
  const address = normalizeAddress(value);
  await requestBluetoothPermissions();
  await BleManager.start();
  const state = await BleManager.checkState();
  if (state !== "on") {
    throw new Error("Turn on Bluetooth, then try connecting again.");
  }

  const deviceId = await connectByAddress(address, (id) => BleManager.connect(id), scanForAddress, (id) => BleManager.disconnect(id));
  try {
    const info = await BleManager.retrieveServices(deviceId);
    const target = identifyProfile(info.characteristics ?? []);
    if (!target) throw new Error("This device has no supported LED control characteristic.");
    return { address, deviceId, ...target };
  } catch (error) {
    await BleManager.disconnect(deviceId).catch(() => undefined);
    throw error;
  }
}

export async function disconnectController(value: string): Promise<void> {
  await BleManager.disconnect(normalizeAddress(value));
}

export function onControllerDisconnected(callback: (address: string) => void): () => void {
  const subscription = BleManager.onDisconnectPeripheral(({ peripheral }) => {
    callback(peripheral.toUpperCase());
  });
  return () => subscription.remove();
}
