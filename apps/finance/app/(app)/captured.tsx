import { Direction, useCapturedNotifications, useDeleteCapturedNotification } from "@fm/api/capture";
import type { StoredNotification } from "@fm/sdk/capture/v1/capture_pb";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { CapturedRow } from "@fm/ui/finance";
import { Button, EmptyState, Inline, List, Loading, Screen, ScreenHeader, Stack, Text, showAlert } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { formatMoney } from "@/components/kit/money.ts";

export default function CapturedNotificationsScreen() {
  const { t, format } = useI18n();
  const router = useRouter();
  const notifications = useCapturedNotifications();
  const deleteNotification = useDeleteCapturedNotification();
  const rows = useMemo(() => notifications.data?.pages.flat() ?? [], [notifications.data?.pages]);

  const handleDelete = (notification: StoredNotification) => {
    showAlert(t("capture.deleteNotificationTitle"), t("capture.deleteNotificationBody"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("capture.deleteNotification"),
        style: "destructive",
        onPress: async () => {
          try {
            await deleteNotification.mutateAsync(notification.id);
            showAlert(t("capture.notificationDeleted"));
          } catch {
            showAlert(t("common.loadFailed"));
          }
        },
      },
    ]);
  };

  const retry = (
    <Button title={t("common.tryAgain")} onPress={() => void notifications.refetch()} disabled={notifications.isRefetching} />
  );

  if (notifications.isPending && rows.length === 0) {
    return (
      <Screen>
        <Stack grow justify="center" testID="captured-loading">
          <Loading label={t("common.loadingEllipsis")} />
        </Stack>
      </Screen>
    );
  }

  if (notifications.isError && rows.length === 0) {
    return (
      <Screen>
        <Stack grow justify="center" gap="md" paddingX="xl" testID="captured-error">
          <Text variant="small" tone="muted">
            {t("common.loadFailed")}
          </Text>
          {retry}
        </Stack>
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack gap="md" paddingX="xl" paddingY="sm">
        <ScreenHeader title={t("capture.historyTitle")} onBack={() => router.back()} backLabel={t("common.back")} />
        {notifications.isRefetchError ? (
          <Inline justify="between" gap="sm" testID="captured-refresh-error">
            <Text variant="note" tone="muted">
              {t("common.loadFailed")}
            </Text>
            {retry}
          </Inline>
        ) : null}
      </Stack>
      <List
        testID="captured-notifications-list"
        items={rows}
        keyOf={(item) => item.id}
        padding="md"
        gap="sm"
        refreshing={notifications.isRefetching}
        onRefresh={() => void notifications.refetch()}
        onEndReached={() => {
          if (notifications.hasNextPage && !notifications.isFetchingNextPage) void notifications.fetchNextPage();
        }}
        loadingMore={notifications.isFetchingNextPage}
        footer={
          notifications.isFetchNextPageError ? (
            <Stack align="center" gap="sm" paddingY="md" testID="captured-next-page-error">
              <Text variant="note" tone="muted">
                {t("common.loadFailed")}
              </Text>
              <Button title={t("common.tryAgain")} onPress={() => void notifications.fetchNextPage()} disabled={notifications.isFetchingNextPage} />
            </Stack>
          ) : undefined
        }
        empty={
          <Stack grow justify="center" testID="captured-empty">
            <EmptyState title={t("capture.historyEmptyTitle")} body={t("capture.historyEmptyBody")} />
          </Stack>
        }
        renderItem={(item) => {
          const suggestion = item.suggestion;
          const amount = suggestion?.amount
            ? formatMoney({ amountMinor: Number(suggestion.amount.amountMinor), currencyCode: suggestion.amount.currencyCode || "UAH" })
            : "";
          const occurredAt = suggestion?.occurredAt ?? item.postedAt ?? item.receivedAt;
          const sign = suggestion?.direction === Direction.DEBIT ? "-" : suggestion?.direction === Direction.CREDIT ? "+" : "";
          return (
            <CapturedRow
              testID={`captured-row-${item.id}`}
              deleteTestID={`captured-delete-${item.id}`}
              merchant={suggestion?.merchant || item.title || item.packageName}
              text={item.textPurged ? undefined : item.text || item.packageName}
              purged={item.textPurged ? { label: t("capture.textPurged"), parser: suggestion?.parserId || undefined, card: suggestion?.cardHint || undefined } : undefined}
              amount={amount ? `${sign}${amount}` : undefined}
              date={occurredAt ? format.dateTime(Number(occurredAt.seconds) * 1000) : undefined}
              deleteLabel={t("capture.deleteNotification")}
              deleting={deleteNotification.isPending && deleteNotification.variables === item.id}
              onDelete={() => handleDelete(item)}
            />
          );
        }}
      />
    </Screen>
  );
}
