import { TELEGRAM_PROVIDER, toErrorText, useIdentities, useUnlinkIdentity } from "@fm/api";
import type { Identity } from "@fm/sdk/auth/v1/auth_pb";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";

import { useI18n, type Translate, useDates } from "../../components/i18n/index.ts";
import { EmptyState, Icon, RoundButton, Screen, ScreenHeader, ScrollBody, organic } from "@fm/ui/notes-app";
import { ActionSheet } from "./_layout.tsx";

function providerLabel(provider: string, t: Translate): string {
  if (provider === TELEGRAM_PROVIDER) return t("connectedAccounts.providerTelegram");
  return provider;
}

export default function ConnectedAccountsScreen() {
  const { longDate } = useDates();
  const { t } = useI18n();
  const router = useRouter();
  const identities = useIdentities();
  const unlink = useUnlinkIdentity();
  const [unlinking, setUnlinking] = useState<Identity | null>(null);

  const rows = identities.data ?? [];
  const unlinkError = unlink.isError
    ? toErrorText(unlink.error, t("connectedAccounts.unlinkFailed"))
    : null;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader
          title={t("connectedAccounts.title")}
          onBack={() => router.back()}
          backLabel={t("common.back")}
        />

        {unlinkError ? (
          <Text className="font-fig-semi text-12" style={{ color: organic.danger }}>
            {unlinkError}
          </Text>
        ) : null}

        {identities.isPending ? (
          <View className="items-center py-7">
            <ActivityIndicator color={organic.accent.DEFAULT} />
          </View>
        ) : identities.isError ? (
          <Text className="font-fig text-14 leading-[21px] text-neutral-600">
            {toErrorText(identities.error, t("connectedAccounts.loadFailed"))}
          </Text>
        ) : rows.length === 0 ? (
          <EmptyState
            title={t("connectedAccounts.emptyTitle")}
            body={t("connectedAccounts.emptyBody")}
          />
        ) : (
          <View className="gap-2.5">
            {rows.map((identity) => (
              <View
                key={`${identity.provider}:${identity.externalId}`}
                className="flex-row items-center gap-3 rounded-2xl bg-neutral-100 px-lg py-3.5"
              >
                <View className="h-[34px] w-[34px] items-center justify-center rounded-full bg-accent-100">
                  <Icon name="link-simple" size={16} color={organic.accent[600]} />
                </View>
                <View className="flex-1 gap-0.75">
                  <Text className="font-fig-bold text-15.5 text-fg">{providerLabel(identity.provider, t)}</Text>
                  <Text className="font-fig text-12.5 text-neutral-600">{identity.externalId}</Text>
                  {identity.linkedAt ? (
                    <Text className="font-fig text-12 text-neutral-600">
                      {t("connectedAccounts.linked", { date: longDate(identity.linkedAt) })}
                    </Text>
                  ) : null}
                </View>
                <RoundButton
                  icon="trash"
                  label={t("connectedAccounts.unlink")}
                  disabled={unlink.isPending}
                  onPress={() => setUnlinking(identity)}
                />
              </View>
            ))}
          </View>
        )}
      </ScrollBody>

      <ActionSheet
        visible={unlinking !== null}
        title={t("connectedAccounts.unlinkConfirm")}
        onClose={() => setUnlinking(null)}
        actions={[
          {
            key: "confirm",
            label: t("connectedAccounts.unlink"),
            icon: "trash",
            tone: "danger",
            onPress: () => {
              if (!unlinking) return;
              unlink.mutate({ provider: unlinking.provider, externalId: unlinking.externalId });
            },
          },
        ]}
      />
    </Screen>
  );
}
