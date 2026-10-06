import {
  accountScope,
  currentPeriod,
  familyScope,
  fromWire,
  memberScope,
  periodWindow,
  stepPeriod,
  toDisplayError,
  toISODate,
  useFamily,
  type PeriodInput,
  type ScopeInput,
  type SteppablePeriod,
} from "@fm/api";
import { TransactionKind, useHomeSummary, useLogTemplate } from "@fm/api/finance";
import { Code } from "@connectrpc/connect";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { HomeGroupCard, PeriodStepper, ScopeSwitcher, SpendingDonut, TemplateStrip, type SpendingSlice } from "@fm/ui/finance";
import { Card, EmptyState, Fab, GateMessage, IconButton, Loading, Screen, ScreenHeader, ScrollArea, SegTabs, Spacer, Stack } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { dayHeading, monthTitle, shortDate, type Translate } from "@/components/kit/format.ts";
import { formatMoney } from "@/components/kit/money.ts";

type Scope = { kind: "family" } | { kind: "member"; id: string } | { kind: "account"; id: string };
type PeriodTab = "day" | "week" | "month" | "year" | "custom";
const PERIOD_TABS: readonly PeriodTab[] = ["day", "week", "month", "year", "custom"];

export default function HomeScreen() {
  const { t } = useI18n();
  const router = useRouter();

  const [scope, setScope] = useState<Scope>({ kind: "family" });
  const [tab, setTab] = useState<PeriodTab>("month");
  const [period, setPeriod] = useState<PeriodInput>(() => currentPeriod("month"));
  const [kind, setKind] = useState<"expense" | "income">("expense");

  const apiScope: ScopeInput =
    scope.kind === "family"
      ? familyScope
      : scope.kind === "member"
        ? memberScope(scope.id)
        : accountScope(scope.id);

  const summary = useHomeSummary({
    scope: apiScope,
    period,
    kind: kind === "expense" ? TransactionKind.EXPENSE : TransactionKind.INCOME,
  });
  const family = useFamily();
  const logTemplate = useLogTemplate();

  const today = toISODate(new Date());
  const window = periodWindow(period);
  const data = summary.data;
  const currency = data?.headlineBalance?.currencyCode || data?.periodTotal?.currencyCode || "UAH";

  const members = useMemo(
    () => (data?.members ?? []).map((m) => ({ id: m.memberId, name: m.displayName })),
    [data?.members],
  );

  const segments: SpendingSlice[] = useMemo(
    () =>
      (data?.slices ?? []).map((slice) => ({
        id: slice.groupId,
        label: slice.name || t("home.uncategorised"),
        value: fromWire(slice.amount, currency).amountMinor,
        valueText: formatMoney(fromWire(slice.amount, currency)),
        colorStep: slice.colorStep,
      })),
    [data?.slices, currency, t],
  );

  const templateOwner =
    scope.kind === "member"
      ? (members.find((m) => m.id === scope.id)?.name ?? family.data?.family?.name ?? "")
      : (family.data?.family?.name ?? "");

  const step = (by: number) => {
    if (period.granularity === "custom") return;
    setPeriod(stepPeriod(period as SteppablePeriod, by));
  };

  const onTab = (next: PeriodTab) => {
    setTab(next);
    if (next === "custom") {
      setPeriod({ granularity: "custom", range: periodWindow(period) });
      return;
    }
    const anchor = period.granularity === "custom" ? period.range.from : period.anchor;
    setPeriod({ granularity: next, anchor });
  };

  const openGroup = (groupId: string) =>
    router.push({
      pathname: "/(app)/transactions",
      params: {
        groupId,
        kind,
        granularity: period.granularity,
        anchor: period.granularity === "custom" ? period.range.from : period.anchor,
      },
    });

  const kindTabs = (
    <SegTabs<"expense" | "income">
      options={["expense", "income"]}
      labels={{ expense: t("common.expenses"), income: t("common.income") }}
      value={kind}
      onChange={setKind}
    />
  );

  const header = (
    <Stack gap="lg" paddingX="xl" paddingY="sm">
      <ScreenHeader
        title={t("home.title")}
        actions={<IconButton icon="receipt" label={t("transactions.title")} onPress={() => router.push("/(app)/transactions")} />}
      />
      <ScopeSwitcher
        label={
          scope.kind === "family" ? t("home.scopeFamily") : (members.find((m) => m.id === scope.id)?.name ?? t("home.scopeFamily"))
        }
        balance={formatMoney(fromWire(data?.headlineBalance, currency))}
        scopes={[
          { id: "", label: t("home.scopeAll", { count: members.length }) },
          ...members.map((member, index) => ({ id: member.id, label: member.name, avatar: { name: member.name, index } })),
        ]}
        value={scope.kind === "family" ? "" : scope.id}
        onChange={(id) => setScope(id === "" ? { kind: "family" } : { kind: "member", id })}
      />
      {kindTabs}
    </Stack>
  );

  if (summary.isPending) {
    return (
      <Screen>
        {header}
        <Loading />
      </Screen>
    );
  }

  if (summary.isError) {
    const code = (summary.error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) {
      return (
        <Screen>
          {header}
          <GateMessage
            title={t("home.setupRequiredTitle")}
            body={t("home.setupRequiredBody")}
            actionTitle={t("home.setupRequiredAction")}
            onAction={() => router.push("/(app)/onboarding")}
          />
        </Screen>
      );
    }

    const shown = toDisplayError(summary.error, t("common.loadFailed"));
    return (
      <Screen>
        {header}
        <GateMessage
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          actionTitle={t("common.tryAgain")}
          onAction={() => void summary.refetch()}
        />
      </Screen>
    );
  }

  const groups = data?.groups ?? [];
  const templates = data?.templates ?? [];
  const periodTotal = fromWire(data?.periodTotal, currency);

  return (
    <Screen>
      {header}

      <ScrollArea grow padding="md" gap="sm">
        <Card padding="lg" gap="md">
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
            onChange={onTab}
          />
          <PeriodStepper
            label={periodLabel(t, period)}
            prevLabel={t("common.back")}
            nextLabel={t("common.next")}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            nextDisabled={period.granularity === "custom" || window.to >= today}
          />
          <Stack align="center">
            <SpendingDonut
              label={periodLabel(t, period)}
              slices={segments}
              centerValue={formatMoney(periodTotal)}
              centerLabel={t("common.groupCount", {
                count: data?.groupCount ?? groups.filter((g) => g.groupId !== "").length,
              })}
              onSelect={(id) => {
                if (id !== "") openGroup(id);
              }}
            />
          </Stack>
        </Card>

        {templates.length > 0 ? (
          <TemplateStrip
            title={t("home.quickTemplates", { name: templateOwner })}
            templates={templates.map((template) => ({
              id: template.id,
              label: template.label,
              icon: template.icon,
              amount: formatMoney(fromWire(template.amount, currency)),
            }))}
            onLog={(id) => logTemplate.mutate({ templateId: id })}
            onPrefill={(id) => router.push(`/(app)/add?templateId=${id}`)}
            scroll
          />
        ) : null}

        {groups.length === 0 ? (
          <EmptyState
            title={t("home.emptyTitle")}
            body={t("home.emptyBody")}
            action={{ label: t("home.addTransaction"), onPress: () => router.push("/(app)/add") }}
          />
        ) : (
          <Stack gap="sm">
            {groups.map((group) => {
              const status = group.budget;
              const limit = status?.budget?.limit ? fromWire(status.budget.limit, currency) : null;
              const spent = status ? fromWire(status.spent, currency) : null;
              const contributors = (group.contributorMemberIds ?? [])
                .map((id) => members.find((m) => m.id === id)?.name)
                .filter((name): name is string => Boolean(name));
              const categories = t("common.categoryCount", { count: group.categoryCount });

              return (
                <HomeGroupCard
                  key={group.groupId || "uncategorised"}
                  name={group.name || t("home.uncategorised")}
                  icon={group.icon}
                  colorStep={group.colorStep}
                  amount={formatMoney(fromWire(group.amount, currency))}
                  meta={contributors.length > 0 ? t("home.groupMeta", { categories, name: contributors.join(", ") }) : categories}
                  caption={
                    limit ? t("common.ofLimit", { amount: formatMoney(limit) }) : t("common.percent", { value: Math.round(group.share * 100) })
                  }
                  budget={limit && spent ? { spent: spent.amountMinor, limit: limit.amountMinor, over: status?.exceeded ?? false } : undefined}
                  onPress={group.groupId === "" ? undefined : () => openGroup(group.groupId)}
                />
              );
            })}
          </Stack>
        )}
        <Spacer size="2xl" />
      </ScrollArea>

      <Fab label={t("home.addTransaction")} onPress={() => router.push("/(app)/add")} />
    </Screen>
  );
}

function periodLabel(t: Translate, period: PeriodInput): string {
  if (period.granularity === "custom") {
    return `${shortDate(period.range.from)} – ${shortDate(period.range.to)}`;
  }
  switch (period.granularity) {
    case "day":
      return dayHeading(t, period.anchor);
    case "week": {
      const window = periodWindow(period);
      return `${shortDate(window.from)} – ${shortDate(window.to)}`;
    }
    case "month": {
      const [year, month] = period.anchor.split("-");
      return monthTitle(Number(year), Number(month));
    }
    case "year":
      return period.anchor.slice(0, 4);
  }
}
