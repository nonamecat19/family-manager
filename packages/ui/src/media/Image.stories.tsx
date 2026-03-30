import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useMemo } from "react";
import { View } from "react-native";
import { expect, waitFor, within } from "storybook/test";

import { useTheme } from "../theme.tsx";
import { Image, type ImageProps } from "./Image.tsx";

const words = {
  alt: "Borscht in a clay bowl",
  title: "Borscht",
};

const BROKEN = "data:image/png;base64,AAAA";

function painted(colors: readonly string[]): string {
  const canvas = document.createElement("canvas");
  canvas.width = 120;
  canvas.height = 90;
  const context = canvas.getContext("2d");
  if (!context) return "";
  colors.forEach((color, index) => {
    context.fillStyle = color;
    context.fillRect(0, (index * canvas.height) / colors.length, canvas.width, canvas.height / colors.length + 1);
  });
  return canvas.toDataURL("image/png");
}

function Painted(props: Omit<ImageProps, "uri">) {
  const t = useTheme();
  const uri = useMemo(() => painted([t.accent[300], t.accent.DEFAULT, t.accent2.DEFAULT]), [t]);
  return <Image {...props} uri={uri} />;
}

const meta = {
  title: "Media/Image",
  component: Image,
  args: { uri: null, alt: words.alt, width: 220, aspectRatio: 4 / 3, radius: "md", fit: "cover", fallback: words.title, testID: "image" },
  argTypes: {
    radius: { control: "inline-radio", options: ["none", "sm", "md", "lg", "full"] },
    fit: { control: "inline-radio", options: ["cover", "contain"] },
  },
} satisfies Meta<typeof Image>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  render: (args) => <Painted {...args} />,
  play: async ({ canvasElement }) => {
    const image = within(canvasElement).getByTestId("image");
    await waitFor(() => expect(image).not.toHaveAttribute("aria-busy"));
    await expect(image).toHaveAccessibleName(words.alt);
  },
};

export const PlaceholderWithInitial: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("img", { name: words.alt })).toBeInTheDocument();
    await expect(canvas.getByText("B")).toBeInTheDocument();
  },
};

export const PlaceholderWithIcon: Story = {
  args: { fallback: undefined, radius: "full", width: 96, aspectRatio: 1 },
};

export const Failed: Story = {
  args: { uri: BROKEN },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByTestId("image")).toHaveAccessibleName(`${words.alt}: Image did not load`));
    await expect(canvas.getByText("Image did not load")).toBeVisible();
  },
};

export const Decorative: Story = {
  args: { alt: "", fallback: undefined, width: 120 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("img")).toBeNull();
  },
};

export const Sizes: Story = {
  render: (args) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
      <Painted {...args} width={64} aspectRatio={1} radius="full" />
      <Painted {...args} width={140} aspectRatio={1} radius="sm" fit="contain" />
      <View style={{ width: 260 }}>
        <Painted {...args} width={undefined} aspectRatio={16 / 9} radius="lg" />
      </View>
    </View>
  ),
};
