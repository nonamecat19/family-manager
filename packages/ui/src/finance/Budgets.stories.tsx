import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { CategoryForm, CategoryIconGrid, GroupCard, GroupForm, HomeGroupCard } from "./budgets.tsx";

const homeGroupCardCaption = "of ₴1 000 000";
const categoryIconGridSelectedId = "power";
const categoryIconGridMore = { label: "More", onPress: fn() } as const;
const groupFormStrings = {
  name: "Name",
  icon: "Icon",
  color: "Colour",
  colorLabel: (step: number) => `Colour ${step}`,
  monthlyBudget: "Monthly budget",
  budgetHint: "Leave empty for no budget",
  save: "Save",
  moveTo: "Move categories to",
  delete: "Delete group",
} as const;
const groupFormTargets = [{ id: "food", label: "Food" }] as const;
const categoryFormStrings = { name: "Name", icon: "Icon", group: "Group", save: "Save", moveTo: "Move transactions to", moveHint: "Choose where this category's transactions go.", delete: "Delete category" } as const;
const categoryFormGroups = [{ id: "home", label: "Home" }, { id: "food", label: "Food" }] as const;
const categoryFormTargets = [{ id: "power", label: "Electricity and water" }] as const;

const categories = [
  { id: "rent", label: "Rent", icon: "house-line" },
  { id: "power", label: "Electricity and water", icon: "lightning" },
  { id: "net", label: "Internet", icon: "device-mobile" },
];

const meta = {
    title: "Finance/Budgets",
    component: GroupCard,
    subcomponents: { HomeGroupCard, CategoryIconGrid, GroupForm, CategoryForm },
    args: {
      name: "Home",
      icon: "house-line",
      colorStep: 1,
      meta: "3 categories · budget ₴25 000",
      expanded: true,
      categories,
      addLabel: "Add a category",
      editLabel: "Edit group",
      onToggle: fn(),
      onAddCategory: fn(),
      onSelectCategory: fn(),
      onLongPressCategory: fn(),
      onEdit: fn(),
    },
  } satisfies Meta<typeof GroupCard>;

  export default meta;

  type Story = StoryObj<typeof meta>;

  export const Budgets: Story = {
    render: function Render(args) {
      return (
        <Stack gap="md">
          <GroupCard
            name={args.name}
            icon={args.icon}
            colorStep={args.colorStep}
            meta={args.meta}
            expanded={args.expanded}
            onToggle={args.onToggle}
            categories={args.categories}
            addLabel={args.addLabel}
            onAddCategory={args.onAddCategory}
            onSelectCategory={args.onSelectCategory}
            onLongPressCategory={args.onLongPressCategory}
            editLabel={args.editLabel}
            onEdit={args.onEdit}
          />
          <HomeGroupCard
            name="Food"
            icon="fork-knife"
            colorStep={0}
            amount="₴1 234 567,89"
            meta="Olena, Taras"
            caption={homeGroupCardCaption}
            budget={{ spent: 1_234_567, limit: 1_000_000, over: true }}
            onPress={fn()}
          />
          <HomeGroupCard name="Travel" icon="car-profile" colorStep={3} amount="$12,000.00" meta="2 categories" caption="12%" />
          <CategoryIconGrid items={categories} selectedId={categoryIconGridSelectedId} onSelect={fn()} onLongPress={fn()} columns={4} more={categoryIconGridMore} />
          <GroupForm
            strings={groupFormStrings}
            name="Home"
            onChangeName={fn()}
            icon="house-line"
            icons={["house-line", "fork-knife", "car-profile", "piggy-bank"]}
            onIcon={fn()}
            colorStep={1}
            onColorStep={fn()}
            limit="25 000"
            onChangeLimit={fn()}
            currency="UAH"
            targets={groupFormTargets}
            targetId=""
            onTarget={fn()}
            error="Enter an amount"
            busy={false}
            onSave={fn()}
            onDelete={fn()}
          />
          <CategoryForm
            strings={categoryFormStrings}
            name="Rent"
            onChangeName={fn()}
            icon="house-line"
            icons={["house-line", "lightning"]}
            onIcon={fn()}
            colorStep={2}
            groups={categoryFormGroups}
            groupId="home"
            onGroup={fn()}
            targets={categoryFormTargets}
            targetId="power"
            onTarget={fn()}
            error={null}
            busy
            onSave={fn()}
            onDelete={fn()}
          />
        </Stack>
      );
    },
    play: async ({ args, canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole("button", { name: "Edit group" }));
      await expect(args.onEdit).toHaveBeenCalled();
      await userEvent.click(canvas.getAllByRole("button", { name: "Rent" })[0]!);
      await expect(args.onSelectCategory).toHaveBeenCalledWith("rent");
      await expect(canvas.getByRole("button", { name: "Colour 2" })).toHaveAttribute("aria-pressed", "true");
    },
};
