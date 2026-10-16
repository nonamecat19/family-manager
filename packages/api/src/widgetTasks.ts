import { Priority, TaskFilter, TaskStatus, type Difficulty, type Task } from "@fm/sdk/tasks/v1/tasks_pb";

import type { Clients } from "./client.ts";

const MAX_LIST_ITEMS = 5;
const MAX_TEXT_LENGTH = 60;
const OPEN_PAGE_SIZE = 100;
const MAX_OPEN_PAGES = 50;
const MAX_LIST_ROWS = 12;
const MAX_ROW_ASSIGNEES = 3;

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

export type TaskListGroup = "overdue" | "today" | "later" | "none";

const GROUP_ORDER: readonly TaskListGroup[] = ["overdue", "today", "later", "none"];

export interface TaskListRow {
  id: string;
  title: string;
  priority: Priority;
  difficulty: Difficulty;
  dueOn: string;
  dueTime: string;
  group: TaskListGroup;
  assignees: string[];
  moreAssignees: number;
}

export interface TaskListCounts {
  open: number;
  overdue: number;
  today: number;
  later: number;
  none: number;
}

export interface TasksListWidgetSnapshot {
  today: string;
  counts: TaskListCounts;
  rows: TaskListRow[];
}

export function taskListGroup(task: { dueOn: string; overdue: boolean }, today: string): TaskListGroup {
  if (task.overdue) return "overdue";
  if (task.dueOn === "") return "none";
  if (task.dueOn < today) return "overdue";
  return task.dueOn === today ? "today" : "later";
}

function deadlineKey(task: Task): string {
  return `${task.dueOn}T${task.dueTime === "" ? "99:99" : task.dueTime}`;
}

export function compareTaskListOrder(a: Task, b: Task, today: string): number {
  const group = GROUP_ORDER.indexOf(taskListGroup(a, today)) - GROUP_ORDER.indexOf(taskListGroup(b, today));
  if (group !== 0) return group;
  const deadline = deadlineKey(a).localeCompare(deadlineKey(b));
  if (deadline !== 0) return deadline;
  const priority = priorityRank(b.priority) - priorityRank(a.priority);
  if (priority !== 0) return priority;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function assigneeInitials(name: string): string {
  return Array.from(name.trim()).slice(0, 2).join("").toUpperCase();
}

async function allOpenTasks(clients: Clients): Promise<Task[]> {
  const out: Task[] = [];
  let pageToken = "";
  for (let page = 0; page < MAX_OPEN_PAGES; page++) {
    const response = await clients.tasks.listTasks({ filter: TaskFilter.OPEN, pageSize: OPEN_PAGE_SIZE, pageToken });
    out.push(...response.tasks);
    if (!response.nextPageToken) break;
    pageToken = response.nextPageToken;
  }
  return out;
}

async function assigneeInitialsById(clients: Clients): Promise<Map<string, string>> {
  try {
    const { members } = await clients.family.listMembers({ familyId: "" });
    return new Map(members.map((member) => [member.userId, assigneeInitials(member.displayName || member.email)]));
  } catch {
    return new Map();
  }
}

export async function tasksListWidgetSnapshot(
  clients: Clients,
  today: string,
): Promise<TasksListWidgetSnapshot> {
  const [tasks, initials] = await Promise.all([allOpenTasks(clients), assigneeInitialsById(clients)]);
  const open = tasks
    .filter((task) => task.status !== TaskStatus.DONE)
    .sort((a, b) => compareTaskListOrder(a, b, today));
  const counts: TaskListCounts = { open: open.length, overdue: 0, today: 0, later: 0, none: 0 };
  for (const task of open) counts[taskListGroup(task, today)] += 1;
  return {
    today,
    counts,
    rows: open.slice(0, MAX_LIST_ROWS).map((task) => {
      const known = task.assigneeUserIds.flatMap((id) => {
        const value = initials.get(id);
        return value ? [value] : [];
      });
      return {
        id: task.id,
        title: truncate(task.title),
        priority: task.priority,
        difficulty: task.difficulty,
        dueOn: task.dueOn,
        dueTime: task.dueTime,
        group: taskListGroup(task, today),
        assignees: known.slice(0, MAX_ROW_ASSIGNEES),
        moreAssignees: Math.max(0, known.length - MAX_ROW_ASSIGNEES),
      };
    }),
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
