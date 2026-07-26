import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { ChipGroup, FilterForm } from "./FilterForm.tsx";
import { IconBubble } from "./IconBubble.tsx";
import { TransactionDay, TransactionRow } from "./TransactionRow.tsx";

const transactionRowTitle = "Groceries at Silpo, weekly shop for the whole family";
const transactionRowMeta = "Private card · Food";
const transactionRowAmount = "$12,000.00";
const transactionRowIcon = "fork-knife";
const transactionRowMemberName = "Taras";
const transactionRowTitle2 = "Salary";
const transactionRowMeta2 = "Shared · Income";
const transactionRowAmount2 = "+€980.50";
const transactionRowIcon2 = "trend-up";
const transactionRowMemberName2 = "Olena";
const filterFormGroups = [
  { key: "members", title: "Members", options: [{ id: "olena", label: "Olena" }, { id: "taras", label: "Taras" }], selected: ["olena"], onToggle: fn() },
  { key: "accounts", title: "Accounts", options: [{ id: "card", label: "Family card" }, { id: "cash", label: "Cash (private)" }], selected: [], onToggle: fn() },
] as const;
const filterFormClearLabel = "All";
const filterFormDoneLabel = "Done";
const chipGroupTitle = "Groups";
const chipGroupOptions = [{ id: "home", label: "Home" }] as const;
const chipGroupSelected = ["home"] as const;
const transactionRowTitle3 = "Зарплата";
const transactionRowMeta3 = "Особиста картка · Дохід";
const transactionRowAmount3 = "+45 000 zł";
const transactionRowIcon3 = "trend-up";
const transactionRowMemberName3 = "Тарас";

const meta = {
    title: "Finance/Transactions",
    component: TransactionRow,
    subcomponents: { TransactionDay, FilterForm, ChipGroup, IconBubble },
    args: {
      title: "Rent",
      meta: "Family card · Home",
      amount: "₴1 234 567,89",
      icon: "house-line",
      colorStep: 1,
      memberName: "Olena",
      memberIndex: 0,
      income: false,
      badge: "Template",
      deleteHint: "Hold, or press Delete, to delete",
      divider: true,
      testID: "transaction-rent",
      onPress: fn(),
      onDelete: fn(),
    },
  } satisfies Meta<typeof TransactionRow>;

  export default meta;

  type Story = StoryObj<typeof meta>;

  export const Feed: Story = {
    render: function Render(args) {
      return (
        <Stack gap="lg">
          <TransactionDay heading="Today, 10 Dec · ₴1 235 467,89" testID="day-today">
            <TransactionRow
              title={args.title}
              meta={args.meta}
              amount={args.amount}
              icon={args.icon}
              colorStep={args.colorStep}
              memberName={args.memberName}
              memberIndex={args.memberIndex}
              income={args.income}
              badge={args.badge}
              divider={args.divider}
              testID={args.testID}
              onPress={args.onPress}
              onDelete={args.onDelete}
              deleteHint={args.deleteHint}
            />
            <TransactionRow title={transactionRowTitle} meta={transactionRowMeta} amount={transactionRowAmount} icon={transactionRowIcon} colorStep={0} memberName={transactionRowMemberName} memberIndex={1} />
            <TransactionRow title={transactionRowTitle2} meta={transactionRowMeta2} amount={transactionRowAmount2} icon={transactionRowIcon2} colorStep={2} memberName={transactionRowMemberName2} income divider={false} />
          </TransactionDay>
          <FilterForm
            groups={filterFormGroups}
            clearLabel={filterFormClearLabel}
            doneLabel={filterFormDoneLabel}
            onClear={fn()}
            onDone={fn()}
          />
          <ChipGroup title={chipGroupTitle} options={chipGroupOptions} selected={chipGroupSelected} onToggle={fn()} />
          <IconBubble icon="lock-simple" colorStep={3} size={32} quiet />
        </Stack>
      );
    },
    play: async ({ args, canvasElement }) => {
      const canvas = within(canvasElement);
      const row = canvas.getByTestId("transaction-rent");
      await userEvent.click(row);
      await expect(args.onPress).toHaveBeenCalled();
      row.focus();
      await userEvent.keyboard("{Delete}");
      await expect(args.onDelete).toHaveBeenCalled();
    },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: { title: "Оренда", meta: "Спільна картка · Дім", amount: "−98 765,43 ₴", badge: "Шаблон", income: false },
  render: function Render(args) {
    return (
      <TransactionDay heading="Сьогодні, 10 грудня · 98 765,43 ₴">
        <TransactionRow title={args.title} meta={args.meta} amount={args.amount} icon={args.icon} memberName="Олена" badge={args.badge} />
        <TransactionRow title={transactionRowTitle3} meta={transactionRowMeta3} amount={transactionRowAmount3} icon={transactionRowIcon3} memberName={transactionRowMemberName3} memberIndex={1} income divider={false} />
      </TransactionDay>
    );
  },
};
