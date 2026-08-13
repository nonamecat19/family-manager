import { DEFAULT_ADDRESSES, normalizeAddress } from "./address.ts";
import { normalizeColor } from "./colors.ts";

export interface ControllerSettings {
  name: string;
  address: string;
  customColors: string[];
}

export const DEFAULT_CONTROLLERS: readonly [ControllerSettings, ControllerSettings] = [
  { name: "Kitchen", address: DEFAULT_ADDRESSES[0], customColors: [] },
  { name: "Bedroom", address: DEFAULT_ADDRESSES[1], customColors: [] },
];

export function defaultControllers(): [ControllerSettings, ControllerSettings] {
  return [
    { ...DEFAULT_CONTROLLERS[0], customColors: [] },
    { ...DEFAULT_CONTROLLERS[1], customColors: [] },
  ];
}

export function normalizeControllers(values: readonly [ControllerSettings, ControllerSettings]): [ControllerSettings, ControllerSettings] {
  const controllers = values.map((value) => {
    const name = value.name.trim();
    if (!name || name.length > 32) throw new Error("Controller names must be 1 to 32 characters.");
    if (!Array.isArray(value.customColors) || value.customColors.length > 12) throw new Error("Save up to 12 custom colors per controller.");
    return {
      name,
      address: normalizeAddress(value.address),
      customColors: [...new Set(value.customColors.map(normalizeColor))],
    };
  }) as [ControllerSettings, ControllerSettings];
  if (controllers[0].address === controllers[1].address) throw new Error("Each controller needs a different Bluetooth address.");
  return controllers;
}

export function migrateAddresses(values: unknown): [ControllerSettings, ControllerSettings] {
  const defaults = defaultControllers();
  if (!Array.isArray(values) || values.length !== 2 || values.some((value) => typeof value !== "string")) return defaults;
  try {
    const first = normalizeAddress(values[0]);
    const second = normalizeAddress(values[1]);
    defaults[0].address = first === "BE:69:07:07:9F:00" && second !== DEFAULT_ADDRESSES[0] ? DEFAULT_ADDRESSES[0] : first;
    defaults[1].address = second;
    return normalizeControllers(defaults);
  } catch {
    return defaultControllers();
  }
}
