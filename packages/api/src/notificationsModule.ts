export async function importNotifications() {
  const notifications = await import("expo-notifications");
  notifications.setNotificationHandler(null);
  return notifications;
}
