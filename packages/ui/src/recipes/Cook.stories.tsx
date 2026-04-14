import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { expect, fn, userEvent, within } from "storybook/test";

import { CookMode, StepTimer } from "./Cook.tsx";

const strings = {
  close: "Leave cook mode",
  previous: "Previous step",
  next: "Next step",
  nextLabel: "Next step",
};

const words = {
  progress: "Step 2 of 4",
  instruction: "Simmer the beetroot with the stock until soft.",
  start: "Start the timer",
  tapToStart: "Tap to start",
  done: "Time's up",
  reset: "Reset the timer",
};

const meta = {
  title: "Recipes/Cook",
  component: CookMode,
  subcomponents: { StepTimer },
  decorators: [
    (Story) => (
      <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: 0, left: 0 }}>
        <Story />
      </SafeAreaInsetsContext.Provider>
    ),
  ],
  args: {
    progress: words.progress,
    total: 4,
    index: 1,
    instruction: words.instruction,
    strings,
    onClose: fn(),
    onPrevious: fn(),
    onNext: fn(),
    testID: "cook",
  },
} satisfies Meta<typeof CookMode>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Running: Story = {
  render: (args) => (
    <CookMode
      {...args}
      timer={<StepTimer time="12:00" hint={words.tapToStart} done={false} label={words.start} onPress={fn()} testID="timer" />}
    />
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: strings.previous }));
    await expect(args.onPrevious).toHaveBeenCalledOnce();
    await expect(canvas.getByTestId("timer")).toHaveAccessibleName(`12:00, ${words.tapToStart}, ${words.start}`);
  },
};

export const FirstStepTimeUp: Story = {
  args: { index: 0, progress: "Step 1 of 4" },
  render: (args) => <CookMode {...args} timer={<StepTimer time={words.done} done label={words.reset} onPress={fn()} />} />,
};
