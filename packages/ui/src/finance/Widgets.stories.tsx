import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { Stack } from "../layout/Box.tsx";
import { AccountsPreview, BudgetsAndFamilyPreview, CategoryPreview, GalleryItem, MonthPreview, QuickAddPreview, RecentPreview } from "./widgets.tsx";

const quickAddPreviewOwnerLabel = "Olena's templates";
const quickAddPreviewOtherLabel = "Other";
const quickAddPreviewTemplates = [
  { id: "coffee", label: "Coffee", icon: "fork-knife", amount: "₴85" },
  { id: "bus", label: "Bus", icon: "car-profile", amount: "zł 4,60" },
] as const;
const galleryItemTitle = "Month";
const galleryItemSize = "2 × 2";
const monthPreviewLabel = "December";
const monthPreviewTotal = "₴1,2 m";
const monthPreviewSlices = [{ id: "a", value: 3 }, { id: "b", value: 1 }] as const;
const monthPreviewOverspentLabel = "1 budget";
const galleryItemTitle2 = "Category";
const galleryItemSize2 = "2 × 1";
const categoryPreviewEmptyLabel = "None";
const categoryPreviewCategory = { name: "Food", icon: "fork-knife", colorStep: 0, amount: "$12,000.00" } as const;
const galleryItemTitle3 = "Budgets and family";
const galleryItemSize3 = "4 × 3";
const budgetsAndFamilyPreviewEmptyLabel = "No budget";
const budgetsAndFamilyPreviewBudgets = [{ id: "home", label: "Home", spent: 26_000, limit: 25_000, valueText: "₴26 k / 25 k" }] as const;
const galleryItemTitle4 = "Recent";
const galleryItemSize4 = "4 × 2";
const recentPreviewEmptyLabel = "No transactions yet";
const recentPreviewLines = [{ id: "1", label: "Rent", amount: "−₴12 000" }, { id: "2", label: "Salary", amount: "+€980.50" }] as const;
const galleryItemTitle5 = "Accounts";
const galleryItemSize5 = "4 × 1";
const accountsPreviewEmptyLabel = "No accounts yet";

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
              ownerLabel={quickAddPreviewOwnerLabel}
              otherLabel={quickAddPreviewOtherLabel}
              templates={quickAddPreviewTemplates}
            />
          </GalleryItem>
          <Stack direction="row" gap="md">
            <GalleryItem title={galleryItemTitle} size={galleryItemSize}>
              <MonthPreview label={monthPreviewLabel} total={monthPreviewTotal} slices={monthPreviewSlices} overspentLabel={monthPreviewOverspentLabel} />
            </GalleryItem>
            <GalleryItem title={galleryItemTitle2} size={galleryItemSize2}>
              <CategoryPreview emptyLabel={categoryPreviewEmptyLabel} category={categoryPreviewCategory} />
            </GalleryItem>
          </Stack>
          <GalleryItem title={galleryItemTitle3} size={galleryItemSize3}>
            <BudgetsAndFamilyPreview
              emptyLabel={budgetsAndFamilyPreviewEmptyLabel}
              budgets={budgetsAndFamilyPreviewBudgets}
              members={[{ id: "olena", name: "Olena", amount: "₴934 567,89" }]}
            />
          </GalleryItem>
          <GalleryItem title={galleryItemTitle4} size={galleryItemSize4}>
            <RecentPreview emptyLabel={recentPreviewEmptyLabel} lines={recentPreviewLines} />
          </GalleryItem>
          <GalleryItem title={galleryItemTitle5} size={galleryItemSize5}>
            <AccountsPreview
              emptyLabel={accountsPreviewEmptyLabel}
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
