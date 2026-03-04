import { useApproveDevice } from "@fm/api/account";
import { useRouter } from "expo-router";
import { ApproveDeviceForm, Screen, ScreenHeader, ScrollBody } from "@fm/ui/notes-app";

import { useI18n } from "../../components/i18n/index.ts";

export default function ApproveDeviceScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const device = useApproveDevice({
    messages: { notFound: t("approveDevice.notFound"), tooManyAttempts: t("approveDevice.tooManyAttempts"), failed: t("approveDevice.failed") },
  });

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("approveDevice.title")} onBack={() => router.back()} backLabel={t("common.back")} />
        <ApproveDeviceForm
          strings={{
            body: t("approveDevice.body"),
            placeholder: t("approveDevice.placeholder"),
            approve: t("approveDevice.approve"),
            deny: t("approveDevice.deny"),
            approved: t("approveDevice.approved"),
            denied: t("approveDevice.denied"),
          }}
          busy={device.busy}
          error={device.error}
          onApprove={device.approve}
          onDeny={device.deny}
        />
      </ScrollBody>
    </Screen>
  );
}
