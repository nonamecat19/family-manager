import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { AmountRow } from "./AmountRow.tsx";
import { DateStrip } from "./DateStrip.tsx";
import { OptionList } from "./OptionList.tsx";
import { TemplateStrip } from "./TemplateStrip.tsx";

const templateStripTitle = "Templates";
const templateStripTemplates = [
  { id: "coffee", label: "Coffee", amount: "₴85", icon: "fork-knife" },
  { id: "rent", label: "Rent", amount: "$1,200", icon: "house-line" },
  { id: "bus", label: "Bus", amount: "zł 4,60", icon: "car-profile" },
] as const;
const templateStripNewLabel = "New template";
const templateStripHint = "Tap to log at once, hold to fill the form.";
const dateStripCalendarLabel = "Date";
const optionListSections = [
  { key: "shared", title: "Shared", options: [{ id: "card", label: "Family card", icon: "credit-card", colorStep: 2 }] },
  { key: "private", title: "Only mine", options: [{ id: "cash", label: "Pocket money (private)", icon: "piggy-bank", colorStep: 4 }] },
  { key: "people", options: [{ id: "olena", label: "Olena", avatar: { name: "Olena", index: 0 } }] },
] as const;

const meta = {
    title: "Finance/Entry",
    component: AmountRow,
    subcomponents: { DateStrip, TemplateStrip, OptionList },
    args: {
      label: "Amount",
      value: "1234567,89",
      currency: "UAH",
      invalid: false,
      testID: "amount",
      onChangeValue: fn(),
    },
  } satisfies Meta<typeof AmountRow>;

  export default meta;

  type Story = StoryObj<typeof meta>;

  export const Entry: Story = {
    render: function Render(args) {
      return (
        <Stack gap="lg">
          <AmountRow label={args.label} value={args.value} currency={args.currency} invalid={args.invalid} testID={args.testID} onChangeValue={args.onChangeValue} />
          <TemplateStrip
            title={templateStripTitle}
            templates={templateStripTemplates}
            selectedId="rent"
            onLog={fn()}
            onPrefill={fn()}
            newLabel={templateStripNewLabel}
            onNew={fn()}
            hint={templateStripHint}
            scroll={false}
          />
          <DateStrip
            options={[
              { iso: "2026-12-10", date: "10 Dec", word: "Today" },
              { iso: "2026-12-09", date: "9 Dec", word: "Yesterday" },
              { iso: "2026-12-08", date: "8 Dec", word: "2 days ago" },
            ]}
            value="2026-12-09"
            onChange={fn()}
            calendarLabel={dateStripCalendarLabel}
            onOpenCalendar={fn()}
          />
          <OptionList
            testID="accounts"
            sections={optionListSections}
            selectedId="cash"
            onSelect={fn()}
          />
        </Stack>
      );
    },
    play: async ({ args, canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.type(canvas.getByRole("textbox", { name: "Amount" }), "0");
      await expect(args.onChangeValue).toHaveBeenCalled();
      await expect(canvas.getByRole("button", { name: /Yesterday/ })).toHaveAttribute("aria-pressed", "true");
    },
};
