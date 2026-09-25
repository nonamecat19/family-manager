import type { StorybookConfig } from "@storybook/react-native";

const main: StorybookConfig = {
  stories: ["../../../packages/ui/src/**/*.stories.?(ts|tsx)"],
};

export default main;
