import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect } from "storybook/test";

import { CheckIcon, ClockIcon, HeartIcon, Icon, ICON_NAMES, SearchIcon, StarIcon } from "./icons.tsx";
import { Inline, Stack } from "./layout/Box.tsx";
import { useTheme } from "./theme.tsx";

const meta = {
  title: "Components/Icon",
  component: Icon,
  subcomponents: { SearchIcon, ClockIcon, StarIcon, HeartIcon, CheckIcon },
  args: { name: "heart", size: 22, weight: "regular" },
  tags: ["visual-only-light", "visual-only-phone"],
} satisfies Meta<typeof Icon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Gallery: Story = {
  render: function Gallery(args) {
    const t = useTheme();
    return (
      <Stack gap="md">
        <Inline gap="sm" wrap>
          {ICON_NAMES.map((name) => (
            <Icon key={name} name={name} size={args.size} weight={args.weight} />
          ))}
        </Inline>
        <Inline gap="sm" testID="weights">
          <Icon name={args.name} size={28} />
          <Icon name={args.name} size={28} weight="fill" color={t.accent[700]} />
          <Icon name={args.name} size={28} width={1.5} color={t.muted} />
        </Inline>
        <Inline gap="sm" testID="special">
          <SearchIcon size={19} color={t.muted} />
          <ClockIcon size={15} color={t.muted} />
          <StarIcon size={15} filled color={t.accent[700]} />
          <StarIcon size={15} filled={false} />
          <HeartIcon size={19} filled color={t.accent[700]} />
          <CheckIcon size={15} color={t.text} />
        </Inline>
      </Stack>
    );
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll("svg").length).toBe(ICON_NAMES.length + 9);
  },
};
