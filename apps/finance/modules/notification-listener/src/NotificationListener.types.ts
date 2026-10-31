export type InstalledNotificationApp = {
  packageName: string;
  label: string;
};

export type NotificationListenerSettings = {
  enabled: boolean;
  allowedPackages: string[];
};

export type QueuedNotification = {
  key: string;
  packageName: string;
  title: string;
  text: string;
  postedAt: number;
};
