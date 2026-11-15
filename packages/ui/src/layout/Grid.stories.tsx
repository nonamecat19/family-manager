import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { Box } from "./Box.tsx";
import { Grid } from "./Grid.tsx";

const tiles = ["Оренда", "Продукти", "Комунальні послуги", "Транспорт", "Здоров’я"].map((name) => (
  <Box key={name} testID="tile" padding="md" background="surface" radius="sm">
    <Text variant="title">{name}</Text>
  </Box>
));

const meta = {
  title: "Layout/Grid",
  component: Grid,
  args: { children: tiles, columns: 2, gap: "md", testID: "grid" },
} satisfies Meta<typeof Grid>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoColumns: Story = {
  play: async ({ canvasElement }) => {
    const [first, second, , , last] = within(canvasElement)
      .getAllByTestId("tile")
      .map((tile) => tile.getBoundingClientRect());
    await expect(Math.round(second!.left - first!.right)).toBe(12);
    await expect(Math.abs(last!.width - first!.width)).toBeLessThan(1);
  },
};

export const Responsive: Story = { args: { columns: { base: 1, tablet: 2, desktop: 4 }, gap: { base: "sm", desktop: "lg" } } };
