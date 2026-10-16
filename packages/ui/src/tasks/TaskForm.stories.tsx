import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { AssigneePicker } from "./AssigneePicker.tsx";
import { TaskForm, type TaskFormStrings } from "./TaskForm.tsx";
import type { TaskMemberView } from "./types.ts";

const strings: TaskFormStrings = {
  title: "Title",
  notes: "Notes",
  priority: "Priority",
  priorities: { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" },
  difficulty: "Difficulty",
  difficulties: { none: "Not set", easy: "Easy", medium: "Medium", hard: "Hard" },
  dueDate: "Due date",
  dueTime: "Due time",
  assignees: "Assignees",
  none: "None",
  done: "Done",
  cancel: "Cancel",
  save: "Save",
};

const members: TaskMemberView[] = [
  { id: "olena", name: "Olena", email: "olena@example.com" },
  { id: "andrii", name: "Andrii", email: "andrii@example.com" },
];

const meta = {
  title: "Tasks/TaskForm",
  component: TaskForm,
  subcomponents: { AssigneePicker },
  args: {
    initial: { title: "", notes: "", priority: "medium", dueOn: "", dueTime: "", assigneeIds: [] },
    members,
    strings,
    locale: "en",
    onSave: fn(),
    onCancel: fn(),
    error: undefined,
    autoFocus: false,
  },
} satisfies Meta<typeof TaskForm>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Edit: Story = {
  args: {
    initial: { title: "Water the tomatoes", notes: "Use the rain barrel", priority: "high", dueOn: "2026-06-15", dueTime: "18:30", assigneeIds: ["olena"], difficulty: "hard" },
    error: "Could not save the task.",
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "High" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Urgent" }));
    await expect(canvas.getByTestId("task-difficulty-hard")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByTestId("task-difficulty-none"));
    await expect(canvas.getByTestId("task-difficulty-none")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Clear Due date" }));
    await expect(canvas.queryByRole("button", { name: "Clear Due time" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Urgent" })).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByTestId("task-save")).toBeEnabled();
    await expect(args.onSave).not.toHaveBeenCalled();
  },
};

export const Assignees: Story = {
  render: function Render() {
    const [selected, setSelected] = useState<string[]>(["olena"]);
    return <AssigneePicker visible title={strings.assignees} doneLabel={strings.done} members={members} selected={selected} onChange={setSelected} onClose={fn()} />;
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const andrii = await page.findByRole("checkbox", { name: /Andrii/ });
    await expect(andrii).toHaveAttribute("aria-checked", "false");
    andrii.focus();
    await userEvent.keyboard(" ");
    await waitFor(() => expect(page.getByRole("checkbox", { name: /Andrii/ })).toHaveAttribute("aria-checked", "true"));
    const olena = page.getByRole("checkbox", { name: /Olena/ });
    olena.focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(page.getByRole("checkbox", { name: /Olena/ })).toHaveAttribute("aria-checked", "false"));
    await expect(page.getByTestId("assignees-done")).toBeVisible();
  },
};
