import type { Suggestion } from "@fm/api/capture";
import { Badge, Button, Card } from "@fm/ui";
import { Text, View } from "react-native";

import { useI18n } from "@/components/i18n";
import { formatMoney, type Translate } from "@/components/kit";
import { Direction } from "@fm/api/capture";

interface SuggestionRowProps {
  suggestion: Suggestion;
  duplicate: boolean;
  busy: boolean;
  onEdit: (suggestion: Suggestion) => void;
  onDismiss: (suggestion: Suggestion) => void;
  t: Translate;
}

export function SuggestionRow({ suggestion, duplicate, busy, onEdit, onDismiss, t }: SuggestionRowProps) {
  const { format } = useI18n();
  const money = suggestion.amount
    ? {
        amountMinor: Number(suggestion.amount.amountMinor),
        currencyCode: suggestion.amount.currencyCode || "UAH",
      }
    : null;
  const occurredOn = suggestion.occurredAt
    ? format.date(Number(suggestion.occurredAt.seconds) * 1000)
    : "";

  return (
    <Card>
      <View className="gap-2.1 p-3.5" testID={`capture-suggestion-${suggestion.id}`}>
        <View className="flex-row items-start justify-between gap-2.1">
          <View className="flex-1 gap-0.7">
            <Text className="text-14.5 font-medium text-neutral-900">
              {suggestion.merchant || t("capture.unknownMerchant")}
            </Text>
            <Text className="text-12.5 text-neutral-600">
              {suggestion.direction === Direction.CREDIT
                ? t("capture.direction.credit")
                : t("capture.direction.debit")}
              {suggestion.cardHint ? ` · ${suggestion.cardHint}` : ""}
            </Text>
          </View>
          <Text className="text-15.5 font-semibold text-neutral-900">
            {money
              ? `${suggestion.direction === Direction.DEBIT ? "−" : "+"}${formatMoney(money)}`
              : t("common.none")}
          </Text>
        </View>
        {occurredOn ? <Text className="text-12 text-neutral-600">{occurredOn}</Text> : null}
        {duplicate ? (
          <View className="gap-0.7">
            <Badge label={t("capture.possibleDuplicate")} tone="danger" />
            <Text className="text-12 text-neutral-600">{t("capture.possibleDuplicateDesc")}</Text>
          </View>
        ) : null}
        <View className="flex-row gap-1.4 pt-0.7">
          <Button title={t("capture.confirm")} onPress={() => onEdit(suggestion)} disabled={busy} />
          <Button
            tone="quiet"
            title={t("capture.dismiss")}
            onPress={() => onDismiss(suggestion)}
            disabled={busy}
          />
        </View>
      </View>
    </Card>
  );
}
