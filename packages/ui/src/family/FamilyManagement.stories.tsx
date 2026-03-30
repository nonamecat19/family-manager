import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { FamilyInvitationsCard, FamilyMembersCard, FamilyNameCard, LeaveFamilyCard } from "./FamilyManagement.tsx";
import type { FamilyInvitationView, FamilyMemberView } from "./types.ts";

const nameStrings = { heading: "Family name", rename: "Rename", save: "Save", cancel: "Cancel", nameLabel: "Name", required: "Enter a name" };
const memberStrings = { heading: "Members", you: "(you)", admin: "Admin", remove: "Remove", empty: "Nobody else has joined yet." };
const inviteStrings = { heading: "Invitations", revoke: "Revoke", empty: "No open invitations.", expired: "Expired" };
const leaveStrings = {
  heading: "Leave the family",
  body: "You will lose access to shared budgets, notes and recipes.",
  leave: "Leave",
  confirm: "Leave now",
  cancel: "Stay",
  lastAdmin: "You are the only admin. Make someone else an admin before you leave.",
  error: "Could not leave the family. Try again.",
};

const members: FamilyMemberView[] = [
  { userId: "u1", displayName: "Olena Koval", email: "olena@example.com", role: "admin", isSelf: true },
  { userId: "u2", displayName: "Taras Koval", email: "taras@example.com", role: "member", isSelf: false },
  { userId: "u3", displayName: "", email: "babusia@example.com", role: "member", isSelf: false },
];

const invitations: FamilyInvitationView[] = [
  { id: "i1", email: "sofia@example.com", pending: true, expiresLabel: "Expires on 14 December" },
  { id: "i2", email: "ivan@example.com", pending: false },
];

const meta = {
  title: "Family/FamilyManagement",
  component: FamilyNameCard,
  subcomponents: { FamilyMembersCard, FamilyInvitationsCard, LeaveFamilyCard },
  args: { name: "Koval family", isAdmin: true, strings: nameStrings, onRename: fn(async () => undefined), error: null, busy: false },
} satisfies Meta<typeof FamilyNameCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Name: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: nameStrings.rename }));
    const field = canvas.getByLabelText(nameStrings.nameLabel);
    await userEvent.clear(field);
    await userEvent.click(canvas.getByRole("button", { name: nameStrings.save }));
    await expect(canvas.getByText(nameStrings.required)).toBeVisible();
    await userEvent.type(field, "Kovalenko family");
    await userEvent.click(canvas.getByRole("button", { name: nameStrings.save }));
    await expect(args.onRename).toHaveBeenCalledWith("Kovalenko family");
  },
};

export const NameForAMember: Story = {
  args: { isAdmin: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button", { name: nameStrings.rename })).toBeNull();
  },
};

export const Members: Story = {
  render: () => <FamilyMembersCard members={members} isAdmin strings={memberStrings} onRemove={fn()} removingUserId="u3" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole("button", { name: memberStrings.remove })).toHaveLength(2);
    await expect(canvas.getByText("Olena Koval (you)")).toBeVisible();
  },
};

export const NoOtherMembers: Story = {
  render: () => <FamilyMembersCard members={[]} isAdmin={false} strings={memberStrings} onRemove={fn()} />,
};

export const Invitations: Story = {
  render: () => <FamilyInvitationsCard invitations={invitations} strings={inviteStrings} onRevoke={fn()} revokingId={null} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: inviteStrings.revoke })).toBeEnabled();
    await expect(canvas.getByText(inviteStrings.expired)).toBeVisible();
  },
};

export const Leave: Story = {
  render: () => <LeaveFamilyCard strings={leaveStrings} canLeave onLeave={fn()} busy={false} error={leaveStrings.error} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: leaveStrings.leave }));
    await expect(canvas.getByRole("button", { name: leaveStrings.confirm })).toBeVisible();
  },
};

export const LastAdminCannotLeave: Story = {
  render: () => <LeaveFamilyCard strings={leaveStrings} canLeave={false} onLeave={fn()} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: leaveStrings.leave })).toHaveAttribute("aria-disabled", "true");
  },
};
