import { TELEGRAM_PROVIDER } from "@fm/api";
import { useConnectedAccounts } from "@fm/api/account";
import type { Identity } from "@fm/sdk/auth/v1/auth_pb";
import { useRouter } from "expo-router";

import { useDates, useI18n } from "../../components/i18n/index.ts";
import { ConnectedAccounts, Screen, ScreenHeader, ScrollBody } from "@fm/ui/notes-app";

const rowId = (identity: Identity) => `${identity.provider}:${identity.externalId}`;

export default function ConnectedAccountsScreen() {
  const { longDate } = useDates();
  const { t } = useI18n();
  const router = useRouter();
  const accounts = useConnectedAccounts({ unlinkFailed: t("connectedAccounts.unlinkFailed"), loadFailed: t("connectedAccounts.loadFailed") });
  const view = (identity: Identity) => ({
    id: rowId(identity),
    provider: identity.provider === TELEGRAM_PROVIDER ? t("connectedAccounts.providerTelegram") : identity.provider,
    account: identity.externalId,
    linked: identity.linkedAt ? t("connectedAccounts.linked", { date: longDate(identity.linkedAt) }) : undefined,
  });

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
            retry: t("common.tryAgain"),
          }}
          status={accounts.status}
          rows={accounts.rows.map(view)}
          confirming={accounts.unlinking ? view(accounts.unlinking) : null}
          onAsk={(row) => {
            const identity = accounts.rows.find((item) => rowId(item) === row.id);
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
