import { Priority, TaskFilter, TaskStatus } from "@fm/sdk/tasks/v1/tasks_pb";

import type { Clients } from "./client.ts";

const MAX_LIST_ITEMS = 5;
const MAX_TEXT_LENGTH = 60;
const OPEN_PAGE_SIZE = 100;

function truncate(value: string, max = MAX_TEXT_LENGTH): string {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : value;
}

export interface TaskSnapshotItem {
  id: string;
  title: string;
  priority: Priority;
  dueOn: string;
  dueTime: string;
  overdue: boolean;
}

export interface TasksWidgetSnapshot {
  today: string;
  tasks: TaskSnapshotItem[];
  total: number;
  overdueCount: number;
}

export interface BirthdaySnapshotItem {
  id: string;
  name: string;
  nextOn: string;
  daysUntil: number;
  turningAge: number;
}

export interface BirthdaysWidgetSnapshot {
  birthdays: BirthdaySnapshotItem[];
}

export function isDueTodayOrOverdue(
  task: { dueOn: string; overdue: boolean },
  today: string,
): boolean {
  if (task.overdue) return true;
  return task.dueOn !== "" && task.dueOn <= today;
}

function priorityRank(priority: Priority): number {
  return priority === Priority.UNSPECIFIED ? 0 : priority;
}

export async function tasksWidgetSnapshot(
  clients: Clients,
  today: string,
): Promise<TasksWidgetSnapshot> {
  const { tasks } = await clients.tasks.listTasks({
    filter: TaskFilter.OPEN,
    pageSize: OPEN_PAGE_SIZE,
    pageToken: "",
  });
  const due = tasks
    .filter((task) => task.status !== TaskStatus.DONE)
    .filter((task) => isDueTodayOrOverdue(task, today))
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      if (a.dueOn !== b.dueOn) return a.dueOn < b.dueOn ? -1 : 1;
      return priorityRank(b.priority) - priorityRank(a.priority);
    });
  return {
    today,
    total: due.length,
    overdueCount: due.filter((task) => task.overdue).length,
    tasks: due.slice(0, MAX_LIST_ITEMS).map((task) => ({
      id: task.id,
      title: truncate(task.title),
      priority: task.priority,
      dueOn: task.dueOn,
      dueTime: task.dueTime,
      overdue: task.overdue,
    })),
  };
}

export async function birthdaysWidgetSnapshot(
  clients: Clients,
): Promise<BirthdaysWidgetSnapshot> {
  const { birthdays } = await clients.tasks.listBirthdays({});
  return {
    birthdays: [...birthdays]
      .sort((a, b) => a.daysUntil - b.daysUntil)
      .slice(0, MAX_LIST_ITEMS)
      .map((birthday) => ({
        id: birthday.id,
        name: truncate(birthday.name),
        nextOn: birthday.nextOn,
        daysUntil: birthday.daysUntil,
        turningAge: birthday.turningAge,
      })),
  };
}

export async function widgetCompleteTask(clients: Clients, taskId: string) {
  const response = await clients.tasks.completeTask({ taskId });
  return response.task ?? null;
}
