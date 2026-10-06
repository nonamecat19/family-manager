import {
  addDays,
  fromWire,
  parseAmount,
  toDisplayError,
  toErrorText,
  toISODate,
  type Money,
  type WireMoney,
} from "@fm/api";
import {
  MemberStatus,
  TransactionKind,
  TransactionType,
  useAccounts,
  useCategoryTree,
  useCreateTransaction,
  useDeleteTransaction,
  useFinanceMembers,
  useFinanceSettings,
  useLogTemplate,
  useTemplates,
  useTransaction,
  useUpdateTransaction,
  type QuickTemplate,
} from "@fm/api/finance";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { AmountRow, CategoryIconGrid, DateStrip, OptionList, TemplateStrip, type GridItem } from "@fm/ui/finance";
import { Button, ErrorText, GateMessage, iconOr, Inline, Label, Loading, PickerButton, Screen, ScreenHeader, ScrollArea, SegTabs, Sheet, Stack, Text, showAlert } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { relativeDay, shortDate, dayHeading } from "@/components/kit/format.ts";
import { amountInput, formatMoney, zeroLike } from "@/components/kit/money.ts";

type Kind = "expense" | "income";

const RECENT_DAYS = 14;

export default function AddTransactionScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ templateId?: string; transactionId?: string; categoryId?: string }>();
  const editingId = typeof params.transactionId === "string" ? params.transactionId : "";
  const seedTemplateId = typeof params.templateId === "string" ? params.templateId : "";
  const seedCategoryId = typeof params.categoryId === "string" ? params.categoryId : "";

  const [pickedKind, setPickedKind] = useState<Kind | null>(null);
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [pickedMemberId, setPickedMemberId] = useState("");
  const [pickedAccountId, setPickedAccountId] = useState("");
  const [pickedGroupId, setPickedGroupId] = useState<string | null>(null);
  const [pickedCategoryId, setPickedCategoryId] = useState<string | null>(null);
  const [pickedTemplateId, setPickedTemplateId] = useState<string | null>(null);
  const [pickedDay, setPickedDay] = useState("");
  const [sheet, setSheet] = useState<"member" | "account" | "category" | "date" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorRef, setErrorRef] = useState<string | null>(null);

  const settings = useFinanceSettings();
  const members = useFinanceMembers();
  const accounts = useAccounts();
  const templates = useTemplates();
  const existing = useTransaction(editingId);
  const createTransaction = useCreateTransaction();
  const updateTransaction = useUpdateTransaction();
  const deleteTransaction = useDeleteTransaction();
  const logTemplate = useLogTemplate();

  const baseCurrency = settings.data?.baseCurrencyCode || "UAH";
  const seedTemplate = (templates.data ?? []).find((tpl) => tpl.id === seedTemplateId);
  const editingTx = editingId === "" ? null : (existing.data ?? null);

  const seed = useMemo(() => {
    const from = (
      type: TransactionType,
      amount: WireMoney | undefined,
      accountId: string,
      memberId: string,
      categoryId: string,
      occurredOn: string,
      templateId: string,
    ) => ({
      kind: (type === TransactionType.INCOME ? "income" : "expense") as Kind,
      amountText: amount ? amountInput(fromWire(amount, baseCurrency)) : "",
      accountId,
      memberId,
      categoryId,
      occurredOn,
      templateId,
    });
    if (editingTx) {
      return from(
        editingTx.type,
        editingTx.amount,
        editingTx.accountId,
        editingTx.memberId,
        editingTx.categoryId,
        editingTx.occurredOn,
        "",
      );
    }
    if (seedTemplate) {
      return from(
        seedTemplate.type,
        seedTemplate.amount,
        seedTemplate.accountId,
        seedTemplate.memberId,
        seedTemplate.categoryId,
        "",
        seedTemplate.id,
      );
    }
    return null;
  }, [editingTx, seedTemplate, baseCurrency]);

  const kind = pickedKind ?? seed?.kind ?? "expense";
  const amountText = typedAmount ?? seed?.amountText ?? "";
  const templateId = pickedTemplateId ?? seed?.templateId ?? "";
  const occurredOn = pickedDay || seed?.occurredOn || toISODate(new Date());

  const tree = useCategoryTree({
    kind: kind === "expense" ? TransactionKind.EXPENSE : TransactionKind.INCOME,
  });

  const today = useMemo(() => toISODate(new Date()), []);
  const dayOptions = useMemo(() => [today, addDays(today, -1), addDays(today, -2)], [today]);
  const recentDays = useMemo(
    () => Array.from({ length: RECENT_DAYS }, (_, i) => addDays(today, -i)),
    [today],
  );

  const activeMembers = useMemo(
    () => (members.data ?? []).filter((m) => m.status === MemberStatus.ACTIVE),
    [members.data],
  );
  const shared = accounts.data?.shared ?? [];
  const privateOwn = accounts.data?.privateOwn ?? [];
  const selectableAccounts = useMemo(() => [...shared, ...privateOwn], [shared, privateOwn]);
  const groups = tree.data ?? [];

  const memberId = pickedMemberId || seed?.memberId || activeMembers[0]?.userId || "";
  const member = activeMembers.find((m) => m.userId === memberId);
  const memberIndex = Math.max(
    0,
    activeMembers.findIndex((m) => m.userId === memberId),
  );

  const accountId = pickedAccountId || seed?.accountId || selectableAccounts[0]?.id || "";
  const account = selectableAccounts.find((a) => a.id === accountId);

  const chosenCategoryId = pickedCategoryId ?? seed?.categoryId ?? seedCategoryId;
  const owningGroupId =
    groups.find((node) => node.categories.some((category) => category.id === chosenCategoryId))
      ?.group?.id ?? "";
  const categoryId = !tree.isSuccess || owningGroupId !== "" ? chosenCategoryId : "";
  const groupId = pickedGroupId || owningGroupId || groups[0]?.group?.id || "";
  const group = groups.find((node) => node.group?.id === groupId);

  const currencyCode = account?.currencyCode || settings.data?.baseCurrencyCode || "UAH";
  const amount: Money | null = parseAmount(amountText, currencyCode);

  const gridItems: readonly GridItem[] = useMemo(
    () =>
      (group?.categories ?? []).map((category) => ({
        id: category.id,
        label: category.name,
        icon: category.icon,
      })),
    [group],
  );

  const pending =
    settings.isPending ||
    members.isPending ||
    accounts.isPending ||
    tree.isPending ||
    templates.isPending ||
    (editingId !== "" && existing.isPending);
  const failed = [settings, members, accounts, tree, templates, existing].find((q) => q.isError);

  const prefill = (template: QuickTemplate) => {
    setPickedTemplateId(template.id);
    setPickedKind(template.type === TransactionType.INCOME ? "income" : "expense");
    const templateAmount = fromWire(template.amount, currencyCode);
    setTypedAmount(amountInput(templateAmount));
    if (template.accountId !== "") setPickedAccountId(template.accountId);
    if (template.memberId !== "") setPickedMemberId(template.memberId);
    setPickedCategoryId(template.categoryId);
    const owner = groups.find((node) =>
      node.categories.some((category) => category.id === template.categoryId),
    );
    setPickedGroupId(owner?.group?.id ?? "");
    setError(null);
  };

  const log = async (template: QuickTemplate) => {
    setError(null);
    setErrorRef(null);
    try {
      await logTemplate.mutateAsync({ templateId: template.id, occurredOn });
      router.back();
    } catch (e) {
      const shown = toDisplayError(e, t("add.saveError"));
      setError(shown.message);
      setErrorRef(shown.reference ?? null);
    }
  };

  const submit = async () => {
    setError(null);
    setErrorRef(null);
    if (!amount || amount.amountMinor === 0) {
      setError(t("add.amountRequired"));
      return;
    }
    if (categoryId === "" || accountId === "") {
      setError(t("add.categoryRequired"));
      return;
    }
    const type = kind === "expense" ? TransactionType.EXPENSE : TransactionType.INCOME;
    try {
      if (editingId !== "") {
        await updateTransaction.mutateAsync({
          transactionId: editingId,
          type,
          accountId,
          categoryId,
          amount,
          occurredOn,
          memberId,
        });
      } else {
        await createTransaction.mutateAsync({
          type,
          accountId,
          categoryId,
          amount,
          occurredOn,
          memberId,
          templateId,
        });
      }
      router.back();
    } catch (e) {
      const shown = toDisplayError(e, t("add.saveError"));
      setError(shown.message);
      setErrorRef(shown.reference ?? null);
    }
  };

  const remove = () => {
    if (editingId === "") return;
    showAlert(t("transactions.deleteConfirm"), "", [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () => {
          setError(null);
          setErrorRef(null);
          deleteTransaction.mutate(editingId, {
            onSuccess: () => router.back(),
            onError: (e) => {
              const shown = toDisplayError(e, t("add.deleteError"));
              setError(shown.message);
              setErrorRef(shown.reference ?? null);
            },
          });
        },
      },
    ]);
  };

  const busy =
    createTransaction.isPending ||
    updateTransaction.isPending ||
    logTemplate.isPending ||
    deleteTransaction.isPending;

  const findTemplate = (id: string) => (templates.data ?? []).find((template) => template.id === id);

  return (
    <Screen>
      <Stack gap="lg" paddingX="xl" paddingY="sm">
        <ScreenHeader
          title={editingId === "" ? t("add.title") : t("add.editTitle")}
          onBack={editingId === "" && seedTemplateId === "" ? undefined : () => router.back()}
          backLabel={t("common.back")}
        />
        <SegTabs<Kind>
          options={["expense", "income"]}
          labels={{ expense: t("common.expenses"), income: t("common.income") }}
          value={kind}
          onChange={(next) => {
            setPickedKind(next);
            setPickedCategoryId("");
            setPickedGroupId("");
            setPickedTemplateId("");
          }}
        />
      </Stack>

      {failed ? (
        <GateMessage
          body={toErrorText(failed.error, t("common.loadFailed"))}
          actionTitle={t("common.tryAgain")}
          onAction={() => {
            void settings.refetch();
            void members.refetch();
            void accounts.refetch();
            void tree.refetch();
            void templates.refetch();
            if (editingId !== "") void existing.refetch();
          }}
        />
      ) : pending ? (
        <Loading label={t("common.loadingEllipsis")} />
      ) : (
        <>
          <ScrollArea grow padding="lg" gap="lg">
            <AmountRow
              label={t("add.amount")}
              value={amountText}
              onChangeValue={(next) => {
                setTypedAmount(next);
                setPickedTemplateId("");
              }}
              currency={currencyCode}
              invalid={error === t("add.amountRequired")}
            />

            <TemplateStrip
              title={t("add.templates")}
              templates={(templates.data ?? []).map((template) => ({
                id: template.id,
                label: template.label,
                amount: formatMoney(fromWire(template.amount, currencyCode)),
                icon: template.icon,
              }))}
              selectedId={templateId}
              onLog={(id) => {
                const template = findTemplate(id);
                if (template) void log(template);
              }}
              onPrefill={(id) => {
                const template = findTemplate(id);
                if (template) prefill(template);
              }}
              newLabel={t("add.newTemplate")}
              onNew={() => router.push("/(app)/templates")}
              hint={t("add.templateHint")}
            />

            <Inline gap="sm" align="start">
              <PickerButton
                label={t("add.who")}
                value={member?.displayName ?? t("common.none")}
                avatar={{ name: member?.displayName ?? "", index: memberIndex }}
                onPress={() => setSheet("member")}
              />
              <PickerButton
                label={t("add.account")}
                value={account?.name ?? t("common.none")}
                icon={iconOr(account?.icon, "credit-card")}
                onPress={() => setSheet("account")}
              />
            </Inline>

            <Stack gap="sm">
              <Inline justify="between" align="baseline">
                <Label>{t("add.category")}</Label>
                <Button
                  title={group?.group?.name ? `${group.group.name} ▸` : t("add.more")}
                  tone="link"
                  size="sm"
                  onPress={() => setSheet("category")}
                />
              </Inline>
              <CategoryIconGrid
                items={gridItems}
                selectedId={categoryId}
                onSelect={(id) => {
                  setPickedCategoryId(id);
                  setError(null);
                }}
                more={{ label: t("add.more"), onPress: () => setSheet("category") }}
              />
            </Stack>

            <DateStrip
              options={dayOptions.map((iso) => ({ iso, date: shortDate(iso), word: relativeDay(t, iso, today) }))}
              value={occurredOn}
              onChange={setPickedDay}
              calendarLabel={t("add.date")}
              onOpenCalendar={() => setSheet("date")}
            />

            {error ? (
              <Stack gap="xs">
                <ErrorText>{error}</ErrorText>
                {errorRef ? (
                  <Text variant="caption" tone="muted">
                    {t("common.errorReference", { ref: errorRef })}
                  </Text>
                ) : null}
              </Stack>
            ) : null}
          </ScrollArea>

          <Stack gap="xs" paddingX="lg" paddingY="sm">
            <Button
              title={t("add.submit", { amount: formatMoney(amount ?? zeroLike(undefined, currencyCode)) })}
              onPress={() => void submit()}
              disabled={busy}
            />
            {editingId !== "" ? <Button title={t("add.delete")} tone="dangerLink" onPress={remove} disabled={busy} testID="transaction-delete" /> : null}
          </Stack>
        </>
      )}

      <Sheet visible={sheet === "member"} onClose={() => setSheet(null)} title={t("add.who")} scroll>
        <OptionList
          sections={[
            {
              key: "members",
              options: activeMembers.map((each, index) => ({ id: each.userId, label: each.displayName, avatar: { name: each.displayName, index } })),
            },
          ]}
          selectedId={memberId}
          onSelect={(id) => {
            setPickedMemberId(id);
            setSheet(null);
          }}
        />
      </Sheet>
      <Sheet visible={sheet === "account"} onClose={() => setSheet(null)} title={t("add.account")} scroll>
        <OptionList
          sections={[
            { key: "shared", title: t("accounts.sharedSection"), options: shared.map((each) => ({ id: each.id, label: each.name, icon: each.icon, colorStep: each.colorStep })) },
            { key: "private", title: t("accounts.privateOwnSection"), options: privateOwn.map((each) => ({ id: each.id, label: each.name, icon: each.icon, colorStep: each.colorStep })) },
          ]}
          selectedId={accountId}
          onSelect={(id) => {
            setPickedAccountId(id);
            setSheet(null);
          }}
        />
      </Sheet>
      <Sheet visible={sheet === "category"} onClose={() => setSheet(null)} title={t("add.category")} scroll>
        <OptionList
          sections={groups.map((node) => ({
            key: node.group?.id ?? "",
            title: node.group?.name ?? "",
            options: node.categories.map((category, index) => ({ id: category.id, label: category.name, icon: category.icon, colorStep: node.group?.colorStep ?? index })),
          }))}
          selectedId={categoryId}
          onSelect={(id, groupKey) => {
            setPickedGroupId(groupKey);
            setPickedCategoryId(id);
            setError(null);
            setSheet(null);
          }}
        />
      </Sheet>
      <Sheet visible={sheet === "date"} onClose={() => setSheet(null)} title={t("add.date")} scroll>
        <OptionList
          sections={[{ key: "days", options: recentDays.map((iso) => ({ id: iso, label: dayHeading(t, iso) })) }]}
          selectedId={occurredOn}
          onSelect={(iso) => {
            setPickedDay(iso);
            setSheet(null);
          }}
        />
      </Sheet>
    </Screen>
  );
}
