import { TELEGRAM_PROVIDER, toErrorText, useIdentities, useUnlinkIdentity } from "@fm/api";
import type { Identity } from "@fm/sdk/auth/v1/auth_pb";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ConnectedAccounts, Screen, ScreenHeader, ScrollBody, type ConnectedAccountView } from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";

function rowId(identity: Identity): string {
  return `${identity.provider}:${identity.externalId}`;
}

export default function ConnectedAccountsScreen() {
  const router = useRouter();
  const { t, format } = useI18n();
  const identities = useIdentities();
  const unlink = useUnlinkIdentity();
  const [unlinking, setUnlinking] = useState<Identity | null>(null);

  const identityRows = identities.data ?? [];
  const view = (identity: Identity): ConnectedAccountView => ({
    id: rowId(identity),
    provider: identity.provider === TELEGRAM_PROVIDER ? t("connectedAccounts.providerTelegram") : identity.provider,
    account: identity.externalId,
    linked: identity.linkedAt
      ? t("connectedAccounts.linked", {
          date: format.date(Number(identity.linkedAt.seconds) * 1000 + Math.floor(identity.linkedAt.nanos / 1e6)),
        })
      : undefined,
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
          }}
          status={identities.isPending ? "loading" : identities.isError ? "error" : identityRows.length === 0 ? "empty" : "ready"}
          rows={identityRows.map(view)}
          confirming={unlinking ? view(unlinking) : null}
          onAsk={(row) => setUnlinking(identityRows.find((identity) => rowId(identity) === row.id) ?? null)}
          onDismiss={() => setUnlinking(null)}
          onConfirm={() => {
            if (!unlinking) return;
            unlink.mutate({ provider: unlinking.provider, externalId: unlinking.externalId }, { onSuccess: () => setUnlinking(null) });
          }}
          loadError={identities.isError ? toErrorText(identities.error, t("connectedAccounts.loadFailed")) : null}
          unlinkError={unlink.isError ? toErrorText(unlink.error, t("connectedAccounts.unlinkFailed")) : null}
          unlinkBusy={unlink.isPending}
        />
      </ScrollBody>
    </Screen>
  );
}
