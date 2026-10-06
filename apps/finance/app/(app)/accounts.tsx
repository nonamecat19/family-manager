import { fromWire } from "@fm/api";
import { useAccounts, useFinanceMembers, type Account } from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { AccountForm, AccountRow, TransferForm } from "@fm/ui/finance";
import { Button, EmptyState, Fab, GateMessage, Icon, Inline, Label, Loading, Money, Screen, ScreenHeader, ScrollArea, Sheet, Stack, Text, useTheme } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { formatMoney } from "@/components/kit/money.ts";
import { accountIcon, useNewAccountForm, useTransferForm } from "@/hooks/accounts.ts";
import { useLoadError } from "@/hooks/loadError.ts";

export default function AccountsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const theme = useTheme();
  const loadError = useLoadError();

  const accounts = useAccounts();
  const members = useFinanceMembers();

  const [transferOpen, setTransferOpen] = useState(false);
  const [newAccountOpen, setNewAccountOpen] = useState(false);

  const data = accounts.data;
  const shared = data?.shared ?? [];
  const privateOwn = data?.privateOwn ?? [];
  const hidden = data?.hidden ?? [];

  const sharedBalance = fromWire(data?.sharedBalance);
  const savings = fromWire(data?.savingsTotal, sharedBalance.currencyCode);

  const selfId = privateOwn[0]?.ownerMemberId ?? "";
  const selfName = members.data?.find((m) => m.userId === selfId)?.displayName ?? "";

  const transferable: Account[] = useMemo(() => [...shared, ...privateOwn], [shared, privateOwn]);
  const newAccount = useNewAccountForm(sharedBalance.currencyCode, () => setNewAccountOpen(false));
  const transfer = useTransferForm(transferable, () => setTransferOpen(false));

  const isEmpty = shared.length === 0 && privateOwn.length === 0 && hidden.length === 0;

  return (
    <Screen>
      <Stack gap="lg" paddingX="xl" paddingY="sm">
        <ScreenHeader title={t("accounts.title")} />
        <Stack align="center" gap="xs">
          <Text variant="caption" tone="muted">
            {t("accounts.available")}
          </Text>
          <Money amount={formatMoney(sharedBalance)} size="lg" />
          {savings.amountMinor !== 0 ? (
            <Text variant="caption" tone="muted">
              {t("accounts.inSavings", { amount: formatMoney(savings) })}
            </Text>
          ) : null}
          <Inline gap="md" justify="center">
            <Button title={t("accounts.history")} tone="quiet" onPress={() => router.push("/(app)/transactions")} />
            <Button title={t("accounts.transfer")} tone="quiet" onPress={() => setTransferOpen(true)} />
          </Inline>
        </Stack>
      </Stack>

      {accounts.isPending ? (
        <Loading label={t("common.loadingEllipsis")} />
      ) : accounts.isError ? (
        <GateMessage {...loadError(accounts.error, () => void accounts.refetch())} />
      ) : isEmpty ? (
        <Stack grow justify="center">
          <EmptyState
            title={t("accounts.emptyTitle")}
            body={t("accounts.emptyBody")}
            action={{ label: t("accounts.addAccount"), onPress: () => setNewAccountOpen(true) }}
          />
        </Stack>
      ) : (
        <ScrollArea padding="md" gap="sm">
          {shared.length > 0 ? (
            <Inline justify="between" align="baseline" paddingX="xs">
              <Label>{t("accounts.sharedSection")}</Label>
              <Text variant="caption" tone="muted">
                {t("accounts.visibleToAll")}
              </Text>
            </Inline>
          ) : null}
          {shared.map((account) => {
            const balance = fromWire(account.balance, account.currencyCode);
            return (
              <AccountRow
                key={account.id}
                name={account.name}
                icon={accountIcon(account)}
                colorStep={account.colorStep}
                balance={formatMoney(balance)}
                negative={balance.amountMinor < 0}
              />
            );
          })}

          {privateOwn.length > 0 ? (
            <Inline justify="between" paddingX="xs">
              <Label>{selfName ? t("accounts.privateSection", { name: selfName }) : t("accounts.privateOwnSection")}</Label>
              <Icon name="eye-slash" size={14} color={theme.muted} />
            </Inline>
          ) : null}
          {privateOwn.map((account) => {
            const balance = fromWire(account.balance, account.currencyCode);
            return (
              <AccountRow
                key={account.id}
                name={account.name}
                icon={accountIcon(account)}
                colorStep={account.colorStep}
                balance={formatMoney(balance)}
                negative={balance.amountMinor < 0}
                subtitle={t("accounts.excluded")}
                variant="private"
              />
            );
          })}

          {hidden.map((summary) => (
            <AccountRow
              key={summary.memberId}
              name={t("accounts.othersPrivate", { name: summary.memberDisplayName })}
              subtitle={t("accounts.hiddenMeta", { accounts: t("common.accountCount", { count: summary.accountCount }) })}
              variant="hidden"
            />
          ))}
          <Stack paddingY="2xl" />
        </ScrollArea>
      )}

      <Fab label={t("accounts.addAccount")} onPress={() => setNewAccountOpen(true)} />

      <Sheet visible={transferOpen} onClose={transfer.close} title={t("accounts.transfer")} scroll>
        <TransferForm
          strings={{ from: t("add.account"), to: t("add.account"), amount: t("add.amount"), save: t("common.save"), cancel: t("common.cancel") }}
          sources={transfer.sources}
          targets={transfer.targets}
          fromId={transfer.fromId}
          toId={transfer.toId}
          onFrom={transfer.onFrom}
          onTo={transfer.onTo}
          amount={transfer.amount}
          onChangeAmount={transfer.setAmount}
          error={transfer.error}
          canSave={transfer.canSave}
          onSave={transfer.submit}
          onCancel={transfer.close}
        />
      </Sheet>
      <Sheet visible={newAccountOpen} onClose={newAccount.close} title={t("accounts.addAccount")} scroll>
        <AccountForm
          strings={{
            name: t("accounts.addAccount"),
            visibleToAll: t("accounts.visibleToAll"),
            privateHint: t("accounts.excluded"),
            save: t("common.save"),
            cancel: t("common.cancel"),
          }}
          name={newAccount.name}
          onChangeName={newAccount.setName}
          shared={newAccount.shared}
          onChangeShared={newAccount.setShared}
          error={newAccount.error}
          canSave={newAccount.canSave}
          onSave={newAccount.submit}
          onCancel={newAccount.close}
        />
      </Sheet>
    </Screen>
  );
}
