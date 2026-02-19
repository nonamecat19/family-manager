import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { ControllerCard, type ControllerText } from "./index.tsx";

const words: Record<string, string> = {
  "controller.edit": "Edit",
  "controller.cancel": "Cancel",
  "controller.name": "Controller name",
  "controller.address": "Bluetooth address",
  "controller.addressLocked": "Disconnect to change the Bluetooth address.",
  "controller.save": "Save settings",
  "controller.connect": "Connect",
  "controller.disconnect": "Disconnect",
  "controller.connected": "Connected · {profile}",
  "controller.connecting": "Connecting…",
  "controller.disconnected": "Disconnected",
  "light.on": "On",
  "light.off": "Off",
  "light.brightness": "Brightness (0–100%)",
  "light.setBrightness": "Set brightness",
  "color.heading": "Colors",
  "color.saved": "Saved colors",
  "color.showPicker": "Pick a custom color",
  "color.hidePicker": "Hide color picker",
  "color.selected": "Selected color: {color}",
  "color.apply": "Apply color",
  "color.save": "Save color",
  "color.limit": "Remove a saved color to add another.",
  "color.remove": "Remove {color}",
  "color.set": "Set color: {color}",
  "color.hue": "Color hue",
  "color.shade": "Color saturation and brightness",
  "color.white": "White",
  "color.red": "Red",
};

const translate: ControllerText<"color.white" | "color.red"> = (key, params) =>
  (words[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ""));

const meta = {
  title: "Home/ControllerCard",
  component: ControllerCard,
  args: {
    text: translate as ControllerText<string>,
    settings: { name: "Kitchen", address: "AA:BB:CC:DD:EE:01", customColors: [] },
    profile: "LED",
    presets: [
      { key: "color.white", hex: "#FFFFFF" },
      { key: "color.red", hex: "#FF0000" },
    ],
    initialColor: "#FFFFFF",
    colorLimit: 12,
    error: undefined,
    busy: false,
    working: false,
    saving: false,
    onSaveSettings: fn(async () => true),
    onConnect: fn(),
    onDisconnect: fn(),
    onCommand: fn(),
  },
} satisfies Meta<typeof ControllerCard<string>>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Connected · LED")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Set color: White" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Set color: Red" }));
    await expect(args.onCommand).toHaveBeenCalledWith({ kind: "set", color: "#FF0000" });
    await userEvent.click(canvas.getByRole("button", { name: "Off" }));
    await expect(args.onCommand).toHaveBeenCalledWith({ kind: "off" });
  },
};
