import type { DisplayError, FamilyGateState } from "@fm/api";

export type GateKey =
  | "gate.appName"
  | "gate.preparing"
  | "gate.noHouseholdTitle"
  | "gate.noHouseholdBody"
  | "gate.createHousehold"
  | "gate.errorTitle"
  | "common.tryAgain"
  | "common.errorReference";

export interface GateScreen {
  title: string;
  body: string;
  reference?: string;
  actionTitle?: string;
  onAction?: () => void;
}

export interface GateActions {
  createHousehold: () => void;
  retry: () => void;
}

export function familyGateScreen(
  view: FamilyGateState,
  error: DisplayError | null,
  t: (key: GateKey, params?: Record<string, string | number>) => string,
  actions: GateActions,
): GateScreen | null {
  if (view === "ready") return null;
  if (view === "loading") return { title: t("gate.appName"), body: t("gate.preparing") };
  if (view === "noFamily") {
    return {
      title: t("gate.noHouseholdTitle"),
      body: t("gate.noHouseholdBody"),
      actionTitle: t("gate.createHousehold"),
      onAction: actions.createHousehold,
    };
  }
  return {
    title: t("gate.errorTitle"),
    body: error?.message ?? "",
    reference: error?.reference ? t("common.errorReference", { ref: error.reference }) : undefined,
    actionTitle: t("common.tryAgain"),
    onAction: actions.retry,
  };
}
