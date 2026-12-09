import { requireOptionalNativeModule } from "expo-modules-core";
import type {
  InstalledNotificationApp,
  NotificationListenerSettings,
  QueuedNotification,
} from "./src/NotificationListener.types";

type NotificationListenerNativeModule = {
  getAccessStatus(): Promise<boolean>;
  openNotificationAccessSettings(): Promise<void>;
  getInstalledApps(): Promise<InstalledNotificationApp[]>;
  getSettings(): Promise<NotificationListenerSettings>;
  updateSettings(enabled: boolean, allowedPackages: string[]): Promise<void>;
  drainQueue(limit: number): Promise<QueuedNotification[]>;
  acknowledge(keys: string[]): Promise<void>;
};

const nativeModule = requireOptionalNativeModule<NotificationListenerNativeModule>("NotificationListener");

export async function getNotificationAccessStatus(): Promise<boolean> {
  return nativeModule ? nativeModule.getAccessStatus() : false;
}

export async function openNotificationAccessSettings(): Promise<void> {
  await nativeModule?.openNotificationAccessSettings();
}

export async function getInstalledNotificationApps(): Promise<InstalledNotificationApp[]> {
  return nativeModule ? nativeModule.getInstalledApps() : [];
}

export async function getNotificationListenerSettings(): Promise<NotificationListenerSettings> {
  return nativeModule ? nativeModule.getSettings() : { enabled: false, allowedPackages: [] };
}

export async function updateNotificationListenerSettings(
  settings: NotificationListenerSettings,
): Promise<void> {
  if (!nativeModule) {
    throw new Error("Notification listener module is unavailable");
  }
  await nativeModule.updateSettings(settings.enabled, settings.allowedPackages);
}

export async function drainNotificationQueue(limit = 100): Promise<QueuedNotification[]> {
  return nativeModule ? nativeModule.drainQueue(limit) : [];
}

export async function acknowledgeNotifications(keys: string[]): Promise<void> {
  await nativeModule?.acknowledge(keys);
}

export type {
  InstalledNotificationApp,
  NotificationListenerSettings,
  QueuedNotification,
};
