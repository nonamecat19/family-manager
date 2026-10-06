import {
  currentPeriod,
  familyScope,
  fromWire,
  periodWindow,
  stepPeriod,
  toISODate,
  type PeriodInput,
  type SteppablePeriod,
} from "@fm/api";
import {
  TransactionKind,
  TransactionType,
  useAccounts,
  useCategoryTree,
  useDeleteTransaction,
  useFinanceMembers,
  useFinanceSettings,
  useTransactionFeed,
  type DaySection,
} from "@fm/api/finance";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { AmountChip, FilterForm, TransactionDay, TransactionRow } from "@fm/ui/finance";
import {
  EmptyState,
  Fab,
  GateMessage,
  IconButton,
  Inline,
  List,
  Loading,
  Money,
  Screen,
  ScreenHeader,
  SegTabs,
  Sheet,
  Spacer,
  Stack,
  Text,
  TextField,
  showAlert,
} from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { dayHeading } from "@/components/kit/format.ts";
import { formatMoney } from "@/components/kit/money.ts";
import { periodLabel } from "@/components/screens/transactions/periodLabel.ts";
import { useLoadError } from "@/hooks/loadError.ts";

type Kind = "expense" | "income";
type PeriodTab = "day" | "week" | "month" | "year" | "custom";
const PERIOD_TABS: readonly PeriodTab[] = ["day", "week", "month", "year", "custom"];

function initialTab(granularity: string | undefined): PeriodTab {
  return PERIOD_TABS.includes(granularity as PeriodTab) ? (granularity as PeriodTab) : "month";
}

