import { useCapturedNotifications, useDeleteCapturedNotification } from "@fm/api/capture";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { Alert, FlatList, RefreshControl, Text, View } from "react-native";

import { useI18n } from "@/components/i18n";
import { CapturedRow } from "@/components/capture/CapturedRow";
import type { StoredNotification } from "@fm/sdk/capture/v1/capture_pb";
import { Button, EmptyState, Screen, ScreenHeader } from "@fm/ui";

export default function CapturedNotificationsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const notifications = useCapturedNotifications();
  const deleteNotification = useDeleteCapturedNotification();
  const rows = useMemo(
    () => notifications.data?.pages.flat() ?? [],
    [notifications.data?.pages],
  );

  const handleDelete = (notification: StoredNotification) => {
    Alert.alert(t("capture.deleteNotificationTitle"), t("capture.deleteNotificationBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("capture.deleteNotification"),
        style: "destructive",
        onPress: async () => {
          try {
            await deleteNotification.mutateAsync(notification.id);
            Alert.alert(t("capture.notificationDeleted"));
          } catch {
            Alert.alert(t("common.loadFailed"));
          }
        },
      },
    ]);
  };

  if (notifications.isPending && rows.length === 0) {
    return (
      <Screen>
        <View className="flex-1 items-center justify-center" testID="captured-loading">
          <Text className="text-13 text-neutral-600">{t("common.loadingEllipsis")}</Text>
        </View>
      </Screen>
    );
  }

  if (notifications.isError && rows.length === 0) {
    return (
      <Screen>
        <View className="flex-1 justify-center gap-2.8 px-5.6" testID="captured-error">
          <Text className="text-13.5 text-neutral-600">{t("common.loadFailed")}</Text>
          <Button
            title={t("common.tryAgain")}
            onPress={() => void notifications.refetch()}
            disabled={notifications.isRefetching}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View className="gap-lg px-5.5 pt-sm">
        <ScreenHeader
          title={t("capture.historyTitle")}
          onBack={() => router.back()}
          backLabel={t("common.back")}
        />
      </View>
      {notifications.isRefetchError ? (
        <View
          className="flex-row items-center justify-between gap-2.1 px-5.5 py-2.1"
          testID="captured-refresh-error"
        >
          <Text className="flex-1 text-12.5 text-neutral-600">{t("common.loadFailed")}</Text>
          <Button
            title={t("common.tryAgain")}
            onPress={() => void notifications.refetch()}
            disabled={notifications.isRefetching}
          />
        </View>
      ) : null}
      <FlatList
        testID="captured-notifications-list"
        className="flex-1"
        contentContainerStyle={{ padding: 11.2, paddingBottom: 96, gap: 8.4, flexGrow: 1 }}
        data={rows}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <CapturedRow
            notification={item}
            onDelete={handleDelete}
            deleting={deleteNotification.isPending && deleteNotification.variables === item.id}
            t={t}
          />
        )}
        ListEmptyComponent={
          <View className="flex-1 justify-center" testID="captured-empty">
            <EmptyState
              title={t("capture.historyEmptyTitle")}
              body={t("capture.historyEmptyBody")}
            />
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={notifications.isRefetching}
            onRefresh={() => void notifications.refetch()}
          />
        }
        onEndReached={() => {
          if (notifications.hasNextPage && !notifications.isFetchingNextPage) {
            void notifications.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          notifications.isFetchNextPageError ? (
            <View className="items-center gap-1.4 py-3.5" testID="captured-next-page-error">
              <Text className="text-12.5 text-neutral-600">{t("common.loadFailed")}</Text>
              <Button
                title={t("common.tryAgain")}
                onPress={() => void notifications.fetchNextPage()}
                disabled={notifications.isFetchingNextPage}
              />
            </View>
          ) : notifications.isFetchingNextPage ? (
            <Text className="py-3.5 text-center text-12.5 text-neutral-600">
              {t("common.loadingEllipsis")}
            </Text>
          ) : undefined
        }
      />
    </Screen>
  );
}
