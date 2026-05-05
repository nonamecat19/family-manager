import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { breakpoint } from "@fm/theme";
import { expect, waitFor, within } from "storybook/test";

import { Title } from "../text/deprecated.tsx";
import { Box, Inline, Stack } from "./Box.tsx";
import { Spacer } from "./Divider.tsx";

const words = {
  milk: "Milk",
  bread: "Bread",
  apples: "Apples",
  grow: "grow",
  total: "Total",
  before: "Before",
  after: "After",
  above: "Above",
  below: "Below",
  left: "Left",
  right: "Right",
};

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
      <Title key="milk">{words.milk}</Title>,
      <Title key="bread">{words.bread}</Title>,
      <Title key="apples">{words.apples}</Title>,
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
        <Title>{words.grow}</Title>
      </Box>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const expected = window.innerWidth >= breakpoint.desktop ? "row" : "column";
      expect(getComputedStyle(within(canvasElement).getByTestId("stack")).flexDirection).toBe(expected);
    });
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
        <Title>{words.total}</Title>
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
        <Title>{words.before}</Title>
        <Spacer size="2xl" />
        <Title>{words.after}</Title>
      </Stack>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const inline = within(canvasElement).getByTestId("inline").getBoundingClientRect();
    const total = within(canvasElement).getByText("240").getBoundingClientRect();
    await expect(Math.round(inline.right - total.right)).toBe(12);
  },
};

export const SizedSpacer: Story = {
  render: () => (
    <Stack gap="lg">
      <Stack>
        <Title>{words.above}</Title>
        <Spacer size="2xl" />
        <Title>{words.below}</Title>
      </Stack>
      <Inline>
        <Title>{words.left}</Title>
        <Spacer horizontal size="2xl" />
        <Title>{words.right}</Title>
      </Inline>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const at = (text: string) => within(canvasElement).getByText(text).getBoundingClientRect();
    await expect(Math.round(at("Below").top - at("Above").bottom)).toBe(32);
    await expect(Math.round(at("Right").left - at("Left").right)).toBe(32);
  },
};
