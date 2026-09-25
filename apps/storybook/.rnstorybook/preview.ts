import type { Preview } from "@storybook/react-native";

import { withStoryProvider } from "../providers/StoryProvider.tsx";

const preview: Preview = {
  decorators: [withStoryProvider],
};

export default preview;
