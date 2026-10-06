import { Text as NativeText, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { Badge } from "../data/Badge.tsx";
import { Card } from "../data/Card.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Inline, Stack } from "../layout/Box.tsx";
import { Text, TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";

function PickField({ label, value, onPress, disabled }: { label: string; value: string; onPress: () => void; disabled: boolean }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Touchable
        label={value}
        onPress={onPress}
        disabled={disabled}
        radius={t.radius.md}
        style={{ minHeight: 48, justifyContent: "center", borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface, paddingHorizontal: 14 }}
      >
        <Text>{value}</Text>
      </Touchable>
    </View>
  );
}

function Amount({ children }: { children: string }) {
  const t = useTheme();
  return <NativeText style={{ color: t.text, fontSize: 15.5, fontFamily: t.fonts?.semibold, ...TABULAR }}>{children}</NativeText>;
}

export interface SuggestionRowProps {
  merchant: string;
  detail: string;
  amount: string;
  date?: string;
  duplicate?: { label: string; body: string };
  busy?: boolean;
  confirmLabel: string;
  dismissLabel: string;
  onConfirm: () => void;
  onDismiss: () => void;
  testID?: string;
}

export function SuggestionRow({ merchant, detail, amount, date, duplicate, busy = false, confirmLabel, dismissLabel, onConfirm, onDismiss, testID }: SuggestionRowProps) {
  return (
    <Card>
      <View testID={testID} style={{ gap: 8, padding: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text variant="title">{merchant}</Text>
            <Text variant="note" tone="muted">
              {detail}
            </Text>
          </View>
          <Amount>{amount}</Amount>
        </View>
        {date ? (
          <Text variant="caption" tone="muted">
            {date}
          </Text>
        ) : null}
        {duplicate ? (
          <View style={{ gap: 3, alignItems: "flex-start" }}>
            <Badge label={duplicate.label} tone="danger" />
            <Text variant="caption" tone="muted">
              {duplicate.body}
            </Text>
          </View>
        ) : null}
        <Inline gap="sm">
          <Button title={confirmLabel} onPress={onConfirm} disabled={busy} />
          <Button tone="quiet" title={dismissLabel} onPress={onDismiss} disabled={busy} />
        </Inline>
      </View>
    </Card>
  );
}

export interface CapturedRowProps {
  merchant: string;
  text?: string;
  purged?: { label: string; parser?: string; card?: string };
  amount?: string;
  date?: string;
  deleteLabel: string;
  deleting?: boolean;
  onDelete: () => void;
  testID?: string;
  deleteTestID?: string;
}

export function CapturedRow({ merchant, text, purged, amount, date, deleteLabel, deleting = false, onDelete, testID, deleteTestID }: CapturedRowProps) {
  return (
    <View testID={testID}>
      <Card padding="lg" gap="sm">
        <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text variant="title">{merchant}</Text>
            {purged ? (
              <View style={{ alignItems: "flex-start", gap: 3 }}>
                {purged.parser ? (
                  <Text variant="caption" tone="muted">
                    {purged.parser}
                  </Text>
                ) : null}
                {purged.card ? (
                  <Text variant="caption" tone="muted">
                    {purged.card}
                  </Text>
                ) : null}
                <Badge label={purged.label} tone="neutral" />
              </View>
            ) : text ? (
              <Text variant="note" tone="muted" lines={3}>
                {text}
              </Text>
            ) : null}
          </View>
          <View style={{ alignItems: "flex-end", gap: 6 }}>
            {amount ? <Amount>{amount}</Amount> : null}
            <View testID={deleteTestID}>
              <IconButton icon="trash" label={deleteLabel} onPress={onDelete} disabled={deleting} />
            </View>
          </View>
        </View>
        {date ? (
          <Text variant="caption" tone="muted">
            {date}
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

export type CaptureDirection = "debit" | "credit";

export interface ConfirmFormStrings {
  debit: string;
  credit: string;
  merchant: string;
  merchantPlaceholder: string;
  date: string;
  account: string;
  category: string;
  none: string;
  confirm: string;
  confirming: string;
}

export interface ConfirmFormProps {
  strings: ConfirmFormStrings;
  direction: CaptureDirection;
  onDirection: (next: CaptureDirection) => void;
  currency: string;
  amount: string;
  onChangeAmount: (value: string) => void;
  merchant: string;
  onChangeMerchant: (value: string) => void;
  date: string;
  onChangeDate: (value: string) => void;
  account?: string;
  onPickAccount: () => void;
  category?: string;
  onPickCategory: () => void;
  cardHint?: string;
  busy?: boolean;
  canConfirm: boolean;
  onConfirm: () => void;
}

export function ConfirmForm({
  strings,
  direction,
  onDirection,
  currency,
  amount,
  onChangeAmount,
  merchant,
  onChangeMerchant,
  date,
  onChangeDate,
  account,
  onPickAccount,
  category,
  onPickCategory,
  cardHint,
  busy = false,
  canConfirm,
  onConfirm,
}: ConfirmFormProps) {
  return (
    <Stack gap="md">
      <Inline gap="sm">
        <Button title={strings.debit} tone={direction === "debit" ? "primary" : "quiet"} onPress={() => onDirection("debit")} disabled={busy} />
        <Button title={strings.credit} tone={direction === "credit" ? "primary" : "quiet"} onPress={() => onDirection("credit")} disabled={busy} />
      </Inline>
      <TextField label={currency} value={amount} onChangeText={onChangeAmount} keyboardType="decimal-pad" inputMode="decimal" editable={!busy} />
      <TextField
        label={strings.merchant}
        value={merchant}
        onChangeText={onChangeMerchant}
        placeholder={strings.merchantPlaceholder}
        editable={!busy}
        autoCapitalize="sentences"
      />
      <TextField label={strings.date} value={date} onChangeText={onChangeDate} editable={!busy} autoCapitalize="none" />
      <PickField label={strings.account} value={account ?? strings.none} onPress={onPickAccount} disabled={busy} />
      <PickField label={strings.category} value={category ?? strings.none} onPress={onPickCategory} disabled={busy} />
      {cardHint ? (
        <View style={{ alignItems: "flex-start" }}>
          <Badge label={cardHint} tone="neutral" />
        </View>
      ) : null}
      <Button title={busy ? strings.confirming : strings.confirm} onPress={onConfirm} disabled={!canConfirm} busy={busy} />
    </Stack>
  );
}
