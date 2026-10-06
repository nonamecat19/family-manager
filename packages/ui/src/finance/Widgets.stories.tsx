import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { Stack } from "../layout/Box.tsx";
import { AccountsPreview, BudgetsAndFamilyPreview, CategoryPreview, GalleryItem, MonthPreview, QuickAddPreview, RecentPreview } from "./widgets.tsx";

const meta = {
  title: "Finance/Widgets",
  component: GalleryItem,
  subcomponents: { QuickAddPreview, MonthPreview, CategoryPreview, BudgetsAndFamilyPreview, RecentPreview, AccountsPreview },
  args: { title: "Quick add", size: "4 × 2", children: null },
} satisfies Meta<typeof GalleryItem>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Gallery: Story = {
  render: function Render(args) {
    return (
      <Stack gap="lg">
        <GalleryItem title={args.title} size={args.size}>
          <QuickAddPreview
            ownerLabel="Olena's templates"
            otherLabel="Other"
            templates={[
              { id: "coffee", label: "Coffee", icon: "fork-knife", amount: "₴85" },
              { id: "bus", label: "Bus", icon: "car-profile", amount: "zł 4,60" },
            ]}
          />
        </GalleryItem>
        <Stack direction="row" gap="md">
          <GalleryItem title="Month" size="2 × 2">
            <MonthPreview label="December" total="₴1,2 m" slices={[{ id: "a", value: 3 }, { id: "b", value: 1 }]} overspentLabel="1 budget" />
          </GalleryItem>
          <GalleryItem title="Category" size="2 × 1">
            <CategoryPreview emptyLabel="None" category={{ name: "Food", icon: "fork-knife", colorStep: 0, amount: "$12,000.00" }} />
          </GalleryItem>
        </Stack>
        <GalleryItem title="Budgets and family" size="4 × 3">
          <BudgetsAndFamilyPreview
            emptyLabel="No budget"
            budgets={[{ id: "home", label: "Home", spent: 26_000, limit: 25_000, valueText: "₴26 k / 25 k" }]}
            members={[{ id: "olena", name: "Olena", amount: "₴934 567,89" }]}
          />
        </GalleryItem>
        <GalleryItem title="Recent" size="4 × 2">
          <RecentPreview emptyLabel="No transactions yet" lines={[{ id: "1", label: "Rent", amount: "−₴12 000" }, { id: "2", label: "Salary", amount: "+€980.50" }]} />
        </GalleryItem>
        <GalleryItem title="Accounts" size="4 × 1">
          <AccountsPreview
            emptyLabel="No accounts yet"
            accounts={[
              { id: "card", name: "Family card", balance: "₴1,2 m" },
              { id: "cash", name: "Pocket money", balance: "−€80.00", negative: true },
            ]}
          />
        </GalleryItem>
      </Stack>
    );
  },
};
