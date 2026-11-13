import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { SearchField } from "./SearchField.tsx";

const meta = {
  title: "Forms/SearchField",
  component: SearchField,
  args: { label: "Search notes", value: "", onChangeText: fn(), onSubmit: fn(), testID: "search" },
} satisfies Meta<typeof SearchField>;

export default meta;

type Story = StoryObj<typeof meta>;

function Controlled(props: React.ComponentProps<typeof SearchField>) {
  const [value, setValue] = useState(props.value);
  return (
    <SearchField
      {...props}
      value={value}
      onChangeText={(text) => {
        setValue(text);
        props.onChangeText(text);
      }}
    />
  );
}

export const Empty: Story = {};

export const Filled: Story = { args: { value: "молоко" } };

export const TypeAndClear: Story = {
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("search")).toBeInTheDocument();
    const input = canvas.getByRole("searchbox", { name: "Search notes" });
    await userEvent.type(input, "bread{Enter}");
    await expect(args.onSubmit).toHaveBeenCalledWith("bread");
    await userEvent.click(canvas.getByRole("button", { name: "Clear search" }));
    await expect(input).toHaveValue("");
    await expect(canvas.queryByRole("button", { name: "Clear search" })).toBeNull();
  },
};
