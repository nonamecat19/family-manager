import { ScrollView, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Icon } from "../icons.tsx";
import { Inline, Stack } from "../layout/Box.tsx";
import { SettingsToggleRow } from "../settings/Settings.tsx";
import { Label } from "../text/Heading.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { AmountChip } from "./AmountChip.tsx";

export interface AccountFormStrings {
  name: string;
  visibleToAll: string;
  privateHint: string;
  save: string;
  cancel: string;
}

export interface AccountFormProps {
  strings: AccountFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  shared: boolean;
  onChangeShared: (value: boolean) => void;
  error?: string | null;
  canSave: boolean;
  onSave: () => void;
  onCancel: () => void;
}

export function AccountForm({ strings, name, onChangeName, shared, onChangeShared, error, canSave, onSave, onCancel }: AccountFormProps) {
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={name} onChangeText={onChangeName} autoFocus error={error ?? undefined} />
      <SettingsToggleRow label={strings.visibleToAll} value={shared} onValueChange={onChangeShared} />
      {shared ? null : (
        <Text variant="caption" tone="muted">
          {strings.privateHint}
        </Text>
      )}
      <Inline gap="sm">
        <Button title={strings.cancel} tone="quiet" onPress={onCancel} />
        <Button title={strings.save} disabled={!canSave} onPress={onSave} />
      </Inline>
    </Stack>
  );
}

export interface AccountChoice {
  id: string;
  name: string;
  balance?: string;
}

export interface AccountChipsProps {
  label: string;
  accounts: readonly AccountChoice[];
  selectedId: string;
  onSelect: (id: string) => void;
}

export function AccountChips({ label, accounts, selectedId, onSelect }: AccountChipsProps) {
  return (
    <Stack gap="sm">
      <Label>{label}</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {accounts.map((account) => (
          <AmountChip
            key={account.id}
            label={account.name}
            amount={account.balance}
            selected={account.id === selectedId}
            onPress={() => onSelect(account.id)}
          />
        ))}
      </ScrollView>
    </Stack>
  );
}

export interface TransferFormStrings {
  from: string;
  to: string;
  amount: string;
  save: string;
  cancel: string;
}

export interface TransferFormProps {
  strings: TransferFormStrings;
  sources: readonly AccountChoice[];
  targets: readonly AccountChoice[];
  fromId: string;
  toId: string;
  onFrom: (id: string) => void;
  onTo: (id: string) => void;
  amount: string;
  onChangeAmount: (value: string) => void;
  error?: string | null;
  canSave: boolean;
  onSave: () => void;
  onCancel: () => void;
}

export function TransferForm({
  strings,
  sources,
  targets,
  fromId,
  toId,
  onFrom,
  onTo,
  amount,
  onChangeAmount,
  error,
  canSave,
  onSave,
  onCancel,
}: TransferFormProps) {
  const t = useTheme();
  return (
    <Stack gap="md">
      <AccountChips label={strings.from} accounts={sources} selectedId={fromId} onSelect={onFrom} />
      <View style={{ alignItems: "center" }}>
        <Icon name="arrows-left-right" size={18} color={t.accent[700]} />
      </View>
      <AccountChips label={strings.to} accounts={targets} selectedId={toId} onSelect={onTo} />
      <TextField
        label={strings.amount}
        value={amount}
        onChangeText={onChangeAmount}
        keyboardType="decimal-pad"
        inputMode="decimal"
        placeholder="0"
        error={error ?? undefined}
      />
      <Inline gap="sm">
        <Button title={strings.cancel} tone="quiet" onPress={onCancel} />
        <Button title={strings.save} disabled={!canSave} onPress={onSave} />
      </Inline>
    </Stack>
  );
}
