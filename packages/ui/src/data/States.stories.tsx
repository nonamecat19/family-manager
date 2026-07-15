import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { Card } from "./Card.tsx";
import { Skeleton } from "./Skeleton.tsx";
import { Loading } from "./Loading.tsx";
import { EmptyState, ErrorState } from "./States.tsx";

const words = {
  emptyTitle: "No recipes yet",
  emptyBody: "Add the first recipe and the whole family will see it.",
  add: "Add a recipe",
  errorTitle: "Could not load your recipes",
  errorBody: "Check your connection and try again.",
  reference: "Reference 7f3a9c21e4b0",
  loading: "Loading recipes",
};

const meta = {
  title: "Data/States",
  component: EmptyState,
  subcomponents: { ErrorState, Loading, Skeleton },
  args: {
    title: words.emptyTitle,
    body: words.emptyBody,
    icon: "book",
    action: { label: words.add, onPress: fn() },
    testID: "empty",
  },
} satisfies Meta<typeof EmptyState>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: words.add }));
    await expect(args.action?.onPress).toHaveBeenCalledOnce();
  },
};

export const EmptyWithoutAction: Story = { args: { action: undefined, icon: undefined } };

export const Failed: Story = {
  render: () => (
    <ErrorState title={words.errorTitle} body={words.errorBody} reference={words.reference} onRetry={fn()} testID="error" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(words.errorTitle);
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeVisible();
  },
};

export const FailedWithCustomRetry: Story = {
  render: () => <ErrorState title={words.errorTitle} onRetry={fn()} retryLabel={words.add} />,
};

export const LoadingScreen: Story = {
  render: () => (
    <View style={{ height: 200 }}>
      <Loading label={words.loading} />
    </View>
  ),
};

export const Skeletons: Story = {
  render: () => (
    <Card>
      <Skeleton avatar lines={2} testID="skeleton" />
      <Skeleton lines={3} label={words.loading} />
      <Skeleton />
    </Card>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("progressbar", { name: words.loading })).toBeInTheDocument();
    await expect(canvas.getByTestId("skeleton")).toHaveAttribute("aria-busy", "true");
  },
};
