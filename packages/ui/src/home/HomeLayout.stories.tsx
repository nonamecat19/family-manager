import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { HomeLayout } from "./index.tsx";

const meta = {
  title: "Home/HomeLayout",
  component: HomeLayout,
  args: { title: "Home", intro: "Connect and control your lights.", language: "en", onLanguage: fn(), children: null },
} satisfies Meta<typeof HomeLayout>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Intro: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByTestId("language-uk"));
    await expect(args.onLanguage).toHaveBeenCalledWith("uk");
  },
};
