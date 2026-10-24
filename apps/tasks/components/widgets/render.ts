import type { BirthdaysWidgetSnapshot, TasksWidgetSnapshot } from "@fm/api/tasks";
import { buildTile, readSnapshot, widgetRoute, type SnapshotJson, type TileContent } from "@fm/widgets";
import { renderTile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { headlessI18n } from "../i18n/index.tsx";
import { taskLink, tasksWidgets } from "./declarations.ts";

type WidgetTranslate = Awaited<ReturnType<typeof headlessI18n>>["t"];

export const COMPLETE_TASK_ACTION = "FM_COMPLETE_TASK";

function todayContent(data: TasksWidgetSnapshot, t: WidgetTranslate): TileContent {
  return {
    rows: data.tasks.map((task) => ({
      key: task.id,
      title: task.title,
      detail: [task.overdue ? t("widgets.overdue") : "", task.dueTime].filter(Boolean).join(" · ") || undefined,
      uri: taskLink(task.id),
      button: {
        label: t("widgets.markDone"),
        action: COMPLETE_TASK_ACTION,
        data: { taskId: task.id },
      },
    })),
  };
}

function birthdaysContent(data: BirthdaysWidgetSnapshot, t: WidgetTranslate): TileContent {
  return {
    rows: data.birthdays.map((birthday) => ({
      key: birthday.id,
      title: birthday.name,
      detail: [
        birthday.daysUntil === 0
          ? t("widgets.birthdayToday")
          : t("widgets.birthdayInDays", { count: birthday.daysUntil }),
        birthday.turningAge > 0 ? t("widgets.turning", { age: birthday.turningAge }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  };
}

export async function renderTasksWidget(widgetId: string, info: WidgetInfo) {
  const { t } = await headlessI18n();
  const birthdays = widgetId === "TasksBirthdays";
  const model = buildTile({
    title: t(birthdays ? "widgets.birthdaysTitle" : "widgets.todayTitle"),
    uri: widgetRoute(tasksWidgets, widgetId) ?? `${tasksWidgets.scheme}://`,
    snapshot: readSnapshot(widgetId),
    labels: {
      signIn: t("widgets.signIn"),
      errorTitle: t("widgets.errorTitle"),
      retry: t("widgets.retry"),
      emptyTitle: t(birthdays ? "widgets.birthdaysEmptyTitle" : "widgets.emptyTitle"),
      emptyBody: t(birthdays ? "widgets.birthdaysEmptyBody" : "widgets.emptyBody"),
      updatedAt: (time) => t("widgets.updatedAt", { time }),
    },
    content: (data: SnapshotJson) =>
      birthdays
        ? birthdaysContent(data as unknown as BirthdaysWidgetSnapshot, t)
        : todayContent(data as unknown as TasksWidgetSnapshot, t),
  });
  return renderTile(model, info);
}
