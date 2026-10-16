import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { breakpoint } from "@fm/theme";

import { TaskDetail, type TaskDetailStrings } from "./TaskDetail.tsx";
import { TaskFilters } from "./TaskFilters.tsx";
import { TaskItem, type TaskItemStrings } from "./TaskItem.tsx";
import { TasksWorkspace, type TasksWorkspaceProps } from "./TasksWorkspace.tsx";
import type { TaskFilter, TaskView } from "./types.ts";

const priority = { none: "", low: "Low", medium: "Medium", high: "High", urgent: "Urgent" } as const;
const difficulty = { none: "Not set", easy: "Easy", medium: "Medium", hard: "Hard" } as const;
const itemStrings: TaskItemStrings = { markDone: "Mark done", reopen: "Reopen task", priority, difficulty };
const detailStrings: TaskDetailStrings = { edit: "Edit", delete: "Delete", markDone: "Mark done", markOpen: "Mark open", priority, difficulty };
const filters: Record<TaskFilter, string> = { mine: "Mine", all: "All", done: "Done" };

const people = [
  { id: "a", initials: "OL", tint: 3 },
  { id: "b", initials: "AN" },
];

const tasks: TaskView[] = [
  {
    id: "water",
    title: "Water the tomatoes",
    notes: "Use the rain barrel, not the tap",
    priority: "high",
    done: false,
    overdue: false,
    due: "Today 18:00",
    assignees: people,
    difficulty: "easy",
  },
  { id: "bills", title: "Pay the electricity bill", priority: "urgent", done: false, overdue: true, due: "Overdue", assignees: people.slice(0, 1), difficulty: "medium" },
  { id: "shelf", title: "Fix the kitchen shelf", priority: "low", done: false, overdue: false, due: "Sat 10:00", assignees: [], difficulty: "hard" },
];

const items: TasksWorkspaceProps["items"] = [
  { key: "tasks", label: "Tasks", icon: "check-square", shortcut: "1" },
  { key: "birthdays", label: "Birthdays", icon: "cake", shortcut: "2" },
  { key: "settings", label: "Settings", icon: "gear" },
];

const meta = {
  title: "Tasks/TasksWorkspace",
  component: TasksWorkspace,
  args: {
    title: "Tasks",
    items,
    current: "tasks",
    onSelect: fn(),
    list: null,
    open: undefined,
    emptyTitle: "No task open",
    emptyBody: "Pick a task from the list to see it here.",
    action: { label: "New task", icon: "plus", onPress: fn(), shortcut: "n" },
    layout: undefined,
    testID: "tasks-workspace",
  },
  render: function Render(props) {
    const [current, setCurrent] = useState(props.current);
    const [filter, setFilter] = useState<TaskFilter>("all");
    const [list, setList] = useState(tasks);
    const [openId, setOpenId] = useState<string | undefined>("water");
    const open = list.find((task) => task.id === openId);
    return (
      <View style={{ height: 640, marginHorizontal: -16, marginTop: -16 }}>
        <TasksWorkspace
          {...props}
          current={current}
          onSelect={(key) => {
            props.onSelect(key);
            setCurrent(key);
          }}
          list={
            <>
              <TaskFilters value={filter} onChange={setFilter} labels={filters} />
              {list.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  strings={itemStrings}
                  selected={task.id === openId}
                  onPress={() => setOpenId(task.id)}
                  onToggle={fn()}
                />
              ))}
            </>
          }
          open={
            open ? (
              <TaskDetail
                task={open}
                strings={detailStrings}
                onToggle={fn()}
                onEdit={fn()}
                onDelete={() => {
                  setList((rest) => rest.filter((task) => task.id !== open.id));
                  setOpenId(undefined);
                }}
              />
            ) : undefined
          }
        />
      </View>
    );
  },
} satisfies Meta<typeof TasksWorkspace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Wide: Story = {
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    if (window.innerWidth < breakpoint.desktop) {
      await expect(canvas.queryByTestId("tasks-workspace-list")).toBeNull();
      await expect(canvas.getByTestId("tasks-workspace-open")).toBeVisible();
      return;
    }
    await waitFor(() => expect(canvas.getByTestId("tasks-workspace-list")).toBeVisible(), { timeout: 4000 });
    const list = within(canvas.getByTestId("tasks-workspace-list"));
    const open = () => within(canvas.getByTestId("tasks-workspace-open"));
    await expect(list.getByTestId("task-water")).toHaveAttribute("aria-current", "true");
    await expect(open().getByText("Water the tomatoes")).toBeVisible();
    await userEvent.click(list.getByTestId("task-shelf"));
    await expect(open().getByText("Fix the kitchen shelf")).toBeVisible();
    await expect(list.getByTestId("task-water")).not.toHaveAttribute("aria-current", "true");
    await userEvent.click(open().getByRole("button", { name: "Delete" }));
    await expect(canvas.getByTestId("tasks-workspace-empty")).toBeVisible();
    await expect(canvas.getByText(args.emptyTitle)).toBeVisible();
    await expect(list.queryByTestId("task-shelf")).toBeNull();
    await userEvent.keyboard("{Control>}n{/Control}");
    await expect(args.action?.onPress).toHaveBeenCalledOnce();
    await userEvent.click(list.getByTestId("task-water"));
    await expect(open().getByText("Water the tomatoes")).toBeVisible();
  },
};
