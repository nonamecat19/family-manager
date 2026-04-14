import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { ShoppingAisle } from "./Shopping.tsx";

const meta = {
  title: "Recipes/Shopping",
  component: ShoppingAisle,
  args: {
    kind: "produce",
    title: "Produce",
    items: [
      { key: "Beetroot|g", name: "Beetroot", amount: "400 g", checked: false },
      { key: "Onion|", name: "Onion", amount: "2", checked: true },
    ],
    onToggle: fn(),
    itemTestID: "basket-item",
    testID: "aisle",
  },
} satisfies Meta<typeof ShoppingAisle>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Aisle: Story = {
  render: function Render(args) {
    const [items, setItems] = useState(args.items);
    return (
      <ShoppingAisle
        {...args}
        items={items}
        onToggle={(key) => {
          args.onToggle(key);
          setItems(items.map((item) => (item.key === key ? { ...item, checked: !item.checked } : item)));
        }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const beetroot = canvas.getByRole("checkbox", { name: "Beetroot" });
    await expect(beetroot).toHaveAttribute("aria-checked", "false");
    await userEvent.click(beetroot);
    await expect(args.onToggle).toHaveBeenCalledWith("Beetroot|g");
    await expect(beetroot).toHaveAttribute("aria-checked", "true");
  },
};

export const AllAisles: Story = {
  render: (args) => (
    <Stack gap="lg">
      {(["produce", "dairyAndEggs", "meatAndFish", "bakery", "pantry", "other"] as const).map((kind) => (
        <ShoppingAisle key={kind} {...args} kind={kind} title={kind} items={[{ key: `${kind}|`, name: kind, amount: "1", checked: false }]} itemTestID={undefined} testID={undefined} />
      ))}
    </Stack>
  ),
};
