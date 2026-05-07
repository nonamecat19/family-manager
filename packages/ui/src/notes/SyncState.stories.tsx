import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { SyncState } from "./SyncState.tsx";

const meta = {
  title: "Notes/SyncState",
  component: SyncState,
  args: { label: "Saved", testID: "sync-note.saved", oneLine: false },
} satisfies Meta<typeof SyncState>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Saved: Story = {};

export const Failed: Story = { args: { label: "Not synced yet", failed: true } };

export const Ukrainian: Story = { globals: { locale: "uk" }, args: { label: "Ще не синхронізовано", failed: true } };
