import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { AmountField, cleanAmountText, parseAmountText } from "./AmountField.tsx";

const meta = {
  title: "Forms/AmountField",
  component: AmountField,
  args: {
    label: "Amount",
    value: "",
    onChangeAmount: fn(),
    unit: "₴",
    hint: "Use a comma or a point for kopecks.",
    placeholder: "0,00",
    decimals: 2,
    testID: "amount",
    className: "",
    required: true,
  },
} satisfies Meta<typeof AmountField>;

export default meta;

type Story = StoryObj<typeof meta>;

function Controlled(props: React.ComponentProps<typeof AmountField>) {
  const [text, setText] = useState(props.value);
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <>
      <AmountField
        {...props}
        value={text}
        onChangeAmount={(next, parsed) => {
          setText(next);
          setAmount(parsed);
          props.onChangeAmount(next, parsed);
        }}
      />
      <Text testID="parsed" tabular>
        {amount === null ? "—" : amount.toFixed(2)}
      </Text>
    </>
  );
}

export const DecimalComma: Story = {
  render: (args) => <Controlled {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole("textbox", { name: "Amount, ₴" });
    await expect(input).toHaveAttribute("inputmode", "decimal");
    await userEvent.type(input, "1 234,567");
    await expect(input).toHaveValue("1234,56");
    await userEvent.clear(input);
    await userEvent.paste("1.234,56");
    await expect(input).toHaveValue("1234,56");
    await expect(args.onChangeAmount).toHaveBeenLastCalledWith("1234,56", 1234.56);
    await expect(canvas.getByTestId("parsed")).toHaveTextContent("1234.56");
  },
};

export const DecimalPoint: Story = {
  render: (args) => <Controlled {...args} />,
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: "Amount, ₴" });
    await userEvent.type(input, "12.5.9");
    await expect(input).toHaveValue("12.59");
    await userEvent.clear(input);
    await userEvent.paste("1,234.56");
    await expect(input).toHaveValue("1234.56");
  },
};

export const Invalid: Story = {
  args: { value: "0", error: "The amount must be more than zero" },
};

export const WholeUnits: Story = {
  args: { label: "Кількість, шт", unit: undefined, decimals: 0, hint: undefined, value: "12" },
};

export const ParsingRules: Story = {
  play: async () => {
    await expect(cleanAmountText("12,345")).toBeNull();
    await expect(cleanAmountText("abc7")).toBe("7");
    await expect(cleanAmountText("1,234.56")).toBe("1234.56");
    await expect(cleanAmountText("1.234,56")).toBe("1234,56");
    await expect(cleanAmountText("1 234 567,8")).toBe("1234567,8");
    await expect(cleanAmountText("1,2,")).toBeNull();
    await expect(cleanAmountText("1,234,56")).toBeNull();
    await expect(cleanAmountText("1.234.56")).toBeNull();
    await expect(cleanAmountText("1,234,567")).toBe("1234567");
    await expect(cleanAmountText("1.234.567,5")).toBe("1234567,5");
    await expect(cleanAmountText("1,234", 0)).toBe("1234");
    await expect(cleanAmountText("12,5", 0)).toBeNull();
    await expect(parseAmountText(",5")).toBe(0.5);
    await expect(parseAmountText("")).toBeNull();
    await expect(parseAmountText("1.234,5")).toBe(1234.5);
  },
};
