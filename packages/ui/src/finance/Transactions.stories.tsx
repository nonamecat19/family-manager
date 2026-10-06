import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { ChipGroup, FilterForm } from "./FilterForm.tsx";
import { IconBubble } from "./IconBubble.tsx";
import { TransactionDay, TransactionRow } from "./TransactionRow.tsx";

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
          <TransactionRow title="Groceries at Silpo, weekly shop for the whole family" meta="Private card · Food" amount="$12,000.00" icon="fork-knife" colorStep={0} memberName="Taras" memberIndex={1} />
          <TransactionRow title="Salary" meta="Shared · Income" amount="+€980.50" icon="trend-up" colorStep={2} memberName="Olena" income divider={false} />
        </TransactionDay>
        <FilterForm
          groups={[
            { key: "members", title: "Members", options: [{ id: "olena", label: "Olena" }, { id: "taras", label: "Taras" }], selected: ["olena"], onToggle: fn() },
            { key: "accounts", title: "Accounts", options: [{ id: "card", label: "Family card" }, { id: "cash", label: "Cash (private)" }], selected: [], onToggle: fn() },
          ]}
          clearLabel="All"
          doneLabel="Done"
          onClear={fn()}
          onDone={fn()}
        />
        <ChipGroup title="Groups" options={[{ id: "home", label: "Home" }]} selected={["home"]} onToggle={fn()} />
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
        <TransactionRow title="Зарплата" meta="Особиста картка · Дохід" amount="+45 000 zł" icon="trend-up" memberName="Тарас" memberIndex={1} income divider={false} />
      </TransactionDay>
    );
  },
};
