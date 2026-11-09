import { toErrorText, useApproveDeviceLogin, useDenyDeviceLogin } from "@fm/api";
import { Code, ConnectError } from "@connectrpc/connect";
import { useRouter } from "expo-router";
import { ApproveDeviceForm, Screen, ScreenHeader, ScrollBody } from "@fm/ui/notes-app";

import { useI18n, type Translate } from "../../components/i18n/index.ts";

function approveDeviceError(error: unknown, t: Translate): string {
  const code = error instanceof ConnectError ? error.code : undefined;
  if (code === Code.NotFound) return t("approveDevice.notFound");
  if (code === Code.ResourceExhausted) return t("approveDevice.tooManyAttempts");
  return toErrorText(error, t("approveDevice.failed"));
}

export default function ApproveDeviceScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const approve = useApproveDeviceLogin();
  const deny = useDenyDeviceLogin();

  const busy = approve.isPending || deny.isPending;
  const error = approve.isError
    ? approveDeviceError(approve.error, t)
    : deny.isError
      ? approveDeviceError(deny.error, t)
      : null;

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader
          title={t("approveDevice.title")}
          onBack={() => router.back()}
          backLabel={t("common.back")}
        />

        <ApproveDeviceForm
          strings={{
            body: t("approveDevice.body"),
            placeholder: t("approveDevice.placeholder"),
            approve: t("approveDevice.approve"),
            deny: t("approveDevice.deny"),
            approved: t("approveDevice.approved"),
            denied: t("approveDevice.denied"),
          }}
          busy={busy}
          error={error}
          onApprove={(code, done) => approve.mutate(code, { onSuccess: done })}
          onDeny={(code, done) => deny.mutate(code, { onSuccess: done })}
        />
      </ScrollBody>
    </Screen>
  );
}
