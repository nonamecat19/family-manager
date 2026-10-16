import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { TaskDetail } from "./TaskDetail.tsx";

const meta = {
  title: "Tasks/TaskDetail",
  component: TaskDetail,
  args: {
    task: {
      id: "water",
      title: "Water the tomatoes",
      notes: "Use the rain barrel.",
      priority: "urgent",
      done: false,
      overdue: true,
      due: "Overdue 18:00",
      assignees: [
        { id: "a", initials: "OL" },
        { id: "b", initials: "AN" },
        { id: "c", initials: "MA" },
        { id: "d", initials: "TA" },
      ],
      difficulty: "hard",
    },
    strings: {
      edit: "Edit",
      delete: "Delete",
      markDone: "Mark done",
      markOpen: "Mark open",
      priority: { none: "", low: "Low", medium: "Medium", high: "High", urgent: "Urgent" },
      difficulty: { none: "Not set", easy: "Easy", medium: "Medium", hard: "Hard" },
    },
    error: "Could not complete the task. Check your connection.",
    onToggle: fn(),
    onEdit: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof TaskDetail>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Overdue: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const toggles = canvas.getAllByRole("button", { name: "Mark done" });
    await expect(toggles[0]).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggles[1]!);
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(args.onToggle).toHaveBeenCalledOnce();
    await expect(args.onDelete).toHaveBeenCalledOnce();
    await expect(canvas.getByText("Hard")).toBeVisible();
    await expect(canvas.getByTestId("task-action-error")).toHaveAttribute("role", "alert");
  },
};
