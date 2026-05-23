import type { TaskListGroup, TasksListWidgetSnapshot } from "@fm/api/tasks";
import type { Formatters } from "@fm/i18n";
import type { TileContent, TileRow } from "@fm/widgets";

import type { TranslationKey } from "../i18n/index.tsx";
import { dueWord } from "../task/wire.ts";

export interface ListText {
  t: (key: TranslationKey) => string;
  format: Pick<Formatters, "shortDate" | "date">;
  link: (taskId: string) => string;
  action: string;
  now?: Date;
}

const PRIORITY_KEYS: readonly (TranslationKey | null)[] = [
  null,
  "widgets.list.priority.low",
  "widgets.list.priority.medium",
  "widgets.list.priority.high",
  "widgets.list.priority.urgent",
];

const DIFFICULTY_KEYS: readonly (TranslationKey | null)[] = [
  null,
  "widgets.list.difficulty.easy",
  "widgets.list.difficulty.medium",
  "widgets.list.difficulty.hard",
];

const GROUP_KEYS: Record<TaskListGroup, TranslationKey> = {
  overdue: "widgets.list.group.overdue",
  today: "widgets.list.group.today",
  later: "widgets.list.group.later",
  none: "widgets.list.group.none",
};

function deadline(row: TasksListWidgetSnapshot["rows"][number], text: ListText): string | undefined {
  if (!row.dueOn) return undefined;
  const when = dueWord(row.dueOn, row.group === "overdue", text.now);
  const day = "word" in when
    ? text.t(`tasks.due.${when.word}`)
    : when.thisYear
      ? text.format.shortDate(when.date)
      : text.format.date(when.date);
  return row.dueTime ? `${day} ${row.dueTime.slice(0, 5)}` : day;
}

export function listContent(data: TasksListWidgetSnapshot, text: ListText): TileContent {
  const { t } = text;
  if (data.counts.open === 0) return { rows: [] };
  const rows: TileRow[] = data.rows.map((row) => {
    const badges = [PRIORITY_KEYS[row.priority], DIFFICULTY_KEYS[row.difficulty]]
      .flatMap((key) => (key ? [t(key)] : []));
    const assignees = row.moreAssignees > 0 ? [...row.assignees, `+${row.moreAssignees}`] : row.assignees;
    return {
      key: row.id,
      title: row.title,
      detail: deadline(row, text),
      uri: text.link(row.id),
      badges,
      assignees,
      group: t(GROUP_KEYS[row.group]),
      button: { label: t("widgets.markDone"), action: text.action, data: { taskId: row.id } },
    };
  });
  return {
    rows,
    counts: [
      { key: "open", label: t("widgets.list.open"), value: data.counts.open },
      { key: "overdue", label: t("widgets.list.overdue"), value: data.counts.overdue },
    ],
  };
}
