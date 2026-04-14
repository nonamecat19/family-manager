import { useMealPlan, useSumIngredients, useTotalIngredients } from "@fm/api/recipes";
import type { IngredientTotal } from "@fm/sdk/recipes/v1/recipes_pb";
import { useRouter } from "expo-router";
import { DashedButton, Display, Screen, ScrollBody, Stack, Text } from "@fm/ui";
import { ShoppingAisle } from "@fm/ui/recipes";

import { ingredientKey } from "../../components/basketState.ts";
import { useI18n } from "../../components/i18n/index.tsx";
import { groupByAisle } from "../../components/organic/aisles.ts";
import { weekRange } from "../../components/organic/week.ts";
import { useBasket } from "../../providers/basket.tsx";

export default function ShoppingListScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const basket = useBasket();
  const { from, to } = weekRange(new Date());

  const basketTotals = useSumIngredients(basket.items);
  const weekPlan = useMealPlan(from, to);
  const weekTotals = useTotalIngredients(from, to);

  const usingBasket = basket.items.length > 0;
  const totals: IngredientTotal[] = (usingBasket ? basketTotals.data : weekTotals.data) ?? [];
  const sourceCount = usingBasket ? basket.items.length : new Set((weekPlan.data ?? []).map((e) => e.recipeId)).size;

  const groups = groupByAisle(totals);
  const bought = totals.filter((item) => basket.checked[ingredientKey(item)]).length;

  return (
    <Screen>
      <ScrollBody>
        <Stack gap="xs">
          <Display size={28}>{t("shoppingList.title")}</Display>
          <Text variant="note" tone="muted">
            {totals.length === 0
              ? t("shoppingList.nothingToBuyYet")
              : t("shoppingList.fromRecipesInBasket", {
                  recipes: t("plurals.recipesCount", { count: sourceCount }),
                  bought,
                  total: totals.length,
                })}
          </Text>
          {!usingBasket && totals.length > 0 && (
            <Text variant="caption" tone="muted">
              {t("shoppingList.totalledFromWeek")}
            </Text>
          )}
        </Stack>

        {groups.map((group) => (
          <ShoppingAisle
            key={group.aisle.id}
            kind={group.aisle.id}
            title={t(group.aisle.nameKey)}
            itemTestID="basket-item"
            items={group.items.map((item) => {
              const key = ingredientKey(item);
              return { key, name: item.name, amount: `${item.totalAmount} ${item.unit}`.trim(), checked: basket.checked[key] === true };
            })}
            onToggle={(key) => basket.toggleChecked(key)}
          />
        ))}

        {totals.length === 0 ? (
          <Stack gap="md">
            <Text tone="muted">{t("shoppingList.emptyBody")}</Text>
            <DashedButton title={t("shoppingList.openThePlan")} onPress={() => router.push("/(app)/meal-plan")} />
          </Stack>
        ) : (
          bought > 0 && <DashedButton title={t("shoppingList.untickEverything")} onPress={() => basket.clearChecked()} />
        )}
      </ScrollBody>
    </Screen>
  );
}
