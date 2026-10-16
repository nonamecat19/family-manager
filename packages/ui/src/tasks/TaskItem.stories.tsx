import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { TaskFilters } from "./TaskFilters.tsx";
import { TaskItem, type TaskItemStrings } from "./TaskItem.tsx";
import type { TaskFilter, TaskView } from "./types.ts";

const strings: TaskItemStrings = {
  markDone: "Mark done",
  reopen: "Reopen task",
  priority: { none: "", low: "Low", medium: "Medium", high: "High", urgent: "Urgent" },
  difficulty: { none: "Not set", easy: "Easy", medium: "Medium", hard: "Hard" },
};

const filters: Record<TaskFilter, string> = { mine: "Mine", all: "All", done: "Done" };

const people = [
  { id: "a", initials: "OL", tint: 3 },
  { id: "b", initials: "AN" },
  { id: "c", initials: "MA" },
  { id: "d", initials: "TA" },
  { id: "e", initials: "IV" },
];

const water: TaskView = {
  id: "water",
  title: "Water the tomatoes",
  notes: "Use the rain barrel, not the tap",
  priority: "high",
  done: false,
  overdue: false,
  due: "Today 18:00",
  assignees: people,
  difficulty: "hard",
};

const others: TaskView[] = [
  { id: "bills", title: "Pay the bill", priority: "low", done: false, overdue: true, due: "Overdue", assignees: people.slice(0, 1), difficulty: "easy" },
  { id: "bins", title: "Take the bins out", priority: "medium", done: true, overdue: false, assignees: [] },
];

const meta = {
  title: "Tasks/TaskItem",
  component: TaskItem,
  subcomponents: { TaskFilters },
  args: { task: water, strings, onPress: fn(), onToggle: fn(), disabled: false, selected: false },
  render: function Render(args) {
    const [filter, setFilter] = useState<TaskFilter>("mine");
    return (
      <View style={{ gap: 16, maxWidth: 560 }}>
        <TaskFilters value={filter} onChange={setFilter} labels={filters} testID="tasks-filter" />
        <TaskItem {...args} />
        {others.map((task) => (
          <TaskItem key={task.id} task={task} strings={strings} onPress={fn()} onToggle={fn()} disabled={args.disabled} />
        ))}
      </View>
    );
  },
} satisfies Meta<typeof TaskItem>;

export default meta;

type Story = StoryObj<typeof meta>;

export const List: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("task-toggle-water"));
    await expect(args.onToggle).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByText(water.title));
    await expect(args.onPress).toHaveBeenCalledOnce();
    await expect(canvas.getByTestId("task-toggle-bins")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByText("+2")).toBeVisible();
    await expect(canvas.getByText("Hard")).toBeVisible();
    await expect(canvas.getByText("Easy")).toBeVisible();
    const all = canvas.getByRole("tab", { name: filters.all });
    all.focus();
    await userEvent.keyboard(" ");
    await expect(all).toHaveAttribute("aria-selected", "true");
    const done = canvas.getByRole("tab", { name: filters.done });
    done.focus();
    await userEvent.keyboard("{Enter}");
    await expect(done).toHaveAttribute("aria-selected", "true");
  },
};
