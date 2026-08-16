import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { BirthdayItem } from "./BirthdayItem.tsx";
import { ReminderPicker } from "./ReminderPicker.tsx";

const words = { remind: "Remind me", sameDay: "On the day", before: (days: number) => `${days} days before` };

const meta = {
  title: "Tasks/BirthdayItem",
  component: BirthdayItem,
  subcomponents: { ReminderPicker },
  args: {
    birthday: { id: "nan", name: "Grandma Halyna", date: "15 June turns 76", showsAge: true, today: "Halyna's birthday is today", tint: 0 },
    editLabel: "Edit",
    deleteLabel: "Delete",
    onPress: fn(),
    onEdit: fn(),
    onDelete: fn(),
  },
  render: function Render(args) {
    const [days, setDays] = useState(3);
    return (
      <View style={{ gap: 16, maxWidth: 560 }}>
        <BirthdayItem {...args} />
        <BirthdayItem
          birthday={{ id: "ostap", name: "Ostap", date: "2 September", showsAge: false, countdown: "In 84 days", tint: 1 }}
          editLabel={args.editLabel}
          deleteLabel={args.deleteLabel}
          onPress={fn()}
          onEdit={fn()}
          onDelete={fn()}
        />
        <ReminderPicker
          label={words.remind}
          value={days}
          valueText={days === 0 ? words.sameDay : words.before(days)}
          onChange={setDays}
          min={0}
          max={30}
          testID="reminder"
        />
      </View>
    );
  },
} satisfies Meta<typeof BirthdayItem>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Upcoming: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: "Delete" })[0]!);
    await expect(args.onDelete).toHaveBeenCalledOnce();
    await expect(canvas.getByTestId("birthday-date-age")).toHaveTextContent("15 June turns 76");
    await userEvent.click(canvas.getByRole("button", { name: "Increase Remind me" }));
    await expect(canvas.getByText("4 days before")).toBeVisible();
  },
};
