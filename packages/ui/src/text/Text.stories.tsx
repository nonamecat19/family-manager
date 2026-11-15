import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Box, Stack } from "../layout/Box.tsx";
import { Heading, Label } from "./Heading.tsx";
import { Highlight } from "./Highlight.tsx";
import { Link } from "./Link.tsx";
import { Text } from "./Text.tsx";

const LONG = "Щомісячний бюджет на продукти, господарські товари та непередбачувані витрати всієї родини";
const open = fn();

const words = {
  label: "Назва бюджету",
  heading: "Їжа та ґрунт",
  link: "Відкрити налаштування родини",
};

const meta = {
  title: "Text/Text",
  component: Text,
  subcomponents: { Heading, Label, Link, Highlight },
  args: { children: LONG, testID: "text" },
} satisfies Meta<typeof Text>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Variants: Story = {
  render: () => (
    <Stack gap="md">
      {(["body", "small", "note", "caption", "title"] as const).map((variant) => (
        <Text key={variant} variant={variant}>{`${variant}: ${LONG}`}</Text>
      ))}
      <Label testID="label" lines={1}>
        {words.label}
      </Label>
    </Stack>
  ),
};

export const Tones: Story = {
  render: () => (
    <Stack gap="sm">
      {(["default", "muted", "accent", "danger"] as const).map((tone) => (
        <Box key={tone} padding="sm" background="surface">
          <Text tone={tone}>{tone}</Text>
        </Box>
      ))}
    </Stack>
  ),
};

export const Truncated: Story = {
  args: { lines: 1, align: "left", tabular: false },
  play: async ({ canvasElement }) => {
    const text = within(canvasElement).getByTestId("text");
    await expect(text.getBoundingClientRect().height).toBe(22);
  },
};

export const DoubleSize: Story = { globals: { textSize: "2", locale: "uk" } };

export const Headings: Story = {
  render: () => (
    <Stack gap="md">
      <Heading testID="heading">{LONG}</Heading>
      <Heading level={2}>{words.heading}</Heading>
      <Heading level={3} lines={1}>
        {LONG}
      </Heading>
      <Text>{LONG}</Text>
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("heading", { level: 2 })).toHaveTextContent("Їжа та ґрунт");
  },
};

export const Links: Story = {
  render: () => (
    <Stack gap="sm">
      <Text>{LONG}</Text>
      <Link testID="link" label={words.link} variant="body" onPress={open} />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    open.mockClear();
    const link = within(canvasElement).getByRole("link", { name: "Відкрити налаштування родини" });
    await expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    link.focus();
    await userEvent.keyboard("{Enter}");
    await expect(open).toHaveBeenCalledOnce();
  },
};

export const Highlighted: Story = {
  render: () => (
    <Stack gap="sm">
      <Highlight testID="hits" text="Молоко, кокосове МОЛОКО (1.5 л)" query=" молоко " lines={1} variant="body" align="left" tabular />
      <Highlight testID="literal" text="Молоко (1.5 л)" query="(1.5" />
      <Highlight testID="none" text="Молоко" query="" />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const marks = (id: string) =>
      [...within(canvasElement).getByTestId(id).children].map((mark) => mark.textContent);
    await expect(marks("hits")).toEqual(["Молоко", "МОЛОКО"]);
    await expect(marks("literal")).toEqual(["(1.5"]);
    await expect(marks("none")).toEqual([]);
  },
};

export const Kicker: Story = {
  tags: ["visual-only-light", "visual-only-phone"],
  render: () => (
    <Text variant="kicker" tone="muted" testID="kicker">
      {words.label}
    </Text>
  ),
  play: async ({ canvasElement }) => {
    const kicker = getComputedStyle(within(canvasElement).getByTestId("kicker"));
    await expect([kicker.textTransform, kicker.letterSpacing, kicker.fontSize]).toEqual(["uppercase", "1.2px", "12px"]);
  },
};
