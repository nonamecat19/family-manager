import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { LanguageChips } from "./LanguageChips.tsx";

const meta = {
  title: "Components/LanguageChips",
  component: LanguageChips,
  args: { value: "uk", onChange: fn() },
} satisfies Meta<typeof LanguageChips>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId("language-en"));
    await expect(args.onChange).toHaveBeenCalledWith("en");
  },
};
