import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Chip } from "../actions/Chip.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { expectFocusRing, expectTarget } from "../actions/expectTarget.ts";
import { Icon } from "../icons.tsx";
import { Avatar } from "./Avatar.tsx";
import { Card } from "./Card.tsx";
import { ListHeader } from "./ListHeader.tsx";
import { ListRow } from "./ListRow.tsx";

const words = {
  title: "Groceries",
  subtitle: "Card ending 4417",
  meta: "₴1,240.00",
  member: "Olena Koval",
  role: "Owner",
  more: "More for Olena Koval",
  notes: "All notes",
  sort: "Last edited",
  cards: "Cards",
};

const meta = {
  title: "Data/ListRow",
  component: ListRow,
  subcomponents: { ListHeader },
  args: {
    title: words.title,
    subtitle: words.subtitle,
    meta: words.meta,
    chevron: true,
    divider: false,
    selected: false,
    disabled: false,
    label: undefined,
    leading: <Icon name="cart" size={20} />,
    trailing: undefined,
    onPress: fn(),
    onLongPress: undefined,
    testID: "row",
  },
  decorators: [
    (Story) => (
      <Card>
        <Story />
      </Card>
    ),
  ],
} satisfies Meta<typeof ListRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Pressable: Story = {
  play: async ({ args, canvasElement }) => {
    const row = within(canvasElement).getByTestId("row");
    await expect(row).toHaveAccessibleName(`${words.title} ${words.subtitle} ${words.meta}`);
    await expectTarget(row);
    await userEvent.tab();
    await expectFocusRing(row);
    await userEvent.keyboard("{Enter}");
    await expect(args.onPress).toHaveBeenCalledOnce();
    await userEvent.click(row);
    await expect(args.onPress).toHaveBeenCalledTimes(2);
  },
};

export const Selected: Story = {
  args: { selected: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("row")).toHaveAttribute("aria-pressed", "true");
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ args, canvasElement }) => {
    const row = within(canvasElement).getByTestId("row");
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(row, { pointerEventsCheck: 0 });
    await expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const Static: Story = {
  args: { onPress: undefined, chevron: false, subtitle: undefined, divider: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button")).toBeNull();
  },
};

export const WithTrailingAction: Story = {
  args: {
    title: words.member,
    subtitle: words.role,
    meta: undefined,
    chevron: false,
    leading: <Avatar name={words.member} />,
    trailing: <IconButton icon="pencil" label={words.more} onPress={fn()} />,
    onLongPress: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByTestId("row");
    const action = canvas.getByRole("button", { name: words.more });
    await expect(row.contains(action)).toBe(false);
  },
};

export const Header: Story = {
  decorators: [(Story) => <Story />],
  render: () => (
    <ListHeader
      title={words.notes}
      count={42}
      testID="header"
      actions={
        <>
          <Chip label={words.sort} onPress={fn()} active tone="accent2" />
          <Chip label={words.cards} onPress={fn()} active tone="accent2" />
        </>
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const header = within(canvasElement).getByTestId("header");
    await expect(within(header).getByRole("heading", { name: words.notes })).toBeVisible();
    await expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
  },
};
