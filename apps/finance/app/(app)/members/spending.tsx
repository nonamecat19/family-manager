import { fromWire, monthPeriod, type Money } from "@fm/api";
import { InsightKind, useMemberBreakdown, type Insight } from "@fm/api/finance";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { GroupSplitCard, InsightCard, MonthStepper, SplitCard } from "@fm/ui/finance";
import { Button, EmptyState, GateMessage, Inline, Label, Loading, Screen, ScreenHeader, ScrollArea, Sheet, Stack } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { monthName, monthNameInline, monthTitle, parseISO, type Translate } from "@/components/kit/format.ts";
import { formatMoney } from "@/components/kit/money.ts";
import { useLoadError } from "@/hooks/loadError.ts";

interface MemberSlice {
  id: string;
  name: string;
  colorStep: number;
  amount: Money;
}

function todayISO(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export default function PerMemberSpendingScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();
  const params = useLocalSearchParams<{ memberId?: string }>();
  const focusMemberId = typeof params.memberId === "string" ? params.memberId : "";
  const [anchor, setAnchor] = useState(todayISO);
  const [pickerOpen, setPickerOpen] = useState(false);

  const period = useMemo(() => monthPeriod(anchor), [anchor]);
  const breakdown = useMemberBreakdown(period);
  const { year, month } = parseISO(anchor);

  const data = breakdown.data;
  const currency = data?.total?.currencyCode || "UAH";
  const total = fromWire(data?.total, currency);

  const members: MemberSlice[] = useMemo(
    () =>
      (data?.members ?? []).map((entry, index) => ({
        id: entry.member?.userId ?? `${index}`,
        name: entry.member?.displayName ?? "",
        colorStep: entry.member?.avatarColorStep ?? index,
        amount: fromWire(entry.spent, currency),
      })),
    [data, currency],
  );

  const stepOf = useMemo(() => {
    const map = new Map(members.map((m) => [m.id, m.colorStep]));
    return (memberId: string, fallbackIndex: number) => map.get(memberId) ?? fallbackIndex;
  }, [members]);

  const focusMember = members.find((m) => m.id === focusMemberId);

  return (
    <Screen>
      <Stack gap="sm" paddingX="xl" paddingY="sm">
        <ScreenHeader
          title={focusMember?.name ?? t("member.title")}
          kicker={focusMember ? t("member.title") : undefined}
          onBack={() => router.back()}
          backLabel={t("common.back")}
        />
        <Inline justify="end">
          <Button title={`${monthName(month)} ▾`} tone="link" size="sm" onPress={() => setPickerOpen(true)} />
        </Inline>
      </Stack>

      {breakdown.isPending ? (
        <Loading label={t("common.loadingEllipsis")} />
      ) : breakdown.isError ? (
        <GateMessage {...loadError(breakdown.error, () => void breakdown.refetch())} />
      ) : members.length === 0 || total.amountMinor === 0 ? (
        <Stack grow justify="center">
          <EmptyState title={t("charts.emptyTitle")} body={t("charts.emptyBody")} />
        </Stack>
      ) : (
        <ScrollArea grow padding="md" gap="md">
          <SplitCard
            title={t("member.split")}
            total={formatMoney(total)}
            highlightId={focusMember?.id ?? ""}
            members={members.map((member) => ({ id: member.id, name: member.name, amount: formatMoney(member.amount), value: member.amount.amountMinor, colorStep: member.colorStep }))}
          />

          <Stack gap="sm">
            <Label>{t("member.byGroup")}</Label>
            <GroupSplitCard
              groups={(data?.groups ?? []).map((group) => ({
                id: group.groupId,
                name: group.name,
                total: formatMoney(fromWire(group.total, currency)),
                parts: group.members.map((share, index) => ({
                  id: share.memberId || `${group.groupId}-${index}`,
                  label: members.find((m) => m.id === share.memberId)?.name ?? group.name,
                  value: fromWire(share.amount, currency).amountMinor,
                  valueText: formatMoney(fromWire(share.amount, currency)),
                  colorStep: stepOf(share.memberId, index),
                })),
              }))}
            />
          </Stack>

          {(data?.insights ?? []).length > 0 ? (
            (data?.insights ?? []).map((insight) => (
              <InsightCard key={insight.id} icon={insight.icon} title={insight.title} body={insight.body || composeBody(insight, currency, month, t)} />
            ))
          ) : (
            <EmptyState title={t("member.emptyTitle")} body={t("member.emptyBody")} />
          )}
        </ScrollArea>
      )}

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title={t("member.title")}>
        <MonthStepper
          year={year}
          month={month}
          label={monthTitle(year, month)}
          prevLabel={t("common.back")}
          nextLabel={t("common.next")}
          total={breakdown.isSuccess ? formatMoney(total) : undefined}
          onChange={(nextYear, nextMonth) => setAnchor(`${nextYear}-${`${nextMonth}`.padStart(2, "0")}-01`)}
        />
      </Sheet>
    </Screen>
  );
}

function composeBody(insight: Insight, currency: string, month: number, t: Translate): string {
  const sentences: string[] = [];
  if (insight.current && insight.previous) {
    const previousMonth = ((month - 2 + 12) % 12) + 1;
    sentences.push(
      t("member.insightComparison", {
        current: formatMoney(fromWire(insight.current, currency)),
        previous: formatMoney(fromWire(insight.previous, currency)),
        month: monthNameInline(previousMonth),
      }),
    );
  }
  if (insight.kind === InsightKind.BUDGET_EXCEEDED && insight.ratio > 0) {
    sentences.push(t("member.insightBudget", { percent: Math.round(insight.ratio * 100) }));
  }
  return sentences.join(" ");
}
