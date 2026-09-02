import { fromWire } from "@fm/api";
import {
  BudgetTargetFilter,
  type SeriesBucket,
  SeriesStacking,
  TransactionKind,
  useBudgets,
  useCategoryTree,
  useSpendingSeries,
} from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { SpendingBars } from "@fm/ui/finance";
import { Card, EmptyState, GateMessage, IconButton, Inline, Loading, Screen, ScreenHeader, ScrollArea, SegTabs, Stack, Text } from "@fm/ui";
import { BudgetBar, type BarPoint } from "@fm/ui/charts";

import { useI18n } from "@/i18n";
import { monthNameInline } from "@/lib/format.ts";
import { useLoadError } from "@/hooks/loadError.ts";

type BarSeries = { id: string; label: string; colorStep: number };

const GRANULARITIES = ["year", "month", "week", "day"] as const;
type Granularity = (typeof GRANULARITIES)[number];

const BUCKET_COUNT = 7;

type KindTab = "total" | "expenses" | "income";

const KIND_WIRE: Record<KindTab, TransactionKind> = {
  total: TransactionKind.UNSPECIFIED,
  expenses: TransactionKind.EXPENSE,
  income: TransactionKind.INCOME,
};

export default function ChartsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [kind, setKind] = useState<KindTab>("expenses");
  const [granularity, setGranularity] = useState<Granularity>("month");

  const series = useSpendingSeries({
    granularity,
    bucketCount: BUCKET_COUNT,
    kind: KIND_WIRE[kind],
    stackedBy: SeriesStacking.MEMBER,
  });
  const budgets = useBudgets({ target: BudgetTargetFilter.GROUP });
  const tree = useCategoryTree();

  const chart = useChartData(series.data?.buckets ?? [], t("common.family"));
  const groupNames = useMemo(() => {
    const byId = new Map<string, string>();
    for (const node of tree.data ?? []) {
      if (node.group) byId.set(node.group.id, node.group.name);
    }
    return byId;
  }, [tree.data]);

  const budgetRows = useMemo(
    () =>
      (budgets.data?.budgets ?? []).map((status) => ({
        id: status.budget?.id ?? "",
        label: groupNames.get(status.budget?.groupId ?? "") ?? "",
        spentMinor: fromWire(status.spent).amountMinor,
        limitMinor: fromWire(status.budget?.limit).amountMinor,
      })),
    [budgets.data, groupNames],
  );

  const month = new Date().getMonth() + 1;
  const pending = series.isPending || budgets.isPending;
  const failed = series.isError || budgets.isError;
  const hasChart = chart.points.some((p) => p.values.some((v) => v > 0));
  const empty = !pending && !failed && !hasChart && budgetRows.length === 0;

  const retry = () => {
    void series.refetch();
    void budgets.refetch();
    void tree.refetch();
  };

  return (
    <Screen>
      <Stack gap="lg" paddingX="xl" paddingY="sm">
        <ScreenHeader
          title={t("charts.title")}
          onBack={() => router.back()}
          backLabel={t("common.back")}
          actions={<IconButton icon="users-three" label={t("nav.household")} onPress={() => router.push("/(app)/household")} />}
        />
        <SegTabs<KindTab>
          options={["total", "expenses", "income"]}
          labels={{ total: t("common.total"), expenses: t("common.expenses"), income: t("common.income") }}
          value={kind}
          onChange={setKind}
        />
      </Stack>

      {pending ? (
        <Loading label={t("gate.preparing")} />
      ) : failed ? (
        <GateMessage {...loadError(series.error ?? budgets.error, retry)} />
      ) : empty ? (
        <Stack grow justify="center">
          <EmptyState title={t("charts.emptyTitle")} body={t("charts.emptyBody")} />
        </Stack>
      ) : (
        <ScrollArea grow padding="md" gap="sm">
          <Card padding="lg" gap="lg">
            <SegTabs<Granularity>
              options={GRANULARITIES}
              labels={{
                year: t("charts.granularity.year"),
                month: t("charts.granularity.month"),
                week: t("charts.granularity.week"),
                day: t("charts.granularity.day"),
              }}
              value={granularity}
              onChange={setGranularity}
            />
            <SpendingBars label={t("charts.byMember")} points={chart.points} series={chart.series} activeIndex={series.data?.currentBucketIndex} />
          </Card>

          {budgetRows.length > 0 ? (
            <Card padding="lg" gap="md">
              <Inline justify="between" align="baseline">
                <Text variant="title">{t("charts.groupBudgets", { month: monthNameInline(month) })}</Text>
                <Text variant="caption" tone="muted">
                  {t("common.xOfY", { done: budgets.data?.withinLimitCount ?? 0, total: budgets.data?.totalCount ?? 0 })}
                </Text>
              </Inline>
              <Stack gap="sm">
                {budgetRows.map((row) => (
                  <BudgetBar
                    key={row.id}
                    label={row.label}
                    spent={row.spentMinor}
                    limit={row.limitMinor}
                    valueText={row.limitMinor > 0 ? undefined : t("common.noBudget")}
                  />
                ))}
              </Stack>
            </Card>
          ) : null}
        </ScrollArea>
      )}
    </Screen>
  );
}

function useChartData(
  buckets: readonly SeriesBucket[],
  familyLabel: string,
): { points: BarPoint[]; series: BarSeries[] } {
  return useMemo(() => {
    const order: string[] = [];
    const meta = new Map<string, { label: string; colorStep: number }>();
    for (const bucket of buckets) {
      for (const segment of bucket.segments) {
        if (meta.has(segment.key)) continue;
        meta.set(segment.key, { label: segment.label, colorStep: segment.colorStep });
        order.push(segment.key);
      }
    }

    if (order.length === 0) {
      return {
        series: [{ id: "family", label: familyLabel, colorStep: 0 }],
        points: buckets.map((bucket) => ({
          label: bucket.label,
          values: [fromWire(bucket.total).amountMinor],
        })),
      };
    }

    const series: BarSeries[] = order.map((key, index) => {
      const entry = meta.get(key);
      return {
        id: key,
        label: entry?.label ?? "",
        colorStep: entry?.colorStep ?? index,
      };
    });
    const points: BarPoint[] = buckets.map((bucket) => ({
      label: bucket.label,
      values: order.map((key) => {
        const segment = bucket.segments.find((s) => s.key === key);
        return segment ? fromWire(segment.amount).amountMinor : 0;
      }),
    }));
    return { series, points };
  }, [buckets, familyLabel]);
}
