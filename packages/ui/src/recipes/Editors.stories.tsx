import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { IngredientEditor, PhotoPicker, StepEditor, type IngredientDraft, type StepDraft } from "./Editors.tsx";

const ingredientStrings = {
  title: "Ingredients",
  name: "Ingredient",
  namePlaceholder: "Flour",
  amount: "Amount",
  amountPlaceholder: "200",
  unit: "Unit",
  unitPlaceholder: "g",
  add: "Add an ingredient",
};

const stepStrings = {
  title: "Steps",
  step: (number: number) => `Step ${number}`,
  instruction: "Instruction",
  instructionPlaceholder: "What happens in this step?",
  timer: "Timer, minutes",
  add: "Add a step",
};

const words = {
  photo: "Add a photo",
  hint: "A picture helps everyone find it in the list.",
  flour: "Flour",
  mix: "Mix the flour with water.",
};

const meta = {
  title: "Recipes/Editors",
  component: IngredientEditor,
  subcomponents: { StepEditor, PhotoPicker },
  args: {
    rows: [
      { name: words.flour, amount: "200", unit: "g" },
      { name: "", amount: "", unit: "" },
    ],
    strings: ingredientStrings,
    onChange: fn(),
    onAdd: fn(),
    testID: "ingredients",
  },
} satisfies Meta<typeof IngredientEditor>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editing: Story = {
  render: function Render(args) {
    const [rows, setRows] = useState<IngredientDraft[]>([...args.rows]);
    const [steps, setSteps] = useState<StepDraft[]>([{ instruction: words.mix, durationMinutes: "5" }]);
    return (
      <Stack gap="lg">
        <PhotoPicker imageUrl="" label={words.photo} hint={words.hint} onPress={fn()} testID="photo" />
        <IngredientEditor
          {...args}
          rows={rows}
          onChange={(index, patch) => {
            args.onChange(index, patch);
            setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
          }}
          onAdd={() => setRows([...rows, { name: "", amount: "", unit: "" }])}
        />
        <StepEditor
          rows={steps}
          strings={stepStrings}
          onChange={(index, patch) => setSteps(steps.map((row, i) => (i === index ? { ...row, ...patch } : row)))}
          onAdd={() => setSteps([...steps, { instruction: "", durationMinutes: "" }])}
          testID="steps"
        />
      </Stack>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByTestId("ingredient-name-1"), "S");
    await expect(args.onChange).toHaveBeenCalledWith(1, { name: "S" });
    await expect(canvas.getByTestId("ingredient-amount-1")).toHaveAccessibleName(ingredientStrings.amount);
    await userEvent.click(canvas.getByRole("button", { name: stepStrings.add }));
    await expect(canvas.getByTestId("step-1")).toBeInTheDocument();
  },
};
