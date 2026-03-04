import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { CaptureSheet } from "./CaptureSheet.tsx";

const meta = {
  title: "Notes/CaptureSheet",
  component: CaptureSheet,
  args: {
    visible: true,
    onClose: fn(),
    labels: {
      title: "Quick note",
      online: "Online",
      offline: "Offline · saved on this device",
      close: "Close",
      titlePlaceholder: "Title",
      bodyPlaceholder: "Write it down",
      note: "Note",
      task: "Task",
      noNotebook: "No notebook",
      save: "Save",
      failed: "The note was not saved. Try again.",
    },
    online: false,
    title: "Plumber",
    onChangeTitle: fn(),
    body: "Tuesday",
    onChangeBody: fn(),
    asTask: true,
    onKind: fn(),
    notebooks: [
      { id: "home", name: "Home" },
      { id: "trips", name: "Trips" },
    ],
    notebookId: "home",
    onNotebook: fn(),
    status: "2 notes wait to be sent",
    failed: true,
    onSave: fn(),
  },
} satisfies Meta<typeof CaptureSheet>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(body.getByTestId("capture-title")).toHaveValue("Plumber");
    await userEvent.click(body.getByTestId("capture-save"));
    await expect(args.onSave).toHaveBeenCalledOnce();
    await userEvent.click(body.getByRole("button", { name: "Trips" }));
    await expect(args.onNotebook).toHaveBeenCalledWith("trips");
  },
};
