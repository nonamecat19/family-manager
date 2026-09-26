export const importNotifications = (): Promise<typeof import("expo-notifications")> =>
  Promise.reject(new Error("expo-notifications is not available on web"));
