import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { CapturedRow, ConfirmForm, SuggestionRow } from "./capture.tsx";

const capturedRowDeleteLabel = "Delete notification";
const capturedRowMerchant = "Privat24";
const capturedRowPurged = { label: "Text removed", parser: "privat24", card: "*9876" } as const;
const capturedRowDeleteLabel2 = "Delete notification";
const confirmFormStrings = {
  debit: "Spent",
  credit: "Received",
  merchant: "Merchant",
  merchantPlaceholder: "Unknown merchant",
  date: "Date (YYYY-MM-DD)",
  account: "Account",
  category: "Category",
  none: "Not chosen",
  confirm: "Confirm",
  confirming: "Confirming…",
} as const;

const meta = {
    title: "Finance/Capture",
    component: SuggestionRow,
    subcomponents: { CapturedRow, ConfirmForm },
    args: {
      merchant: "Silpo",
      detail: "Debit · *4321",
      amount: "−₴1 234 567,89",
      date: "10 Dec 2026",
      duplicate: { label: "Possible duplicate", body: "A transaction with this amount was saved yesterday." },
      busy: false,
      confirmLabel: "Confirm",
      dismissLabel: "Dismiss",
      testID: "capture-suggestion-1",
      onConfirm: fn(),
      onDismiss: fn(),
    },
  } satisfies Meta<typeof SuggestionRow>;

  export default meta;

  type Story = StoryObj<typeof meta>;

  export const Capture: Story = {
    render: function Render(args) {
      return (
        <Stack gap="md">
          <SuggestionRow
            merchant={args.merchant}
            detail={args.detail}
            amount={args.amount}
            date={args.date}
            duplicate={args.duplicate}
            busy={args.busy}
            confirmLabel={args.confirmLabel}
            dismissLabel={args.dismissLabel}
            testID={args.testID}
            onConfirm={args.onConfirm}
            onDismiss={args.onDismiss}
          />
          <CapturedRow
            merchant="Monobank"
            text="Card *4321: payment $12.00 at an online shop with a very long name that wraps"
            amount="−$12.00"
            date="9 Dec 2026, 18:40"
            deleteLabel={capturedRowDeleteLabel}
            deleting={false}
            onDelete={fn()}
            testID="captured-row-1"
            deleteTestID="captured-delete-1"
          />
          <CapturedRow merchant={capturedRowMerchant} purged={capturedRowPurged} deleteLabel={capturedRowDeleteLabel2} onDelete={fn()} />
          <ConfirmForm
            strings={confirmFormStrings}
            direction="debit"
            onDirection={fn()}
            currency="EUR"
            amount="980,50"
            onChangeAmount={fn()}
            merchant="Silpo"
            onChangeMerchant={fn()}
            date="2026-12-10"
            onChangeDate={fn()}
            account="Family card"
            onPickAccount={fn()}
            category={undefined}
            onPickCategory={fn()}
            cardHint="*4321"
            busy={false}
            canConfirm={false}
            onConfirm={fn()}
          />
        </Stack>
      );
    },
    play: async ({ args, canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getAllByRole("button", { name: "Confirm" })[0]!);
      await expect(args.onConfirm).toHaveBeenCalled();
      await expect(canvas.getAllByRole("button", { name: "Confirm" }).at(-1)).toHaveAttribute("aria-disabled", "true");
    },
};
