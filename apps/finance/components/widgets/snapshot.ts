import { financeWidgetSnapshots, type Clients, type FinanceWidgetSnapshotData } from "@fm/api";
import type { SnapshotJson } from "@fm/widgets";

import { widgetTypeFor } from "./declarations.ts";

export type FinanceTileData = FinanceWidgetSnapshotData;

export async function loadFinanceWidgets(
  clients: Clients,
  widgetIds: readonly string[],
): Promise<Record<string, SnapshotJson>> {
  const configured = await financeWidgetSnapshots(clients);
  return Object.fromEntries(
    widgetIds.map((widgetId) => {
      const type = widgetTypeFor(widgetId);
      const match = configured.find((entry) => entry.type === type);
      const data: FinanceTileData = match?.data ?? { kind: "empty" };
      return [widgetId, data as unknown as SnapshotJson];
    }),
  );
}
