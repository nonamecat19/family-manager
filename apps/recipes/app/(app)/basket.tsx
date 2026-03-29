import { useMealPlan, useSumIngredients, useTotalIngredients } from "@fm/api/recipes";
import type { IngredientTotal } from "@fm/sdk/recipes/v1/recipes_pb";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { CheckIcon, organic, DashedButton, Display, Screen } from "@fm/ui";

import { useBasket } from "../../components/basket.tsx";
import { ingredientKey } from "../../components/basketState.ts";
import { useI18n } from "../../components/i18n/index.tsx";
import { groupByAisle } from "../../components/organic/aisles.ts";
import { weekRange } from "../../components/organic/week.ts";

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
  const sourceCount = usingBasket
    ? basket.items.length
    : new Set((weekPlan.data ?? []).map((e) => e.recipeId)).size;

  const groups = groupByAisle(totals);
  const bought = totals.filter((t) => basket.checked[ingredientKey(t)]).length;

  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="gap-4.5 px-5.5 pb-7 pt-sm">
        <View>
          <Display size={28}>{t("shoppingList.title")}</Display>
          <Text className="mt-1.25 font-fig-bold text-13 text-neutral-600">
            {totals.length === 0
              ? t("shoppingList.nothingToBuyYet")
              : t("shoppingList.fromRecipesInBasket", {
                  recipes: t("plurals.recipesCount", { count: sourceCount }),
                  bought,
                  total: totals.length,
                })}
          </Text>
          {!usingBasket && totals.length > 0 && (
            <Text className="mt-0.75 font-fig-semi text-12.5 text-neutral-500">
              {t("shoppingList.totalledFromWeek")}
            </Text>
          )}
        </View>

        {groups.map((group) => (
          <View key={group.aisle.id}>
            <View className="mb-2.25 flex-row items-center gap-2.25">
              <View
                className="h-[9px] w-[9px] rounded-full"
                style={{ backgroundColor: group.aisle.dot }}
              />
              <Text className="font-fig-x text-12 uppercase tracking-[1.2px] text-neutral-700">
                {t(group.aisle.nameKey)}
              </Text>
            </View>
            <View className="rounded-2xl bg-neutral-100 px-lg py-xs">
              {group.items.map((item, i) => {
                const key = ingredientKey(item);
                const on = basket.checked[key] === true;
                return (
                  <Pressable
                    key={key}
                    testID="basket-item"
                    accessibilityRole="checkbox"
                    accessibilityLabel={item.name}
                    accessibilityState={{ checked: on }}
                    aria-checked={on}
                    onPress={() => basket.toggleChecked(key)}
                    className={`flex-row items-center gap-3.25 py-3 ${
                      i === group.items.length - 1 ? "" : "border-b border-divider"
                    }`}
                  >
                    <View
                      className="h-[23px] w-[23px] flex-none items-center justify-center rounded-full border-2"
                      style={{
                        backgroundColor: on ? organic.accent.DEFAULT : "transparent",
                        borderColor: on ? organic.accent.DEFAULT : organic.neutral[400],
                      }}
                    >
                      {on && <CheckIcon />}
                    </View>
                    <Text
                      className={`flex-1 font-fig-semi text-15.5 text-fg ${on ? "opacity-45" : ""}`}
                      style={on ? { textDecorationLine: "line-through" } : undefined}
                    >
                      {item.name}
                    </Text>
                    <Text className={`font-fig-x text-14 text-accent-700 ${on ? "opacity-45" : ""}`}>
                      {`${item.totalAmount} ${item.unit}`.trim()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}

        {totals.length === 0 ? (
          <View className="gap-3 pt-sm">
            <Text className="font-fig text-15 leading-[22px] text-neutral-600">
              {t("shoppingList.emptyBody")}
            </Text>
            <DashedButton title={t("shoppingList.openThePlan")} onPress={() => router.push("/(app)/meal-plan")} />
          </View>
        ) : (
          bought > 0 && (
            <DashedButton title={t("shoppingList.untickEverything")} onPress={() => basket.clearChecked()} />
          )
        )}
      </ScrollView>
    </Screen>
  );
}
