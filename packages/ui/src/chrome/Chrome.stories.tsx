import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { IconButton } from "../actions/IconButton.tsx";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { Text } from "../text/Text.tsx";
import { BootSplash } from "./BootSplash.tsx";
import { ErrorText } from "./ErrorText.tsx";
import { GateMessage } from "./GateMessage.tsx";
import { ScreenHeader } from "./ScreenHeader.tsx";
import { ScrollBody } from "./ScrollBody.tsx";

const words = {
  title: "Connected accounts",
  kicker: "Settings",
  back: "Back",
  search: "Search",
  gateTitle: "No family yet",
  gateBody: "Create a family or ask for an invitation to see shared budgets.",
  reference: "Reference: 7f3a-91c2",
  gateAction: "Create a family",
  splash: "Commonplace",
  splashLabel: "Opening your notes",
  error: "Could not unlink the account. Try again.",
  crash: "Something broke while drawing this screen.",
  retry: "Reload",
  body: "Accounts you can sign in with.",
};

function Broken(): never {
  throw new Error("story crash");
}

const meta = {
  title: "Chrome/Chrome",
  component: ScreenHeader,
  subcomponents: { GateMessage, BootSplash, ErrorText, ScrollBody, ErrorBoundary },
  args: { title: words.title, onBack: fn(), backLabel: words.back, size: 28, kicker: words.kicker, actions: undefined, testID: "header" },
} satisfies Meta<typeof ScreenHeader>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Header: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: words.back }));
    await expect(args.onBack).toHaveBeenCalledOnce();
    await expect(canvas.getByText(words.title)).toBeVisible();
  },
};

export const HeaderWithActions: Story = {
  args: { kicker: undefined, onBack: undefined, size: 22, actions: <IconButton icon="magnifying-glass" label={words.search} onPress={fn()} /> },
};

export const InAScrollBody: Story = {
  render: (args) => (
    <View style={{ height: 320 }}>
      <ScrollBody testID="body">
        <ScreenHeader {...args} />
        <ErrorText testID="error">{words.error}</ErrorText>
        <Text variant="small" tone="muted">
          {words.body}
        </Text>
      </ScrollBody>
    </View>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(words.error);
  },
};

export const Gate: Story = {
  render: () => (
    <View style={{ height: 420 }}>
      <GateMessage title={words.gateTitle} body={words.gateBody} reference={words.reference} actionTitle={words.gateAction} onAction={fn()} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("gate-action")).toHaveAccessibleName(words.gateAction);
  },
};

export const Splash: Story = {
  render: () => (
    <View style={{ height: 320 }}>
      <BootSplash title={words.splash} label={words.splashLabel} testID="splash" />
    </View>
  ),
};

export const CrashScreen: Story = {
  render: () => (
    <View style={{ height: 320 }}>
      <ErrorBoundary message={words.crash} retryLabel={words.retry} onError={fn()} fallback={undefined}>
        <Broken />
      </ErrorBoundary>
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(words.crash)).toBeVisible();
    await expect(canvas.getByRole("button", { name: words.retry })).toBeInTheDocument();
  },
};
