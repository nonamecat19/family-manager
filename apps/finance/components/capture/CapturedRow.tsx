import type { StoredNotification } from "@fm/sdk/capture/v1/capture_pb";
import { Text, View } from "react-native";

import { Direction } from "@fm/api/capture";
import { useI18n } from "@/components/i18n";
import { Card, formatMoney, type Translate } from "@/components/kit";
import { Badge, IconButton } from "@fm/ui";

interface CapturedRowProps {
  notification: StoredNotification;
  onDelete: (notification: StoredNotification) => void;
  deleting: boolean;
  t: Translate;
}

export function CapturedRow({ notification, onDelete, deleting, t }: CapturedRowProps) {
  const { format } = useI18n();
  const suggestion = notification.suggestion;
  const merchant = suggestion?.merchant || notification.title || notification.packageName;
  const amount = suggestion?.amount
    ? formatMoney({
        amountMinor: Number(suggestion.amount.amountMinor),
        currencyCode: suggestion.amount.currencyCode || "UAH",
      })
    : "";
  const occurredAt = suggestion?.occurredAt ?? notification.postedAt ?? notification.receivedAt;
  const occurredAtLabel = occurredAt
    ? format.dateTime(Number(occurredAt.seconds) * 1000)
    : "";
  const directionSign = suggestion?.direction === Direction.DEBIT
    ? "-"
    : suggestion?.direction === Direction.CREDIT
      ? "+"
      : "";

  return (
    <View testID={`captured-row-${notification.id}`}>
      <Card className="gap-2.1">
        <View className="flex-row items-start justify-between gap-2.1">
          <View className="flex-1 gap-0.7">
            <Text className="text-14.5 font-medium text-neutral-900">{merchant}</Text>
            {notification.textPurged ? (
              <View className="items-start gap-0.7">
                {suggestion?.parserId ? (
                  <Text className="text-12 text-neutral-600">{suggestion.parserId}</Text>
                ) : null}
                {suggestion?.cardHint ? (
                  <Text className="text-12 text-neutral-600">{suggestion.cardHint}</Text>
                ) : null}
                <Badge label={t("capture.textPurged")} tone="neutral" />
              </View>
            ) : (
              <Text className="text-12.5 text-neutral-600" numberOfLines={3}>
                {notification.text || notification.packageName}
              </Text>
            )}
          </View>
          <View className="items-end gap-1.4">
            {amount ? (
              <Text className="text-15.5 font-semibold text-neutral-900">
                {directionSign}{amount}
              </Text>
            ) : null}
            <View testID={`captured-delete-${notification.id}`}>
              <IconButton
                icon="trash"
                label={t("capture.deleteNotification")}
                onPress={() => onDelete(notification)}
                disabled={deleting}
              />
            </View>
          </View>
        </View>
        {occurredAtLabel ? (
          <Text className="text-12 text-neutral-600">{occurredAtLabel}</Text>
        ) : null}
      </Card>
    </View>
  );
}
