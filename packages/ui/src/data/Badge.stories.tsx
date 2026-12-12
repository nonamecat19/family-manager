import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { Inline } from "../layout/Box.tsx";
import { tintFor } from "../tokens.ts";
import { Avatar } from "./Avatar.tsx";
import { Badge } from "./Badge.tsx";

const words = {
  owner: "Owner",
  invited: "Invited",
  overdue: "Overdue",
  olena: "Olena Koval",
  taras: "Taras",
  empty: "",
};

const meta = {
  title: "Data/Badge",
  component: Badge,
  subcomponents: { Avatar },
  args: { label: words.owner, tone: "neutral" },
  argTypes: { tone: { control: "inline-radio", options: ["neutral", "accent", "danger"] } },
  decorators: [
    (Story) => (
      <Inline gap="sm">
        <Story />
      </Inline>
    ),
  ],
} satisfies Meta<typeof Badge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};

export const Tones: Story = {
  render: () => (
    <>
      <Badge label={words.owner} tone="accent" />
      <Badge label={words.invited} />
      <Badge label={words.overdue} tone="danger" />
    </>
  ),
};

export const Avatars: Story = {
  render: () => (
    <>
      <Avatar name={words.olena} />
      <Avatar name={words.taras} size={44} />
      <Avatar name={words.empty} index={2} />
      <Avatar initial="Б" tint={tintFor("Борщ")} />
    </>
  ),
};
