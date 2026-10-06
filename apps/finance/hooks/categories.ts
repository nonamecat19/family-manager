import { fromWire, parseAmount, toErrorText, toISODate } from "@fm/api";
import {
  BudgetPeriod,
  useCreateBudget,
  useDeleteBudget,
  useDeleteCategory,
  useDeleteCategoryGroup,
  useMoveCategory,
  useUpdateBudget,
  useUpdateCategory,
  useUpdateCategoryGroup,
  type Category,
  type GroupNode,
} from "@fm/api/finance";
import { showAlert, type IconName } from "@fm/ui";
import { useEffect, useState } from "react";

import { useI18n } from "@/components/i18n";
import { amountInput } from "@/components/kit/money.ts";

export const GROUP_ICONS: readonly IconName[] = [
  "fork-knife",
  "bowl-food",
  "house-line",
  "car-profile",
  "game-controller",
  "device-mobile",
  "graduation-cap",
  "users-three",
  "credit-card",
  "piggy-bank",
  "trend-up",
  "currency-btc",
  "chart-donut",
  "lock-key",
];

function firstOfMonth(): string {
  const now = new Date();
  return toISODate(new Date(now.getFullYear(), now.getMonth(), 1));
}

export function useGroupForm(node: GroupNode | null, currency: string, onClose: () => void) {
  const { t } = useI18n();
  const group = node?.group;
  const budget = node?.budget?.budget;

  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [colorStep, setColorStep] = useState(0);
  const [limitText, setLimitText] = useState("");
  const [targetGroupId, setTargetGroupId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const updateGroup = useUpdateCategoryGroup();
  const deleteGroup = useDeleteCategoryGroup();
  const createBudget = useCreateBudget();
  const updateBudget = useUpdateBudget();
  const deleteBudget = useDeleteBudget();

  const [loadedId, setLoadedId] = useState<string | null>(null);
  if ((group?.id ?? null) !== loadedId) {
    setLoadedId(group?.id ?? null);
    if (group) {
      setName(group.name);
      setIcon(group.icon);
      setColorStep(group.colorStep);
      setLimitText(budget?.limit ? amountInput(fromWire(budget.limit, currency)) : "");
      setTargetGroupId("");
      setError(null);
    }
  }

  const busy = updateGroup.isPending || deleteGroup.isPending || createBudget.isPending || updateBudget.isPending || deleteBudget.isPending;
  const budgetCurrency = budget?.limit?.currencyCode || currency;
  const categoryCount = node ? node.categoryCount || node.categories.length : 0;

  const save = async () => {
    if (!group) return;
    setError(null);
    if (name.trim() === "") {
      setError(t("categories.nameRequired"));
      return;
    }
    const limit = limitText.trim() === "" ? null : parseAmount(limitText, budgetCurrency);
    if (limitText.trim() !== "" && (!limit || limit.amountMinor === 0)) {
      setError(t("add.amountRequired"));
      return;
    }
    try {
      await updateGroup.mutateAsync({ groupId: group.id, name: name.trim(), icon, colorStep });
      if (limit && budget) {
        await updateBudget.mutateAsync({ budgetId: budget.id, limit });
      } else if (limit) {
        await createBudget.mutateAsync({ groupId: group.id, limit, period: BudgetPeriod.MONTH, startOn: firstOfMonth() });
      } else if (budget) {
        await deleteBudget.mutateAsync(budget.id);
      }
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("categories.saveError")));
    }
  };

  const remove = () => {
    if (!group) return;
    if (categoryCount > 0 && targetGroupId === "") {
      setError(t("categories.chooseTargetGroup"));
      return;
    }
    showAlert(t("categories.deleteGroupTitle"), t("categories.deleteGroupBody", { name: group.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () =>
          deleteGroup.mutate(
            { groupId: group.id, reassignToGroupId: targetGroupId },
            { onSuccess: onClose, onError: (e) => setError(toErrorText(e, t("categories.saveError"))) },
          ),
      },
    ]);
  };

  return {
    name,
    setName,
    icon,
    setIcon,
    colorStep,
    setColorStep,
    limitText,
    setLimitText,
    budgetCurrency,
    hasCategories: categoryCount > 0,
    targetGroupId,
    setTargetGroupId,
    error,
    busy,
    save: () => void save(),
    remove,
  };
}

export function useCategoryForm(category: Category | null, onClose: () => void) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("");
  const [groupId, setGroupId] = useState("");
  const [targetCategoryId, setTargetCategoryId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const update = useUpdateCategory();
  const move = useMoveCategory();
  const remove = useDeleteCategory();

  useEffect(() => {
    if (!category) return;
    setName(category.name);
    setIcon(category.icon);
    setGroupId(category.groupId);
    setTargetCategoryId("");
    setError(null);
  }, [category]);

  const busy = update.isPending || move.isPending || remove.isPending;

  const save = async () => {
    if (!category) return;
    setError(null);
    if (name.trim() === "") {
      setError(t("categories.nameRequired"));
      return;
    }
    try {
      await update.mutateAsync({ categoryId: category.id, name: name.trim(), icon });
      if (groupId !== category.groupId) {
        await move.mutateAsync({ categoryId: category.id, targetGroupId: groupId });
      }
      onClose();
    } catch (e) {
      setError(toErrorText(e, t("categories.saveError")));
    }
  };

  const confirmDelete = () => {
    if (!category) return;
    showAlert(t("categories.deleteCategoryTitle"), t("categories.deleteCategoryBody", { name: category.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () =>
          remove.mutate(
            { categoryId: category.id, reassignToCategoryId: targetCategoryId },
            { onSuccess: onClose, onError: (e) => setError(toErrorText(e, t("categories.saveError"))) },
          ),
      },
    ]);
  };

  return {
    name,
    setName,
    icon,
    setIcon,
    groupId,
    setGroupId,
    targetCategoryId,
    toggleTarget: (id: string) => setTargetCategoryId((current) => (current === id ? "" : id)),
    error,
    busy,
    save: () => void save(),
    confirmDelete,
  };
}

export function useNameDraft(visible: boolean) {
  const [name, setName] = useState("");
  useEffect(() => {
    if (visible) setName("");
  }, [visible]);
  return { name, setName, trimmed: name.trim() };
}
