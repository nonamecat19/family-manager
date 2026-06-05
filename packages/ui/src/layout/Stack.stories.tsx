import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, within } from "storybook/test";

import { Title } from "../text/deprecated.tsx";
import { Box, Inline, Stack } from "./Box.tsx";
import { Spacer } from "./Divider.tsx";

const meta = {
  title: "Layout/Stack",
  component: Stack,
  subcomponents: { Box, Inline, Spacer },
  args: { gap: "md", testID: "stack" },
} satisfies Meta<typeof Stack>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Column: Story = {
  args: {
    padding: "lg",
    background: "surface",
    radius: "md",
    border: true,
    children: [
      <Title key="milk">Milk</Title>,
      <Title key="bread">Bread</Title>,
      <Title key="apples">Apples</Title>,
    ],
  },
  play: async ({ canvasElement }) => {
    const style = getComputedStyle(within(canvasElement).getByTestId("stack"));
    await expect(style.rowGap).toBe("12px");
    await expect(style.paddingLeft).toBe("16px");
  },
};

export const RowOnDesktop: Story = {
  args: {
    direction: { base: "column", desktop: "row" },
    gap: { base: "sm", desktop: "xl" },
    align: "stretch",
    justify: "start",
    wrap: false,
    grow: false,
  },
  render: (args) => (
    <Stack {...args} paddingX="sm" paddingY="none">
      {(["bg", "surface", "sunken", "accentSoft"] as const).map((background) => (
        <Box key={background} testID={background} border radius="sm" paddingX="lg" paddingY="md" background={background}>
          <Title>{background}</Title>
        </Box>
      ))}
      <Box grow padding="md">
        <Title>grow</Title>
      </Box>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const expected = window.innerWidth >= 1024 ? "row" : "column";
    await expect(getComputedStyle(within(canvasElement).getByTestId("stack")).flexDirection).toBe(expected);
  },
};

export const DesktopRow: Story = {
  ...RowOnDesktop,
  globals: { viewport: { value: "desktop", isRotated: false } },
};

export const InlineWithSpacer: Story = {
  render: () => (
    <Stack gap="lg">
      <Inline testID="inline" gap="sm" padding="md" background="sunken" radius="full" align="center" justify="start">
        <Title>Total</Title>
        <Spacer />
        <Title>240</Title>
      </Inline>
      <Inline wrap gap="sm" align="baseline" justify="center" paddingX="xs" paddingY="none" border radius="lg" grow={false}>
        {["Понеділок", "Вівторок", "Середа", "Четвер", "П’ятниця", "Субота", "Неділя"].map((day) => (
          <Box key={day} padding="sm">
            <Title>{day}</Title>
          </Box>
        ))}
      </Inline>
      <Stack>
        <Title>Before</Title>
        <Spacer size="2xl" />
        <Title>After</Title>
      </Stack>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const inline = within(canvasElement).getByTestId("inline").getBoundingClientRect();
    const total = within(canvasElement).getByText("240").getBoundingClientRect();
    await expect(Math.round(inline.right - total.right)).toBe(12);
  },
};