export default function TransactionsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const params = useLocalSearchParams<{
    groupId?: string;
    categoryId?: string;
    kind?: string;
    granularity?: string;
    anchor?: string;
  }>();
  const [cleared, setCleared] = useState(false);
  const focusGroupId = cleared || typeof params.groupId !== "string" ? "" : params.groupId;
  const focusCategoryId = cleared || typeof params.categoryId !== "string" ? "" : params.categoryId;

  const [kind, setKind] = useState<Kind>(params.kind === "income" ? "income" : "expense");
  const [tab, setTab] = useState<PeriodTab>(initialTab(params.granularity));
  const [period, setPeriod] = useState<PeriodInput>(() => {
    const granularity = initialTab(params.granularity);
    if (typeof params.anchor !== "string" || params.anchor === "" || granularity === "custom") {
      return currentPeriod(granularity === "custom" ? "month" : granularity);
    }
    return { granularity, anchor: params.anchor };
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [memberIds, setMemberIds] = useState<readonly string[]>([]);
  const [accountIds, setAccountIds] = useState<readonly string[]>([]);
  const [groupIds, setGroupIds] = useState<readonly string[]>([]);

  const settings = useFinanceSettings();
  const members = useFinanceMembers();
  const accounts = useAccounts();
  const tree = useCategoryTree();
  const remove = useDeleteTransaction();

  const currency = settings.data?.baseCurrencyCode || "UAH";
  const range = useMemo(() => periodWindow(period), [period]);

  const feed = useTransactionFeed({
    scope: familyScope,
    period,
    kind: kind === "income" ? TransactionKind.INCOME : TransactionKind.EXPENSE,
    memberIds,
    accountIds,
    groupIds: focusGroupId === "" || groupIds.includes(focusGroupId) ? groupIds : [...groupIds, focusGroupId],
    categoryIds: focusCategoryId === "" ? [] : [focusCategoryId],
    query: query.trim(),
  });

  const days = useMemo(() => {
    const sections: DaySection[] = [];
    const byDate = new Map<string, DaySection>();
    for (const page of feed.data?.pages ?? []) {
      for (const day of page.days) {
        const seen = byDate.get(day.date);
        if (seen) {
          seen.transactions = [...seen.transactions, ...day.transactions];
          continue;
        }
        const copy: DaySection = { ...day, transactions: [...day.transactions] };
        byDate.set(day.date, copy);
        sections.push(copy);
      }
    }
    return sections;
  }, [feed.data]);

  const periodTotal = feed.data?.pages[0]?.periodTotal;

  const memberIndex = useMemo(() => {
    const map = new Map<string, { name: string; index: number }>();
    (members.data ?? []).forEach((member, index) => {
      map.set(member.userId, { name: member.displayName, index });
    });
    return map;
  }, [members.data]);

  const accountNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const account of [...(accounts.data?.shared ?? []), ...(accounts.data?.privateOwn ?? [])]) {
      map.set(account.id, account.name);
    }
    return map;
  }, [accounts.data]);

  const categories = useMemo(() => {
    const map = new Map<string, { name: string; icon: string; group: string; index: number }>();
    let index = 0;
    for (const node of tree.data ?? []) {
      for (const category of node.categories) {
        map.set(category.id, { name: category.name, icon: category.icon, group: node.group?.name ?? "", index: index++ });
      }
    }
    return map;
  }, [tree.data]);

  const focused = focusCategoryId !== "" || focusGroupId !== "";
  const focusLabel =
    (focusCategoryId === "" ? "" : (categories.get(focusCategoryId)?.name ?? "")) ||
    (focusGroupId === "" ? "" : ((tree.data ?? []).find((node) => node.group?.id === focusGroupId)?.group?.name ?? "")) ||
    (focused ? t("transactions.focusUnknown") : "");

  const sharedAccountOptions = useMemo(() => (accounts.data?.shared ?? []).map((account) => ({ id: account.id, label: account.name })), [accounts.data]);
  const memberOptions = useMemo(() => (members.data ?? []).map((member) => ({ id: member.userId, label: member.displayName })), [members.data]);
  const groupKind = kind === "income" ? TransactionKind.INCOME : TransactionKind.EXPENSE;
  const groupOptions = useMemo(
    () => (tree.data ?? []).filter((node) => node.group?.kind === groupKind).map((node) => ({ id: node.group?.id ?? "", label: node.group?.name ?? "" })),
    [tree.data, groupKind],
  );

  const steppable = period.granularity !== "custom" ? (period as SteppablePeriod) : null;
  const atToday = range.to >= toISODate(new Date());

  const changeTab = (next: PeriodTab) => {
    setTab(next);
    setPeriod(next === "custom" ? { granularity: "custom", range } : { granularity: next, anchor: range.from });
  };

  const step = (by: number) => {
    if (steppable) setPeriod(stepPeriod(steppable, by));
  };

  const toggle = (values: readonly string[], id: string) => (values.includes(id) ? values.filter((value) => value !== id) : [...values, id]);

  const confirmDelete = (transactionId: string, title: string) => {
    showAlert(t("transactions.deleteConfirm"), title, [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("common.delete"), style: "destructive", onPress: () => remove.mutate(transactionId) },
    ]);
  };

  return (
    <Screen edges={["top"]}>
      <Stack gap="lg" paddingX="xl" paddingY="sm">
        <ScreenHeader
          title={t("transactions.title")}
          kicker={t("common.family")}
          onBack={focused ? () => router.back() : undefined}
          backLabel={t("common.back")}
          actions={
            <>
              <IconButton icon="magnifying-glass" label={t("transactions.search")} onPress={() => setSearchOpen((open) => !open)} badge={query.trim() !== ""} />
              <IconButton
                icon="funnel"
                label={t("transactions.filter")}
                onPress={() => setFilterOpen(true)}
                badge={memberIds.length + accountIds.length + groupIds.length > 0}
              />
            </>
          }
        />
        <SegTabs<Kind> options={["expense", "income"]} labels={{ expense: t("common.expenses"), income: t("common.income") }} value={kind} onChange={setKind} />
        {searchOpen ? <TextField label={t("transactions.search")} value={query} onChangeText={setQuery} autoFocus returnKeyType="search" /> : null}
        {focused ? (
          <Inline>
            <AmountChip label={focusLabel} icon="x" dashed onPress={() => setCleared(true)} />
          </Inline>
        ) : null}
        <SegTabs<PeriodTab>
          options={PERIOD_TABS}
          labels={{
            day: t("common.period.day"),
            week: t("common.period.week"),
            month: t("common.period.month"),
            year: t("common.period.year"),
            custom: t("common.period.custom"),
          }}
          value={tab}
          onChange={changeTab}
        />
        <Inline justify="between">
          <Inline>
            {steppable ? <IconButton icon="caret-left" label={t("common.back")} onPress={() => step(-1)} size={16} /> : null}
            <Text variant="note">{periodLabel(t, period, range)}</Text>
            {steppable ? <IconButton icon="caret-right" label={t("common.next")} onPress={() => step(1)} size={16} disabled={atToday} /> : null}
          </Inline>
          {periodTotal ? <Money amount={formatMoney(fromWire(periodTotal, currency))} size="sm" /> : null}
        </Inline>
      </Stack>

      {feed.isPending ? (
        <Loading label={t("common.loadingEllipsis")} />
      ) : feed.isError ? (
        <GateMessage {...loadError(feed.error, () => void feed.refetch())} />
      ) : feed.isSuccess && days.length === 0 ? (
        <Stack grow justify="center">
          <EmptyState title={t("transactions.emptyTitle")} body={t("transactions.emptyBody")} />
        </Stack>
      ) : (
        <List
          items={days}
          keyOf={(day) => day.date}
          padding="md"
          gap="md"
          onEndReached={() => {
            if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage();
          }}
          loadingMore={feed.isFetchingNextPage}
          footer={<Spacer size="2xl" />}
          renderItem={(day) => (
            <TransactionDay heading={t("transactions.dayHeading", { date: dayHeading(t, day.date), amount: formatMoney(fromWire(day.dayTotal, currency)) })}>
              {day.transactions.map((transaction, index) => {
                const category = categories.get(transaction.categoryId);
                const member = memberIndex.get(transaction.memberId);
                const title = category?.name ?? transaction.note ?? "";
                return (
                  <TransactionRow
                    key={transaction.id}
                    title={title}
                    meta={t("transactions.rowMeta", {
                      account: accountNames.get(transaction.accountId) ?? "",
                      category: transaction.merchant || category?.group || category?.name || "",
                    })}
                    icon={category?.icon}
                    colorStep={category?.index ?? 0}
                    memberName={member?.name ?? ""}
                    memberIndex={member?.index ?? 0}
                    amount={formatMoney(fromWire(transaction.amount, currency))}
                    income={transaction.type === TransactionType.INCOME}
                    badge={transaction.templateId ? t("transactions.templateBadge") : undefined}
                    onPress={() => router.push({ pathname: "/(app)/add", params: { transactionId: transaction.id } })}
                    onDelete={() => confirmDelete(transaction.id, title)}
                    deleteHint={t("transactions.deleteHint")}
                    divider={index < day.transactions.length - 1}
                  />
                );
              })}
            </TransactionDay>
          )}
        />
      )}

      <Sheet visible={filterOpen} onClose={() => setFilterOpen(false)} title={t("transactions.filter")} scroll>
        <FilterForm
          groups={[
            { key: "members", title: t("household.members"), options: memberOptions, selected: memberIds, onToggle: (id) => setMemberIds((current) => toggle(current, id)) },
            { key: "accounts", title: t("accounts.sharedSection"), options: sharedAccountOptions, selected: accountIds, onToggle: (id) => setAccountIds((current) => toggle(current, id)) },
            { key: "groups", title: t("transactions.groups"), options: groupOptions, selected: groupIds, onToggle: (id) => setGroupIds((current) => toggle(current, id)) },
          ]}
          clearLabel={t("common.all")}
          doneLabel={t("common.done")}
          onClear={() => {
            setMemberIds([]);
            setAccountIds([]);
            setGroupIds([]);
          }}
          onDone={() => setFilterOpen(false)}
        />
      </Sheet>

      <Fab label={t("add.title")} onPress={() => router.push("/(app)/add")} />
    </Screen>
  );
}
