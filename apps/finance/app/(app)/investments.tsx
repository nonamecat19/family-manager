import { fromWire } from "@fm/api";
import { useFinanceSettings, useInvestments } from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Figures, InvestmentForm, PlanDetail, PlanRow, PlanSection, type FigureTone } from "@fm/ui/finance";
import { EmptyState, Fab, GateMessage, Loading, Screen, ScreenHeader, ScrollBody, SettingsList, SettingsToggleRow, Sheet, Text } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { shortDate } from "@/components/kit/format.ts";
import { formatMoney, formatPercent } from "@/components/kit/money.ts";
import { kindChoices, kindLabel, kindMeta, useInvestmentDetail, useNewInvestment } from "@/hooks/investments.ts";
import { useLoadError } from "@/hooks/loadError.ts";

function toneOf(minor: number): FigureTone {
  return minor < 0 ? "negative" : minor > 0 ? "positive" : "default";
}

export default function InvestmentsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const settings = useFinanceSettings();
  const investments = useInvestments(showArchived);

  const currency = settings.data?.baseCurrencyCode || "UAH";
  const list = investments.data ?? [];
  const selected = list.find((each) => each.id === selectedId) ?? null;

  const inBase = list.filter((each) => !each.archived && (each.invested?.currencyCode || currency) === currency);
  const investedTotal = inBase.reduce((sum, each) => sum + Number(each.invested?.amountMinor ?? 0), 0);
  const valueTotal = inBase.reduce((sum, each) => sum + Number(each.currentValue?.amountMinor ?? 0), 0);
  const profitTotal = valueTotal - investedTotal;
  const money = (minor: number) => ({ amountMinor: minor, currencyCode: currency });

  const draft = useNewInvestment(creating, () => setCreating(false));
  const detail = useInvestmentDetail(selected, currency, () => setSelectedId(null));
  const kinds = kindChoices(t);

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("investments.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        {investments.isPending ? (
          <Loading label={t("common.loadingEllipsis")} />
        ) : investments.isError ? (
          <GateMessage {...loadError(investments.error, () => void investments.refetch())} />
        ) : list.length === 0 ? (
          <EmptyState
            title={t("investments.emptyTitle")}
            body={t("investments.emptyBody")}
            action={{ label: t("investments.new"), onPress: () => setCreating(true) }}
          />
        ) : (
          <>
            <Figures
              framed
              items={[
                { label: t("investments.invested"), value: formatMoney(money(investedTotal)) },
                { label: t("investments.value"), value: formatMoney(money(valueTotal)) },
                {
                  label: t("investments.profit"),
                  value:
                    investedTotal > 0
                      ? `${formatMoney(money(profitTotal))} · ${formatPercent(profitTotal / investedTotal)}`
                      : formatMoney(money(profitTotal)),
                  tone: toneOf(profitTotal),
                },
              ]}
            />
            <PlanSection title={t("investments.portfolio")}>
              {list.map((investment, index) => {
                const profit = Number(investment.profit?.amountMinor ?? 0);
                return (
                  <PlanRow
                    key={investment.id}
                    title={investment.name}
                    subtitle={
                      investment.valueUpdatedOn
                        ? t("investments.rowMeta", { kind: kindLabel(t, investment.kind), date: shortDate(investment.valueUpdatedOn) })
                        : kindLabel(t, investment.kind)
                    }
                    icon={kindMeta(investment.kind).icon}
                    colorStep={index}
                    amount={formatMoney(fromWire(investment.currentValue, currency))}
                    note={
                      Number(investment.invested?.amountMinor ?? 0) > 0
                        ? `${profit >= 0 ? "+" : ""}${formatPercent(investment.profitBps / 10000)}`
                        : t("investments.noContributions")
                    }
                    onPress={() => setSelectedId(investment.id)}
                    divider={index < list.length - 1}
                  />
                );
              })}
            </PlanSection>
            <SettingsList>
              <SettingsToggleRow label={t("investments.showArchived")} value={showArchived} onValueChange={setShowArchived} />
            </SettingsList>
            <Text variant="caption" tone="muted">
              {t("investments.hint")}
            </Text>
          </>
        )}
      </ScrollBody>

      <Fab label={t("investments.new")} onPress={() => setCreating(true)} />

      <Sheet visible={creating} onClose={() => setCreating(false)} title={t("investments.new")} scroll>
        <InvestmentForm
          strings={{ name: t("investments.name"), kind: t("investments.kind"), hint: t("investments.createHint"), save: t("common.save") }}
          name={draft.name}
          onChangeName={draft.setName}
          kinds={kinds}
          kind={draft.kind}
          onKind={draft.setKind}
          error={draft.error}
          busy={draft.busy}
          onSave={draft.save}
        />
      </Sheet>

      <Sheet visible={selected !== null} onClose={() => setSelectedId(null)} title={selected?.name ?? ""} scroll>
        {selected ? (
          <PlanDetail
            figures={[
              { label: t("investments.invested"), value: formatMoney(fromWire(selected.invested, detail.code)) },
              {
                label: t("investments.profit"),
                value: formatMoney(fromWire(selected.profit, detail.code)),
                tone: Number(selected.profit?.amountMinor ?? 0) < 0 ? "negative" : "positive",
              },
            ]}
            action={{
              label: t("investments.contribute"),
              tone: "primary",
              onPress: () => {
                setSelectedId(null);
                router.push({ pathname: "/(app)/add", params: { categoryId: selected.categoryId } });
              },
            }}
            footer={[
              { label: selected.archived ? t("investments.unarchive") : t("investments.archive"), onPress: detail.toggleArchived },
              { label: t("common.delete"), onPress: detail.confirmDelete, tone: "danger" },
            ]}
            busy={detail.busy}
          >
            <InvestmentForm
              strings={{ name: t("investments.name"), kind: t("investments.kind"), currentValue: t("investments.currentValue"), save: t("common.save") }}
              name={detail.name}
              onChangeName={detail.setName}
              kinds={kinds}
              kind={detail.kind}
              onKind={detail.setKind}
              value={{ text: detail.valueText, onChange: detail.setValueText, currency: detail.code }}
              error={detail.error}
              busy={detail.busy}
              onSave={detail.save}
            />
          </PlanDetail>
        ) : null}
      </Sheet>
    </Screen>
  );
}
