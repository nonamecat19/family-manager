import { AppRegistry, NativeModules, Platform } from "react-native";

const { CaptureNotificationListenerModule } = NativeModules;

export interface CaptureNotification {
  packageName: string;
  title: string;
  text: string;
  notificationKey: string;
  postedAt: number;
  deviceId: string;
}

export interface CaptureSettings {
  enabled: boolean;
  allowedPackages: string[];
}

class CaptureNotificationListener {
  private static instance: CaptureNotificationListener;
  private listeners: Set<(notification: CaptureNotification) => void> = new Set();

  static getInstance(): CaptureNotificationListener {
    if (!CaptureNotificationListener.instance) {
      CaptureNotificationListener.instance = new CaptureNotificationListener();
    }
    return CaptureNotificationListener.instance;
  }

  constructor() {
    if (Platform.OS === "android" && CaptureNotificationListenerModule) {
      CaptureNotificationListenerModule.addListener("CaptureNotification", this.handleNotification.bind(this));
    }
  }

  private handleNotification(notification: CaptureNotification) {
    this.listeners.forEach((listener) => listener(notification));
  }

  addListener(listener: (notification: CaptureNotification) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getSettings(): Promise<CaptureSettings> {
    if (Platform.OS === "android" && CaptureNotificationListenerModule) {
      const settings = await CaptureNotificationListenerModule.getSettings();
      return {
        enabled: settings.enabled,
        allowedPackages: settings.allowedPackages,
      };
    }
    return { enabled: false, allowedPackages: [] };
  }

  async updateSettings(settings: CaptureSettings): Promise<void> {
    if (Platform.OS === "android" && CaptureNotificationListenerModule) {
      await CaptureNotificationListenerModule.updateSettings(settings.enabled, settings.allowedPackages);
    }
  }

  async requestNotificationListenerPermission(): Promise<boolean> {
    if (Platform.OS === "android" && CaptureNotificationListenerModule) {
      return await CaptureNotificationListenerModule.requestPermission();
    }
    return false;
  }

  async isNotificationListenerEnabled(): Promise<boolean> {
    if (Platform.OS === "android" && CaptureNotificationListenerModule) {
      return await CaptureNotificationListenerModule.isEnabled();
    }
    return false;
  }
}

// Register headless task for background upload
AppRegistry.registerHeadlessTask("CaptureUploadTask", () => async (_data: Record<string, unknown>) => {
  // This runs in the background to upload queued notifications
  // In a real implementation, this would upload queued notifications
  // to the capture service
});

export const captureNotificationListener = CaptureNotificationListener.getInstance();