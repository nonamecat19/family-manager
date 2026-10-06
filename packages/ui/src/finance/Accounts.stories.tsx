import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { AccountChips, AccountForm, TransferForm } from "./AccountForm.tsx";
import { AccountRow } from "./AccountRow.tsx";
import { AmountChip } from "./AmountChip.tsx";

const accounts = [
  { id: "card", name: "Family card", balance: "₴1 234 567,89" },
  { id: "usd", name: "Savings", balance: "$12,000.00" },
  { id: "cash", name: "Cash in the drawer", balance: "−€80.00" },
];

const meta = {
  title: "Finance/Accounts",
  component: AccountRow,
  subcomponents: { AccountForm, TransferForm, AccountChips, AmountChip },
  args: {
    name: "Family card",
    icon: "credit-card",
    colorStep: 2,
    balance: "₴1 234 567,89",
    negative: false,
    subtitle: undefined,
    variant: "shared",
    testID: "account-card",
    onPress: fn(),
  },
} satisfies Meta<typeof AccountRow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Accounts: Story = {
  render: function Render(args) {
    return (
      <Stack gap="md">
        <AccountRow
          name={args.name}
          icon={args.icon}
          colorStep={args.colorStep}
          balance={args.balance}
          negative={args.negative}
          subtitle={args.subtitle}
          variant={args.variant}
          testID={args.testID}
          onPress={args.onPress}
        />
        <AccountRow name="Pocket money" icon="piggy-bank" balance="−€80.00" negative subtitle="Not in the family total" variant="private" />
        <AccountRow name="Taras's private accounts" subtitle="2 accounts" variant="hidden" />
        <AccountForm
          strings={{ name: "Account name", visibleToAll: "Visible to everyone", privateHint: "Not in the family total", save: "Save", cancel: "Cancel" }}
          name="Pocket money"
          onChangeName={fn()}
          shared={false}
          onChangeShared={fn()}
          error={null}
          canSave
          onSave={fn()}
          onCancel={fn()}
        />
        <TransferForm
          strings={{ from: "From", to: "To", amount: "Amount", save: "Save", cancel: "Cancel" }}
          sources={accounts}
          targets={accounts.slice(0, 2)}
          fromId="cash"
          toId="card"
          onFrom={fn()}
          onTo={fn()}
          amount="120"
          onChangeAmount={fn()}
          error="Not enough money in the account"
          canSave={false}
          onSave={fn()}
          onCancel={fn()}
        />
        <AccountChips label="Account" accounts={accounts} selectedId="usd" onSelect={fn()} />
        <AmountChip label="Coffee" amount="₴85" icon="fork-knife" selected={false} dashed={false} onPress={fn()} onLongPress={fn()} testID="chip-coffee" />
      </Stack>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId("account-card"));
    await expect(args.onPress).toHaveBeenCalled();
    await expect(canvas.getAllByRole("button", { name: /^Savings/ }).at(-1)).toHaveAttribute("aria-pressed", "true");
  },
};
