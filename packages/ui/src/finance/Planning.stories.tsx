import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import {
  InstallmentEditForm,
  InstallmentForm,
  InvestmentForm,
  PlanDetail,
  PlanRow,
  PlanSection,
  RecurringForm,
  ReminderForm,
  SubscriptionForm,
  TemplateForm,
} from "./planning.tsx";

const planSectionTitle = "Active";
const planSectionAction = { label: "All", onPress: fn() } as const;
const planRowTitle = "Internet";
const planRowSubtitle = "Every month";
const planRowIcon = "arrows-clockwise";
const planRowAmount = "$12.00";
const planRowNote = "Due now";
const planRowActions = [{ label: "Post", onPress: fn() }, { label: "Skip", onPress: fn() }] as const;
const planDetailFigures = [{ label: "Paid", value: "₴400 000" }, { label: "Left", value: "₴834 567,89" }, { label: "Total", value: "₴1 234 567,89" }] as const;
const planDetailAction = { label: "Pay extra", onPress: fn(), tone: "quiet" } as const;
const planDetailFooter = [{ label: "Cancel the plan", onPress: fn() }, { label: "Delete", onPress: fn(), tone: "danger" }] as const;
const installmentFormStrings = { name: "Name", total: "Total", months: "Months", monthly: "Monthly payment", purchasedOn: "Bought on", firstDueOn: "First payment", firstDueHint: "Usually a month after the purchase", account: "Account", save: "Save" } as const;
const investmentFormStrings = { name: "Name", kind: "Kind", hint: "Add contributions from the add screen.", currentValue: "Current value", save: "Save" } as const;
const investmentFormKinds = [{ id: "stocks", label: "Stocks" }, { id: "bonds", label: "Bonds" }, { id: "crypto", label: "Crypto" }] as const;
const subscriptionFormStrings = {
  name: "Name",
  amount: "Amount",
  frequency: "How often",
  nMonths: "Every 3 months",
  dayOfMonth: "Day of the month",
  dayOfMonthHint: "Shorter months use their last day.",
  nextDue: "Next payment",
  endOn: "Ends on",
  autoPost: "Record automatically",
  autoPostHint: "The payment is added on its day.",
  account: "Account",
  save: "Save",
} as const;
const subscriptionFormFrequencies = [{ id: "week", label: "Week" }, { id: "month", label: "Month" }, { id: "nmonth", label: "Every N months" }] as const;
const recurringFormStrings = { name: "Name", amount: "Amount", nextDue: "Next payment", account: "Account", category: "Category", autoPost: "Record automatically", autoPostHint: "Otherwise it waits for you.", save: "Save" } as const;
const recurringFormUnits = [{ id: "week", label: "Week" }, { id: "month", label: "Month" }, { id: "year", label: "Year" }] as const;
const reminderFormStrings = { title: "Title", save: "Save" } as const;
const reminderFormTitle = "Pay the nanny";
const reminderFormKinds = [{ id: "custom", label: "Custom" }, { id: "budget", label: "Budget" }] as const;
const templateFormStrings = { label: "Label", amount: "Amount", account: "Account", category: "Category", save: "Save", amountNote: "Logs ₴85 each time" } as const;
const templateFormLabel = "Coffee";
const templateFormKinds = [{ id: "expense", label: "Expenses" }, { id: "income", label: "Income" }] as const;

