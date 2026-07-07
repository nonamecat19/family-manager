import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { CommentSection, CommentsPanel, NoteDetailsPanel, type CommentView } from "./Comments.tsx";

const words = {
  w0: "In this note",
  w1: "Activity",
  w2: "Shared with",
  w3: "Share",
  w4: "Versions",
  w5: "Comments",
};

const comments: CommentView[] = [
  { id: "c1", author: "Olena Koval", authorLabel: "Olena", when: "5 min ago", body: "Book the 7:40 train.", resolved: false },
  { id: "c2", author: "Андрій", authorLabel: "Андрій", when: "вчора", body: "Квитки вже є.", resolved: true },
];

const labels = { add: "Add comment", placeholder: "Write a comment", resolve: "Resolve", resolved: "Resolved", cancel: "Cancel" };

const meta = {
  title: "Notes/Comments",
  component: CommentsPanel,
  subcomponents: { CommentSection, NoteDetailsPanel },
  args: {
    comments,
    labels,
    composer: { value: "Looks good", onChange: fn(), onSubmit: fn(), busy: false, failure: "The comment was not sent." },
    open: true,
    emptyTitle: "No comments yet",
    onOpen: fn(),
    onCancel: fn(),
    onResolve: fn(),
  },
  render: (args) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start" }}>
      <CommentsPanel {...args} />
      <NoteDetailsPanel
        outlineTitle={words.w0}
        outline={[{ id: "h1", text: "Packing", level: 1 }]}
        activityTitle={words.w1}
        activity={[{ id: "a1", actor: "Olena", text: "Olena ticked Tickets · 5 min" }]}
        activityEmpty="Nothing yet"
        sharedTitle={words.w2}
        people={[{ id: "family", name: "Whole family", role: "Can view", family: true }]}
        shareLabel={words.w3}
        onShare={fn()}
        versionsLabel={words.w4}
        onVersions={fn()}
      />
      <View style={{ width: 280, paddingHorizontal: 10 }}>
        <CommentSection title={words.w5} comments={[]} labels={labels} composer={{ value: "", onChange: fn(), onSubmit: fn(), busy: false }} onResolve={fn()} />
      </View>
    </View>
  ),
} satisfies Meta<typeof CommentsPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Panels: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Resolve" }));
    await expect(args.onResolve).toHaveBeenCalledWith("c1", true);
    await userEvent.click(canvas.getByRole("button", { name: /^Resolved\s*1$/ }));
    await expect(canvas.getByText("Квитки вже є.")).toBeVisible();
  },
};
