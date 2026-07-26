import { TELEGRAM_PROVIDER } from "@fm/api";
import { useConnectedAccounts } from "@fm/api/account";
import type { Identity } from "@fm/sdk/auth/v1/auth_pb";
import { useRouter } from "expo-router";
import { ConnectedAccounts, Screen, ScreenHeader, ScrollBody, type ConnectedAccountView } from "@fm/ui";

import { useI18n } from "@/i18n";

function keyOf(identity: Identity): string {
  return `${identity.provider}:${identity.externalId}`;
}

export default function ConnectedAccountsScreen() {
  const router = useRouter();
  const { t, format } = useI18n();
  const accounts = useConnectedAccounts({ unlinkFailed: t("connectedAccounts.unlinkFailed"), loadFailed: t("connectedAccounts.loadFailed") });

  const views: ConnectedAccountView[] = accounts.rows.map((identity) => ({
    id: keyOf(identity),
    provider: identity.provider === TELEGRAM_PROVIDER ? t("connectedAccounts.providerTelegram") : identity.provider,
    account: identity.externalId,
    linked: identity.linkedAt
      ? t("connectedAccounts.linked", {
          date: format.date(Number(identity.linkedAt.seconds) * 1000 + Math.floor(identity.linkedAt.nanos / 1e6)),
        })
      : undefined,
  }));
  const confirming = accounts.unlinking ? (views.find((view) => view.id === keyOf(accounts.unlinking!)) ?? null) : null;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("connectedAccounts.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        <ConnectedAccounts
          strings={{
            emptyTitle: t("connectedAccounts.emptyTitle"),
            emptyBody: t("connectedAccounts.emptyBody"),
            loadFailed: t("connectedAccounts.loadFailed"),
            unlink: t("connectedAccounts.unlink"),
            unlinkConfirm: t("connectedAccounts.unlinkConfirm"),
            cancel: t("common.cancel"),
          }}
          status={accounts.status}
          rows={views}
          confirming={confirming}
          onAsk={(view) => {
            const identity = accounts.rows.find((row) => keyOf(row) === view.id);
            if (identity) accounts.ask(identity);
          }}
          onDismiss={accounts.dismiss}
          onConfirm={accounts.confirm}
          loadError={accounts.loadError}
          unlinkError={accounts.unlinkError}
          unlinkBusy={accounts.unlinkBusy}
        />
      </ScrollBody>
    </Screen>
  );
}
