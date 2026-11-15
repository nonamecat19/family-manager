import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { expect, userEvent, within } from "storybook/test";

import { Button } from "../actions/Button.tsx";
import { Field } from "../forms/TextField.tsx";
import { Text } from "../text/Text.tsx";
import { Box, Inline, Stack } from "./Box.tsx";
import { Screen } from "./Screen.tsx";
import { KeyboardArea, ScrollArea } from "./ScrollArea.tsx";

const DAYS = Array.from({ length: 14 }, (_, day) => `${day + 1} грудня`);

const words = {
  name: "Name",
  save: "Save",
};

const meta = {
  title: "Layout/Screen",
  component: Screen,
  subcomponents: { ScrollArea, KeyboardArea },
  args: { edges: ["top"], children: null },
  decorators: [
    (Story) => (
      <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 0, left: 0 }}>
        <View style={{ height: 420 }}>
          <Story />
        </View>
      </SafeAreaInsetsContext.Provider>
    ),
  ],
} satisfies Meta<typeof Screen>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Scrolling: Story = {
  render: (args) => (
    <Screen {...args}>
      <ScrollArea testID="scroll" centered padding={{ base: "lg", desktop: "2xl" }} gap="sm">
        {DAYS.map((day) => (
          <Box key={day} padding="md" background="surface" radius="sm">
            <Text variant="title">{day}</Text>
          </Box>
        ))}
      </ScrollArea>
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    const area = within(canvasElement).getByTestId("scroll");
    await expect(getComputedStyle(area.parentElement!).paddingTop).toBe("24px");
    await expect(area.scrollHeight).toBeGreaterThan(area.clientHeight);
    await expect(within(area).getByText(DAYS[0]!).getBoundingClientRect().top).toBeGreaterThanOrEqual(area.getBoundingClientRect().top);
    area.focus();
    await expect(area).toHaveFocus();
  },
};

export const Horizontal: Story = {
  args: { transparent: true },
  render: (args) => (
    <Screen {...args}>
      <ScrollArea horizontal gap="sm">
        {DAYS.map((day) => (
          <Box key={day} padding="md" background="accentSoft" radius="full">
            <Text variant="title">{day}</Text>
          </Box>
        ))}
      </ScrollArea>
    </Screen>
  ),
};

export const StripAboveList: Story = {
  render: (args) => (
    <Screen {...args}>
      <ScrollArea testID="strip" horizontal gap="sm">
        {DAYS.map((day) => (
          <Box key={day} testID={day} padding="md" background="accentSoft" radius="full">
            <Text variant="title">{day}</Text>
          </Box>
        ))}
      </ScrollArea>
      <ScrollArea gap="sm">
        {DAYS.map((day) => (
          <Box key={day} padding="lg" background="surface" radius="sm">
            <Text variant="title">{day}</Text>
          </Box>
        ))}
      </ScrollArea>
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const strip = canvas.getByTestId("strip").getBoundingClientRect();
    await expect(strip.height).toBeGreaterThanOrEqual(canvas.getByTestId(DAYS[0]!).getBoundingClientRect().height);
  },
};

export const StripBesideButton: Story = {
  render: (args) => (
    <Screen {...args}>
      <Inline gap="sm" testID="row">
        <ScrollArea testID="strip" horizontal grow gap="sm">
          {DAYS.map((day) => (
            <Box key={day} padding="md" background="accentSoft" radius="full">
              <Text variant="title">{day}</Text>
            </Box>
          ))}
        </ScrollArea>
        <Button title={words.save} onPress={() => undefined} />
      </Inline>
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByTestId("row").getBoundingClientRect();
    const strip = canvas.getByTestId("strip");
    await expect(strip.getBoundingClientRect().right).toBeLessThanOrEqual(row.right + 1);
    await expect(strip.scrollWidth).toBeGreaterThan(strip.clientWidth);
    await expect(canvas.getByRole("button", { name: words.save }).getBoundingClientRect().right).toBeLessThanOrEqual(row.right + 1);
  },
};

export const FormAboveKeyboard: Story = {
  render: (args) => (
    <Screen {...args}>
      <KeyboardArea>
        <Stack grow padding="lg" gap="md" justify="end">
          <Field label={words.name} />
          <Inline gap="sm" justify="end">
            <Button title={words.save} onPress={() => undefined} />
          </Inline>
        </Stack>
      </KeyboardArea>
    </Screen>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.type(within(canvasElement).getByRole("textbox", { name: "Name" }), "Milk");
    await expect(within(canvasElement).getByRole("button", { name: "Save" })).toBeVisible();
  },
};
