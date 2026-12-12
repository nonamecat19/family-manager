import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { InlineAction } from "../actions/deprecated.tsx";
import { expectTarget } from "../actions/expectTarget.ts";
import { Text } from "../text/Text.tsx";
import { Avatar } from "./Avatar.tsx";
import { Badge } from "./Badge.tsx";
import { Card, CardHeader } from "./Card.tsx";
import { Row } from "./deprecated.tsx";

const words = {
  heading: "Members",
  invite: "Invite",
  member: "Olena Koval",
  role: "Owner",
  title: "Weekend in Lviv",
  body: "Train tickets, a flat near the square and a long list of cafés.",
};

const meta = {
  title: "Data/Card",
  component: Card,
  subcomponents: { CardHeader, Row },
  args: { padding: "lg", gap: "sm", selected: false, label: undefined, testID: "card", children: null },
} satisfies Meta<typeof Card>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Plain: Story = {
  render: (args) => (
    <Card {...args}>
      <Text variant="title">{words.title}</Text>
      <Text variant="small" tone="muted">
        {words.body}
      </Text>
    </Card>
  ),
};

export const WithHeaderAndRows: Story = {
  args: { padding: "none" },
  render: (args) => (
    <Card {...args}>
      <CardHeader title={words.heading} action={<InlineAction label={words.invite} onPress={fn()} />} />
      <Row>
        <Avatar name={words.member} />
        <Text variant="title">{words.member}</Text>
        <Badge label={words.role} tone="accent" />
      </Row>
    </Card>
  ),
};

export const Pressable: Story = {
  args: { onPress: fn() },
  render: (args) => (
    <Card {...args}>
      <Text variant="title">{words.title}</Text>
      <Text variant="small" tone="muted">
        {words.body}
      </Text>
    </Card>
  ),
  play: async ({ args, canvasElement }) => {
    const card = within(canvasElement).getByTestId("card");
    await expect(card).toHaveAccessibleName(new RegExp(`^${words.title}\\s*${words.body}$`));
    await expectTarget(card);
    await userEvent.click(card);
    await expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const Selected: Story = {
  ...Pressable,
  args: { onPress: fn(), selected: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("card")).toHaveAttribute("aria-pressed", "true");
  },
};
