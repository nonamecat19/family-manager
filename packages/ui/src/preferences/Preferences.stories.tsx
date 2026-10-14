import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import type { LanguageValue } from "./LanguageChips.tsx";
import { LanguageSection, LinkSection, NotificationsSection, TelegramSection, type TelegramLinkState } from "./Preferences.tsx";

const words = {
  hint: "The app and its notifications use this language.",
  notifications: "Notifications",
  failed: "Could not load your notification settings.",
  telegram: "Telegram",
  telegramHint: "Get reminders and add expenses from a chat.",
  waiting: "Open the bot in Telegram and press Start.",
  connected: "Telegram is connected.",
  notConnected: "Telegram is not connected.",
  connect: "Connect Telegram",
  disconnect: "Disconnect",
  account: "Account",
  connectedAccounts: "Connected accounts",
};

const telegramStrings = {
  title: words.telegram,
  hint: words.telegramHint,
  waiting: words.waiting,
  connected: words.connected,
  notConnected: words.notConnected,
  connect: words.connect,
  disconnect: words.disconnect,
};

function telegram(state: Partial<TelegramLinkState>): TelegramLinkState {
  return {
    available: true,
    awaiting: false,
    identity: null,
    connecting: false,
    loading: false,
    unlinking: false,
    connect: fn(async () => undefined),
    unlink: fn(async () => undefined),
    ...state,
  };
}

const topics = [
  { key: "family.member.joined", domain: "family" },
  { key: "family.member.removed", domain: "family" },
  { key: "tasks.task.due", domain: "tasks" },
  { key: "tasks.birthday.upcoming", domain: "tasks" },
];

const meta = {
  title: "Preferences/Preferences",
  component: LanguageSection,
  subcomponents: { TelegramSection, NotificationsSection, LinkSection },
  args: { value: "uk", onChange: fn(), hint: words.hint, compact: false },
} satisfies Meta<typeof LanguageSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Language: Story = {
  render: function Render(args) {
    const [value, setValue] = useState<LanguageValue>(args.value);
    return <LanguageSection {...args} value={value} onChange={setValue} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("language-uk")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByTestId("language-en"));
    await expect(canvas.getByTestId("language-en")).toHaveAttribute("aria-pressed", "true");
  },
};

export const CompactLanguage: Story = {
  args: { compact: true, hint: undefined },
};

export const Notifications: Story = {
  render: function Render() {
    const [muted, setMuted] = useState<string[]>(["tasks.birthday.upcoming"]);
    return (
      <Stack gap="lg">
        <NotificationsSection title={words.notifications} failedText={words.failed} isError={false} topics={topics} muted={muted} onChange={setMuted} />
        <NotificationsSection title={words.notifications} failedText={words.failed} isError topics={[]} muted={[]} onChange={fn()} />
      </Stack>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("switch", { name: "A birthday is coming up" })).not.toBeChecked();
    await userEvent.click(canvas.getByRole("switch", { name: "Family" }));
    await expect(canvas.getByRole("switch", { name: "Someone joins the family" })).toBeDisabled();
    await expect(canvas.getByTestId("notifications-failed")).toHaveTextContent(words.failed);
  },
};

export const Telegram: Story = {
  render: () => (
    <Stack gap="xl">
      <TelegramSection strings={telegramStrings} telegram={telegram({})} />
      <TelegramSection strings={telegramStrings} telegram={telegram({ identity: { provider: "telegram" } })} error={words.failed} />
      <TelegramSection strings={telegramStrings} telegram={telegram({ awaiting: true, connecting: true })} />
      <TelegramSection strings={telegramStrings} telegram={telegram({ available: false })} />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText(words.telegram)).toHaveLength(3);
    await expect(canvas.getByRole("button", { name: words.disconnect })).toBeEnabled();
  },
};

export const Link: Story = {
  render: () => <LinkSection title={words.account} label={words.connectedAccounts} onPress={fn()} />,
};
