import type { BirthdaysWidgetSnapshot, TasksListWidgetSnapshot, TasksWidgetSnapshot } from "@fm/api/tasks";
import { buildTile, readSnapshot, widgetRoute, type SnapshotJson, type TileContent } from "@fm/widgets";
import { renderTile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { headlessI18n } from "../i18n/index.tsx";
import { taskLink, tasksWidgets } from "./declarations.ts";
import { listContent } from "./listContent.ts";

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

const TITLES = {
  TasksToday: ["widgets.todayTitle", "widgets.emptyTitle", "widgets.emptyBody"],
  TasksBirthdays: ["widgets.birthdaysTitle", "widgets.birthdaysEmptyTitle", "widgets.birthdaysEmptyBody"],
  TasksList: ["widgets.list.title", "widgets.emptyTitle", "widgets.list.emptyBody"],
} as const;

export async function renderTasksWidget(widgetId: string, info: WidgetInfo) {
  const { t, format } = await headlessI18n();
  const kind = widgetId === "TasksBirthdays" || widgetId === "TasksList" ? widgetId : "TasksToday";
  const [title, emptyTitle, emptyBody] = TITLES[kind];
  const model = buildTile({
    title: t(title),
    uri: widgetRoute(tasksWidgets, widgetId) ?? `${tasksWidgets.scheme}://`,
    snapshot: readSnapshot(widgetId),
    adaptive: kind === "TasksList",
    labels: {
      signIn: t("widgets.signIn"),
      errorTitle: t("widgets.errorTitle"),
      retry: t("widgets.retry"),
      emptyTitle: t(emptyTitle),
      emptyBody: t(emptyBody),
      updatedAt: (time) => t("widgets.updatedAt", { time }),
    },
    content: (data: SnapshotJson) => {
      if (kind === "TasksBirthdays") return birthdaysContent(data as unknown as BirthdaysWidgetSnapshot, t);
      if (kind === "TasksList") {
        return listContent(data as unknown as TasksListWidgetSnapshot, {
          t,
          format,
          link: taskLink,
          action: COMPLETE_TASK_ACTION,
        });
      }
      return todayContent(data as unknown as TasksWidgetSnapshot, t);
    },
  });
  return renderTile(model, info);
}
