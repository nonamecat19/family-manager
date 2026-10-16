import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { DifficultyBadge, PriorityBadge } from "./badges.tsx";
import { DifficultyPicker } from "./DifficultyPicker.tsx";
import { DIFFICULTY_CHOICES, PRIORITY_CHOICES, type TaskDifficulty, type TaskPriority } from "./types.ts";

const difficulties: Record<TaskDifficulty, string> = { none: "Not set", easy: "Easy", medium: "Medium", hard: "Hard" };
const priorities: Record<TaskPriority, string> = { none: "", low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

const meta = {
  title: "Tasks/DifficultyPicker",
  component: DifficultyPicker,
  subcomponents: { DifficultyBadge, PriorityBadge },
  args: { label: "Difficulty", value: "medium", onChange: fn(), labels: difficulties, disabled: false, testID: "task-difficulty" },
  render: function Render(args) {
    const [value, setValue] = useState<TaskDifficulty>(args.value);
    return (
      <View style={{ gap: 20, maxWidth: 560 }}>
        <DifficultyPicker
          {...args}
          value={value}
          onChange={(next) => {
            args.onChange(next);
            setValue(next);
          }}
        />
        <View testID="badges-chosen" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, minHeight: 22 }}>
          <DifficultyBadge testID="badge-chosen" difficulty={value} label={difficulties[value]} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {DIFFICULTY_CHOICES.map((choice) => (
            <DifficultyBadge key={choice} testID={`badge-${choice}`} difficulty={choice} label={difficulties[choice]} />
          ))}
          {PRIORITY_CHOICES.map((choice) => (
            <PriorityBadge key={choice} priority={choice} label={priorities[choice]} />
          ))}
        </View>
      </View>
    );
  },
} satisfies Meta<typeof DifficultyPicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Picker: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("group", { name: "Difficulty" })).toBeVisible();
    await expect(canvas.getByTestId("task-difficulty-medium")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.queryByTestId("badge-none")).toBeNull();
    await expect(within(canvas.getByTestId("badge-hard")).getByText("Hard")).toBeVisible();
    await userEvent.click(canvas.getByTestId("task-difficulty-none"));
    await expect(args.onChange).toHaveBeenLastCalledWith("none");
    await expect(canvas.queryByTestId("badge-chosen")).toBeNull();
    const hard = canvas.getByTestId("task-difficulty-hard");
    hard.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onChange).toHaveBeenLastCalledWith("hard");
    await expect(hard).toHaveAttribute("aria-pressed", "true");
    await expect(within(canvas.getByTestId("badge-chosen")).getByText("Hard")).toBeVisible();
    await userEvent.click(canvas.getByTestId("task-difficulty-medium"));
    await expect(canvas.getByTestId("task-difficulty-medium")).toHaveAttribute("aria-pressed", "true");
  },
};
