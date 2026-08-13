import * as SecureStore from "expo-secure-store";

import { defaultControllers, migrateAddresses, normalizeControllers, type ControllerSettings } from "./controllers.ts";

const STORAGE_KEY = "fm.home.controllers.v2";
const LEGACY_KEY = "fm.home.led-addresses.v1";

export async function loadControllers(): Promise<[ControllerSettings, ControllerSettings]> {
  const raw = await SecureStore.getItemAsync(STORAGE_KEY);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length === 2 && parsed.every((value) => value && typeof value.name === "string" && typeof value.address === "string" && Array.isArray(value.customColors))) {
        return normalizeControllers(parsed as [ControllerSettings, ControllerSettings]);
      }
    } catch {
      return defaultControllers();
    }
  }
  const legacy = await SecureStore.getItemAsync(LEGACY_KEY);
  if (!legacy) return defaultControllers();
  try {
    return migrateAddresses(JSON.parse(legacy) as unknown);
  } catch {
    return defaultControllers();
  }
}

export async function saveControllers(values: readonly [ControllerSettings, ControllerSettings]): Promise<[ControllerSettings, ControllerSettings]> {
  const controllers = normalizeControllers(values);
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(controllers));
  return controllers;
}
