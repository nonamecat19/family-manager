import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Badge } from "../data/Badge.tsx";
import { Stack } from "../layout/Box.tsx";
import { Text } from "../text/Text.tsx";
import { SettingsGroup } from "./deprecated.tsx";
import { SettingsChoiceRow, SettingsLinkRow, SettingsList, SettingsSection, SettingsToggleRow } from "./Settings.tsx";

const words = {
  notifications: "Notifications",
  notificationsHint: "Choose what reaches this phone.",
  family: "Family",
  joined: "Someone joins the family",
  tasks: "Tasks",
  due: "A task is due",
  theme: "Theme",
  light: "Light",
  dark: "Dark",
  system: "Same as the phone",
  account: "Account",
  connected: "Connected accounts",
  connectedMeta: "Telegram",
  household: "Household",
  beta: "New",
  status: "Telegram is connected.",
};

const meta = {
  title: "Settings/Settings",
  component: SettingsSection,
  subcomponents: { SettingsList, SettingsLinkRow, SettingsChoiceRow, SettingsToggleRow, SettingsGroup },
  args: { title: words.notifications, hint: words.notificationsHint, testID: "section" },
} satisfies Meta<typeof SettingsSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Toggles: Story = {
  render: function Render(args) {
    const [family, setFamily] = useState(true);
    const [due, setDue] = useState(false);
    return (
      <SettingsSection {...args}>
        <SettingsList inset="rows" testID="list">
          <SettingsToggleRow testID="toggle-family" label={words.family} value={family} onValueChange={setFamily} divider />
          <SettingsToggleRow label={words.joined} value={family} onValueChange={fn()} indent={16} disabled={!family} divider />
          <SettingsToggleRow label={words.due} value={due} onValueChange={setDue} />
        </SettingsList>
      </SettingsSection>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: words.notifications })).toBeInTheDocument();
    const family = canvas.getByRole("switch", { name: words.family });
    await expect(family).toBeChecked();
    await userEvent.click(family);
    await expect(family).not.toBeChecked();
    await expect(canvas.getByRole("switch", { name: words.joined })).toBeDisabled();
  },
};

export const Choices: Story = {
  args: { title: words.theme, hint: undefined },
  render: function Render(args) {
    const [choice, setChoice] = useState("light");
    return (
      <SettingsSection {...args}>
        <SettingsList inset="rows">
          {[
            ["light", words.light],
            ["dark", words.dark],
            ["system", words.system],
          ].map(([value, label], index) => (
            <SettingsChoiceRow key={value} testID={`choice-${value}`} label={label!} selected={choice === value} divider={index < 2} onPress={() => setChoice(value!)} />
          ))}
        </SettingsList>
      </SettingsSection>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("choice-light")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: words.dark }));
    await expect(canvas.getByTestId("choice-dark")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByTestId("choice-light")).toHaveAttribute("aria-pressed", "false");
  },
};

export const Links: Story = {
  args: { title: words.account, hint: undefined },
  render: (args) => {
    const open = fn();
    return (
      <SettingsSection {...args}>
        <Stack gap="sm">
          <SettingsLinkRow testID="link-connected" label={words.connected} meta={words.connectedMeta} icon="users" onPress={open} />
          <SettingsLinkRow label={words.household} icon="house" iconTone="accent" trailing={<Badge label={words.beta} tone="accent" />} onPress={open} />
        </Stack>
      </SettingsSection>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("link-connected")).toHaveAccessibleName(`${words.connected} ${words.connectedMeta}`);
    await expect(canvas.getByRole("button", { name: `${words.household} ${words.beta}` })).toBeInTheDocument();
  },
};

export const ContentInset: Story = {
  args: { title: words.connectedMeta, hint: undefined },
  render: (args) => (
    <SettingsSection {...args}>
      <Stack gap="md">
        <SettingsList inset="content" gap="sm">
          <Text variant="title">{words.status}</Text>
          <Text variant="small" tone="muted">
            {words.notificationsHint}
          </Text>
        </SettingsList>
        <SettingsList inset="none">
          <SettingsToggleRow label={words.due} value onValueChange={fn()} />
        </SettingsList>
      </Stack>
    </SettingsSection>
  ),
};

export const DeprecatedGroup: Story = {
  args: { hint: undefined },
  render: (args) => (
    <SettingsSection {...args}>
      <SettingsGroup className="py-xs">
        <SettingsToggleRow label={words.family} value onValueChange={fn()} />
      </SettingsGroup>
    </SettingsSection>
  ),
};
