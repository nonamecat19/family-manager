import { view } from "./storybook.requires";

const memory = new Map<string, string>();

const StorybookUIRoot = view.getStorybookUI({
  enableWebsockets: false,
  shouldPersistSelection: false,
  storage: {
    getItem: async (key: string) => memory.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      memory.set(key, value);
    },
  },
});

export default StorybookUIRoot;
