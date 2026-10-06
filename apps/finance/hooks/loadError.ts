import { toDisplayError } from "@fm/api";

import { useI18n } from "@/components/i18n";

export function useLoadError() {
  const { t } = useI18n();
  return (error: unknown, onRetry: () => void) => {
    const shown = toDisplayError(error, t("common.loadFailed"));
    return {
      body: shown.message,
      reference: shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined,
      actionTitle: t("common.tryAgain"),
      onAction: onRetry,
    };
  };
}
