import { fromWire, toDisplayError, toErrorText } from "@fm/api";
import {
  CategoryGroupRole,
  TransactionKind,
  useCategoryTree,
  useCreateCategory,
  useCreateCategoryGroup,
  useFinanceSettings,
  type Category,
  type GroupNode,
} from "@fm/api/finance";
import { useState } from "react";
import { useRouter } from "expo-router";
import { CategoryForm, GroupCard, GroupForm, type GridItem } from "@fm/ui/finance";
import { Button, EmptyState, GateMessage, IconButton, Inline, Loading, Screen, ScreenHeader, ScrollArea, SegTabs, Sheet, Stack, Text, TextField } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { formatMoney } from "@/components/kit/money.ts";
import { GROUP_ICONS, useCategoryForm, useGroupForm, useNameDraft } from "@/hooks/categories.ts";

type Kind = "expense" | "income";

type Draft = { kind: "group" } | { kind: "category"; groupId: string; groupName: string };

const WIRE_KIND: Record<Kind, TransactionKind> = {
  expense: TransactionKind.EXPENSE,
  income: TransactionKind.INCOME,
};

export default function CategoriesScreen() {
  const { t } = useI18n();
  const router = useRouter();

  const [kind, setKind] = useState<Kind>("expense");
  const [openIds, setOpenIds] = useState<readonly string[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const settings = useFinanceSettings();
  const currency = settings.data?.baseCurrencyCode || "UAH";

  const tree = useCategoryTree({ kind: WIRE_KIND[kind] });
  const createGroup = useCreateCategoryGroup();
  const createCategory = useCreateCategory();

  const groups: readonly GroupNode[] = tree.data ?? [];
  const editingGroup = groups.find((node) => node.group?.id === editingGroupId) ?? null;

  const managedScreen = (node: GroupNode) =>
    node.group?.role === CategoryGroupRole.INVESTMENTS
      ? "/(app)/investments"
      : node.group?.role === CategoryGroupRole.INSTALLMENTS
        ? "/(app)/installments"
        : node.group?.role === CategoryGroupRole.SUBSCRIPTIONS
          ? "/(app)/subscriptions"
        : null;
  const ids = groups.map((node) => node.group?.id ?? "");
  const open = openIds ?? ids.slice(0, 1);
  const allOpen = ids.length > 0 && open.length === ids.length;

  const toggle = (id: string) =>
    setOpenIds(open.includes(id) ? open.filter((each) => each !== id) : [...open, id]);

  const groupMeta = (node: GroupNode): string => {
    const limit = node.budget?.budget?.limit ? fromWire(node.budget.budget.limit) : null;
    return t("categories.groupMeta", {
      categories: t("common.categoryCount", { count: node.categoryCount || node.categories.length }),
      budget:
        limit && limit.amountMinor > 0
          ? t("common.budgetOf", { amount: formatMoney(limit) })
          : t("common.noBudget"),
    });
  };

  const submitDraft = (name: string) => {
    if (!draft) return;
    setSaveError(null);
    const done = () => setDraft(null);
    const failed = (error: unknown) => setSaveError(toErrorText(error, t("common.loadFailed")));
    if (draft.kind === "group") {
      createGroup.mutate({ name, kind: WIRE_KIND[kind] }, { onSuccess: done, onError: failed });
      return;
    }
    createCategory.mutate(
      { groupId: draft.groupId, name, kind: WIRE_KIND[kind] },
      { onSuccess: done, onError: failed },
    );
  };

  const groupForm = useGroupForm(editingGroup, currency, () => setEditingGroupId(null));
  const categoryForm = useCategoryForm(editingCategory, () => setEditingCategory(null));
  const draftName = useNameDraft(draft !== null);
  const submitting = createGroup.isPending || createCategory.isPending;
  const closeDraft = () => {
    setDraft(null);
    setSaveError(null);
  };
  const editableGroups = groups.filter((node) => !managedScreen(node));
  const otherCategories = editableGroups.flatMap((node) => node.categories).filter((c) => c.id !== editingCategory?.id);
  const shown = tree.isError ? toDisplayError(tree.error, t("common.loadFailed")) : null;

  return (
    <Screen>
      <Stack gap="lg" paddingX="xl" paddingY="sm">
        <ScreenHeader
          title={t("categories.title")}
          onBack={() => router.back()}
          backLabel={t("common.back")}
          actions={
            <IconButton
              icon={allOpen ? "caret-up" : "caret-down"}
              label={allOpen ? t("common.none") : t("common.all")}
              onPress={() => setOpenIds(allOpen ? [] : ids)}
            />
          }
        />
        <SegTabs<Kind>
          options={["expense", "income"]}
          labels={{ expense: t("common.expenses"), income: t("common.income") }}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setOpenIds(null);
          }}
        />
      </Stack>

      {tree.isPending ? (
        <Loading label={t("common.loadingEllipsis")} />
      ) : shown ? (
        <GateMessage
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={() => void tree.refetch()}
        />
      ) : groups.length === 0 ? (
        <Stack grow justify="center">
          <EmptyState
            title={t("categories.emptyTitle")}
            body={t("categories.emptyBody")}
            action={{ label: t("categories.newGroup"), onPress: () => setDraft({ kind: "group" }) }}
          />
        </Stack>
      ) : (
        <ScrollArea grow padding="md" gap="sm">
          {groups.map((node, index) => {
            const group = node.group;
            if (!group) return null;
            const items: readonly GridItem[] = node.categories.map((category) => ({ id: category.id, label: category.name, icon: category.icon }));
            const openManaged = () => {
              const managed = managedScreen(node);
              if (managed) {
                router.push(managed);
                return true;
              }
              return false;
            };
            return (
              <GroupCard
                key={group.id}
                name={group.name}
                icon={group.icon}
                colorStep={group.colorStep || index}
                meta={groupMeta(node)}
                expanded={open.includes(group.id)}
                onToggle={() => toggle(group.id)}
                categories={items}
                addLabel={t("categories.addCategory")}
                onAddCategory={() => {
                  if (!openManaged()) setDraft({ kind: "category", groupId: group.id, groupName: group.name });
                }}
                editLabel={t("categories.editGroup")}
                onEdit={() => setEditingGroupId(group.id)}
                onLongPressCategory={(id) => {
                  if (!openManaged()) setEditingCategory(node.categories.find((category) => category.id === id) ?? null);
                }}
                onSelectCategory={(id) => router.push({ pathname: "/(app)/transactions", params: { categoryId: id, kind } })}
              />
            );
          })}
          <Button title={t("categories.newGroup")} tone="dashed" onPress={() => setDraft({ kind: "group" })} />
          <Text variant="caption" tone="muted" align="center">
            {t("categories.editHint")}
          </Text>
        </ScrollArea>
      )}

      <Sheet visible={draft !== null} onClose={closeDraft} title={draft?.kind === "category" ? t("categories.addCategory") : t("categories.newGroup")}>
        <Stack gap="lg">
          <TextField
            label={draft?.kind === "category" ? t("categories.addCategory") : t("categories.newGroup")}
            value={draftName.name}
            onChangeText={draftName.setName}
            autoFocus
            autoCapitalize="sentences"
            returnKeyType="done"
            onSubmitEditing={() => draftName.trimmed !== "" && !submitting && submitDraft(draftName.trimmed)}
            error={saveError ?? undefined}
          />
          <Inline gap="sm">
            <Button title={t("common.cancel")} tone="quiet" onPress={closeDraft} />
            <Button title={t("common.save")} onPress={() => submitDraft(draftName.trimmed)} disabled={draftName.trimmed === "" || submitting} />
          </Inline>
        </Stack>
      </Sheet>

      <Sheet visible={editingGroup !== null} onClose={() => setEditingGroupId(null)} title={t("categories.editGroup")} scroll>
        <GroupForm
          strings={{
            name: t("categories.name"),
            icon: t("categories.icon"),
            color: t("categories.color"),
            colorLabel: (n) => t("categories.colorN", { n }),
            monthlyBudget: t("categories.monthlyBudget"),
            budgetHint: t("categories.budgetHint"),
            save: t("common.save"),
            moveTo: t("categories.moveCategoriesTo"),
            delete: t("categories.deleteGroup"),
          }}
          name={groupForm.name}
          onChangeName={groupForm.setName}
          icon={groupForm.icon}
          icons={GROUP_ICONS}
          onIcon={groupForm.setIcon}
          colorStep={groupForm.colorStep}
          onColorStep={groupForm.setColorStep}
          limit={groupForm.limitText}
          onChangeLimit={groupForm.setLimitText}
          currency={groupForm.budgetCurrency}
          targets={
            groupForm.hasCategories
              ? groups.filter((node) => node.group?.id !== editingGroupId).map((node) => ({ id: node.group?.id ?? "", label: node.group?.name ?? "" }))
              : []
          }
          targetId={groupForm.targetGroupId}
          onTarget={groupForm.setTargetGroupId}
          error={groupForm.error}
          busy={groupForm.busy}
          onSave={groupForm.save}
          onDelete={groupForm.remove}
        />
      </Sheet>

      <Sheet visible={editingCategory !== null} onClose={() => setEditingCategory(null)} title={t("categories.editCategory")} scroll>
        <CategoryForm
          strings={{
            name: t("categories.name"),
            icon: t("categories.icon"),
            group: t("categories.group"),
            save: t("common.save"),
            moveTo: t("categories.moveTransactionsTo"),
            moveHint: t("categories.moveTransactionsHint"),
            delete: t("categories.deleteCategory"),
          }}
          name={categoryForm.name}
          onChangeName={categoryForm.setName}
          icon={categoryForm.icon}
          icons={GROUP_ICONS}
          onIcon={categoryForm.setIcon}
          colorStep={editableGroups.find((node) => node.group?.id === categoryForm.groupId)?.group?.colorStep ?? 0}
          groups={editableGroups.map((node) => ({ id: node.group?.id ?? "", label: node.group?.name ?? "" }))}
          groupId={categoryForm.groupId}
          onGroup={categoryForm.setGroupId}
          targets={otherCategories.map((c) => ({ id: c.id, label: c.name }))}
          targetId={categoryForm.targetCategoryId}
          onTarget={categoryForm.toggleTarget}
          error={categoryForm.error}
          busy={categoryForm.busy}
          onSave={categoryForm.save}
          onDelete={categoryForm.confirmDelete}
        />
      </Sheet>
    </Screen>
  );
}
