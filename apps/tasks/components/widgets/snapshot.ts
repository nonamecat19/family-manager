import { toISODate, type Clients } from "@fm/api";
import { birthdaysWidgetSnapshot, tasksListWidgetSnapshot, tasksWidgetSnapshot } from "@fm/api/tasks";
import type { SnapshotJson } from "@fm/widgets";

export async function loadTasksWidgets(
  clients: Clients,
  widgetIds: readonly string[],
): Promise<Record<string, SnapshotJson>> {
  const loaders: Record<string, () => Promise<unknown>> = {
    TasksToday: () => tasksWidgetSnapshot(clients, toISODate(new Date())),
    TasksBirthdays: () => birthdaysWidgetSnapshot(clients),
    TasksList: () => tasksListWidgetSnapshot(clients, toISODate(new Date())),
  };
  const entries = await Promise.all(
    widgetIds.map(async (id) => [id, ((await loaders[id]?.()) ?? null) as SnapshotJson] as const),
  );
  return Object.fromEntries(entries);
}
