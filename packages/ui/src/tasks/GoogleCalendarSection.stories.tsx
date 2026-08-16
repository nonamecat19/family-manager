import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { GoogleCalendarSection } from "./GoogleCalendarSection.tsx";

const meta = {
  title: "Tasks/GoogleCalendarSection",
  component: GoogleCalendarSection,
  args: {
    status: "connected",
    strings: {
      title: "Google Calendar",
      hint: "Tasks with a deadline appear in the calendar you choose.",
      loading: "Loading…",
      notConfigured: "Calendar sync is not set up on this server.",
      notConnected: "Not connected",
      connected: "Connected as olena@example.com",
      selectedCalendar: "Calendar: Family",
      syncFailed: "The last sync failed.",
      connect: "Connect Google",
      disconnect: "Disconnect Google",
      selectCalendar: "Choose a calendar",
      primary: "Primary",
      connectedAccounts: "Connected accounts",
    },
    calendars: [
      { id: "primary", name: "olena@example.com", primary: true },
      { id: "family", name: "Family", primary: false },
    ],
    calendarId: "family",
    syncFailed: true,
    error: undefined,
    busy: false,
    connecting: false,
    disconnecting: false,
    pickerOpen: false,
    onConnect: fn(),
    onDisconnect: fn(),
    onOpenPicker: fn(),
    onClosePicker: fn(),
    onSelectCalendar: fn(),
  },
  render: (args) => (
    <View style={{ gap: 24, maxWidth: 560 }}>
      <GoogleCalendarSection {...args} />
    </View>
  ),
} satisfies Meta<typeof GoogleCalendarSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Choose a calendar" }));
    await expect(args.onOpenPicker).toHaveBeenCalledOnce();
    await expect(canvas.getByText("The last sync failed.")).toBeVisible();
  },
};

export const NotConnected: Story = {
  args: { status: "notConnected", error: "Could not connect to Google." },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Connect Google" }));
    await expect(args.onConnect).toHaveBeenCalledOnce();
    await expect(canvas.queryByRole("button", { name: "Disconnect Google" })).toBeNull();
  },
};