const meta = {
    title: "Finance/Planning",
    component: PlanRow,
    subcomponents: { PlanSection, PlanDetail, InstallmentForm, InstallmentEditForm, InvestmentForm, SubscriptionForm, RecurringForm, ReminderForm, TemplateForm },
    args: {
      title: "Laptop",
      subtitle: "4 of 12 · next on 5 Jan",
      icon: "credit-card",
      colorStep: 2,
      amount: "₴1 234 567,89",
      note: "₴8 400 a month",
      progress: 0.33,
      chevron: false,
      divider: true,
      testID: "installment-laptop",
      actions: undefined,
      onPress: fn(),
      onLongPress: fn(),
    },
  } satisfies Meta<typeof PlanRow>;

  export default meta;

  type Story = StoryObj<typeof meta>;

  export const Installments: Story = {
    render: function Render(args) {
      return (
        <Stack gap="lg">
          <PlanSection title={planSectionTitle} action={planSectionAction}>
            <PlanRow
              title={args.title}
              subtitle={args.subtitle}
              icon={args.icon}
              colorStep={args.colorStep}
              amount={args.amount}
              note={args.note}
              progress={args.progress}
              chevron={args.chevron}
              divider={args.divider}
              testID={args.testID}
              actions={args.actions}
              onPress={args.onPress}
              onLongPress={args.onLongPress}
            />
            <PlanRow title={planRowTitle} subtitle={planRowSubtitle} icon={planRowIcon} amount={planRowAmount} note={planRowNote} actions={planRowActions} divider={false} />
          </PlanSection>
          <PlanDetail
            figures={planDetailFigures}
            status="4 of 12 · next on 5 Jan"
            action={planDetailAction}
            footer={planDetailFooter}
            busy={false}
          >
            <InstallmentEditForm
              strings={{ name: "Name", monthly: "Monthly payment", nextDue: "Next payment", save: "Save" }}
              name="Laptop"
              onChangeName={fn()}
              monthly="8 400"
              onChangeMonthly={fn()}
              nextDue="2027-01-05"
              onChangeNextDue={fn()}
              error={null}
              busy={false}
              onSave={fn()}
            />
          </PlanDetail>
          <InstallmentForm
            strings={installmentFormStrings}
            name="Phone"
            onChangeName={fn()}
            total="24 000"
            onChangeTotal={fn()}
            currency="UAH"
            months="12"
            onChangeMonths={fn()}
            presets={[3, 6, 12, 24]}
            monthly=""
            onChangeMonthly={fn()}
            monthlyPlaceholder="2 000"
            purchasedOn="2026-12-10"
            onChangePurchasedOn={fn()}
            firstDueOn="2027-01-10"
            onChangeFirstDueOn={fn()}
            accountName="Family card"
            onPickAccount={fn()}
            error="Enter a name"
            busy={false}
            onSave={fn()}
          />
          <InvestmentForm
            strings={investmentFormStrings}
            name="Index fund"
            onChangeName={fn()}
            kinds={investmentFormKinds}
            kind="stocks"
            onKind={fn()}
            value={{ text: "12 000", onChange: fn(), currency: "USD" }}
            error={null}
            busy={false}
            onSave={fn()}
          />
        </Stack>
      );
    },
    play: async ({ args, canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByTestId("installment-laptop"));
      await expect(args.onPress).toHaveBeenCalled();
      await expect(canvas.getByRole("button", { name: "12" })).toHaveAttribute("aria-pressed", "true");
    },
};

export const Recurring: Story = {
  render: function Render() {
    return (
      <Stack gap="lg">
        <SubscriptionForm
          strings={subscriptionFormStrings}
          name="Streaming"
          onChangeName={fn()}
          amount="12,99"
          onChangeAmount={fn()}
          currency="EUR"
          frequencies={subscriptionFormFrequencies}
          frequency="nmonth"
          onFrequency={fn()}
          showMonths
          months="3"
          onChangeMonths={fn()}
          dayOfMonth="31"
          onChangeDayOfMonth={fn()}
          nextDue="2026-12-31"
          onChangeNextDue={fn()}
          endOn=""
          onChangeEndOn={fn()}
          endOnPlaceholder="2026-12-31"
          autoPost
          onAutoPost={fn()}
          accountName="Savings (private)"
          onPickAccount={fn()}
          error={null}
          busy={false}
          onSave={fn()}
        />
        <RecurringForm
          strings={recurringFormStrings}
          name="Rent"
          onChangeName={fn()}
          amount=""
          onChangeAmount={fn()}
          amountInvalid
          currency="PLN"
          units={recurringFormUnits}
          unit="month"
          onUnit={fn()}
          nextDue="2026-12-15"
          onChangeNextDue={fn()}
          nextDuePlaceholder="2026-09-05"
          accountName={undefined}
          onPickAccount={fn()}
          categoryName="Rent"
          onPickCategory={fn()}
          autoPost={false}
          onAutoPost={fn()}
          error="Enter an amount"
          busy={false}
          onSave={fn()}
        />
        <ReminderForm
          strings={reminderFormStrings}
          title={reminderFormTitle}
          onChangeTitle={fn()}
          kinds={reminderFormKinds}
          kind="custom"
          onKind={fn()}
          error={null}
          busy={false}
          onSave={fn()}
        />
        <TemplateForm
          strings={templateFormStrings}
          label={templateFormLabel}
          onChangeLabel={fn()}
          kinds={templateFormKinds}
          kind="expense"
          onKind={fn()}
          amount="85"
          onChangeAmount={fn()}
          amountInvalid={false}
          currency="UAH"
          accountName="Family card"
          onPickAccount={fn()}
          categoryName={undefined}
          onPickCategory={fn()}
          error={null}
          busy
          onSave={fn()}
        />
      </Stack>
    );
  },
};
