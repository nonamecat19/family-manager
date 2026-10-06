import { ScrollView, Text as NativeText, View } from "react-native";

import { AvatarPill } from "../actions/AvatarPill.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { DonutChart } from "../charts/DonutChart.tsx";
import { SplitBar } from "../charts/SplitBar.tsx";
import { StackedBarChart, type BarPoint } from "../charts/StackedBarChart.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { Badge } from "../data/Badge.tsx";
import { Divider } from "../layout/Divider.tsx";
import { Icon, iconOr } from "../icons.tsx";
import { Label } from "../text/Heading.tsx";
import { Text, TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { stepColor } from "./tint.ts";

export type FigureTone = "default" | "positive" | "negative";

export interface FigureItem {
  label: string;
  value: string;
  tone?: FigureTone;
}

export interface FiguresProps {
  items: readonly FigureItem[];
  framed?: boolean;
}

export function Figures({ items, framed = false }: FiguresProps) {
  const t = useTheme();
  const ink = (tone: FigureTone | undefined) => (tone === "negative" ? t.danger : tone === "positive" ? t.income : t.text);
  const row = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {items.map((item) => (
        <View key={item.label} style={{ flexGrow: 1, flexBasis: 90, minWidth: 0 }}>
          <Label>{item.label}</Label>
          <NativeText style={{ marginTop: 3, color: ink(item.tone), fontSize: 15, fontFamily: t.fonts?.medium, ...TABULAR }}>{item.value}</NativeText>
        </View>
      ))}
    </View>
  );
  if (!framed) return row;
  return <View style={{ borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface, padding: 16 }}>{row}</View>;
}

export interface PeriodStepperProps {
  label: string;
  prevLabel: string;
  nextLabel: string;
  onPrev: () => void;
  onNext: () => void;
  nextDisabled?: boolean;
  total?: string;
  subtitle?: string;
}

export function PeriodStepper({ label, prevLabel, nextLabel, onPrev, onNext, nextDisabled = false, total, subtitle }: PeriodStepperProps) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 6 }}>
      <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <IconButton icon="caret-left" label={prevLabel} onPress={onPrev} size={18} />
        <NativeText style={{ color: t.text, fontSize: 13.5, fontFamily: t.fonts?.medium }}>{label}</NativeText>
        <IconButton icon="caret-right" label={nextLabel} onPress={onNext} size={18} disabled={nextDisabled} />
      </View>
      {total ? <NativeText style={{ color: t.text, fontSize: 30, fontFamily: t.fonts?.display, ...TABULAR }}>{total}</NativeText> : null}
      {subtitle ? (
        <Text variant="caption" tone="muted">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

export interface MonthStepperProps {
  year: number;
  month: number;
  label: string;
  prevLabel: string;
  nextLabel: string;
  onChange: (year: number, month: number) => void;
  nextDisabled?: boolean;
  total?: string;
}

export function MonthStepper({ year, month, label, prevLabel, nextLabel, onChange, nextDisabled, total }: MonthStepperProps) {
  const step = (delta: number) => {
    const zero = year * 12 + (month - 1) + delta;
    onChange(Math.floor(zero / 12), (zero % 12) + 1);
  };
  return <PeriodStepper label={label} prevLabel={prevLabel} nextLabel={nextLabel} onPrev={() => step(-1)} onNext={() => step(1)} nextDisabled={nextDisabled} total={total} />;
}

export interface ScopeChoice {
  id: string;
  label: string;
  avatar?: { name: string; index: number };
}

export interface ScopeSwitcherProps {
  label: string;
  balance?: string;
  scopes: readonly ScopeChoice[];
  value: string;
  onChange: (id: string) => void;
  onExpand?: () => void;
}

export function ScopeSwitcher({ label, balance, scopes, value, onChange, onExpand }: ScopeSwitcherProps) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {onExpand ? (
        <Touchable label={label} onPress={onExpand} radius={t.radius.sm} style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" }}>
          <Text variant="note" tone="muted">
            {label}
          </Text>
          <Icon name="caret-down" size={14} color={t.muted} />
        </Touchable>
      ) : (
        <NativeText accessibilityRole="header" style={{ color: t.muted, fontSize: 13, fontFamily: t.fonts?.body }}>
          {label}
        </NativeText>
      )}
      {balance ? <NativeText style={{ color: t.text, fontSize: 34, lineHeight: 40, fontFamily: t.fonts?.display, ...TABULAR }}>{balance}</NativeText> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {scopes.map((scope) => (
          <AvatarPill key={scope.id} label={scope.label} selected={scope.id === value} onPress={() => onChange(scope.id)} avatar={scope.avatar} />
        ))}
      </ScrollView>
    </View>
  );
}

export interface SpendingSlice {
  id: string;
  label: string;
  value: number;
  valueText?: string;
  colorStep: number;
}

export interface SpendingDonutProps {
  label: string;
  slices: readonly SpendingSlice[];
  centerValue?: string;
  centerLabel?: string;
  size?: number;
  thickness?: number;
  legend?: boolean;
  onSelect?: (id: string) => void;
}

export function SpendingDonut({ label, slices, centerValue, centerLabel, size = 178, thickness = 34, legend = false, onSelect }: SpendingDonutProps) {
  const t = useTheme();
  return (
    <DonutChart
      label={label}
      size={size}
      thickness={thickness}
      legend={legend}
      centerValue={centerValue}
      centerLabel={centerLabel}
      segments={slices.map((slice) => ({ id: slice.id, label: slice.label, value: slice.value, valueText: slice.valueText, color: stepColor(t, slice.colorStep) }))}
      onSelect={onSelect ? (segment) => onSelect(segment.id) : undefined}
    />
  );
}

export interface SpendingBarsProps {
  label: string;
  points: readonly BarPoint[];
  series: readonly { id: string; label: string; colorStep: number }[];
  activeIndex?: number;
  formatValue?: (value: number) => string;
  height?: number;
}

export function SpendingBars({ label, points, series, activeIndex, formatValue, height = 170 }: SpendingBarsProps) {
  const t = useTheme();
  return (
    <StackedBarChart
      label={label}
      points={points}
      series={series.map((each) => ({ id: each.id, label: each.label, color: stepColor(t, each.colorStep) }))}
      activeIndex={activeIndex}
      formatValue={formatValue}
      height={height}
    />
  );
}

export interface MemberCardProps {
  name: string;
  index: number;
  meta: string;
  ownerLabel?: string;
  figures: readonly FigureItem[];
  onPress?: () => void;
}

export function MemberCard({ name, index, meta, ownerLabel, figures, onPress }: MemberCardProps) {
  const t = useTheme();
  const frame = { gap: 12, padding: 12, borderRadius: t.radius.md, borderWidth: 1, borderColor: ownerLabel ? t.accent.DEFAULT : t.divider, backgroundColor: t.surface };
  const body = (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Avatar name={name} index={index} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <NativeText numberOfLines={1} style={{ flexShrink: 1, color: t.text, fontSize: 14.5, fontFamily: t.fonts?.medium }}>
              {name}
            </NativeText>
            {ownerLabel ? <Badge label={ownerLabel} tone="accent" /> : null}
          </View>
          <NativeText numberOfLines={1} style={{ marginTop: 2, color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>
            {meta}
          </NativeText>
        </View>
        {onPress ? <Icon name="caret-right" size={14} color={t.muted} /> : null}
      </View>
      <Divider />
      <Figures items={figures} />
    </>
  );
  return onPress ? (
    <Touchable onPress={onPress} radius={t.radius.md} style={frame}>
      {body}
    </Touchable>
  ) : (
    <View style={frame}>{body}</View>
  );
}

export interface SplitMember {
  id: string;
  name: string;
  amount: string;
  value: number;
  colorStep: number;
}

export interface SplitCardProps {
  title: string;
  total: string;
  members: readonly SplitMember[];
  highlightId?: string;
}

export function SplitCard({ title, total, members, highlightId = "" }: SplitCardProps) {
  const t = useTheme();
  return (
    <View style={{ gap: 12, padding: 16, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <NativeText style={{ color: t.text, fontSize: 13.5, fontFamily: t.fonts?.medium }}>{title}</NativeText>
        <NativeText style={{ color: t.muted, fontSize: 12, fontFamily: t.fonts?.body, ...TABULAR }}>{total}</NativeText>
      </View>
      <SplitBar
        label={title}
        legend={false}
        parts={members.map((member) => ({ id: member.id, label: member.name, value: member.value, valueText: member.amount, color: stepColor(t, member.colorStep) }))}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        {members.map((member) => (
          <View key={member.id} style={{ minWidth: 110, flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: stepColor(t, member.colorStep) }} />
            <View>
              <NativeText style={{ color: highlightId === "" || member.id === highlightId ? t.text : t.muted, fontSize: 12.5, fontFamily: t.fonts?.medium }}>{member.name}</NativeText>
              <NativeText style={{ color: t.text, fontSize: 15, fontFamily: t.fonts?.body, ...TABULAR }}>{member.amount}</NativeText>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export interface GroupSplit {
  id: string;
  name: string;
  total: string;
  parts: readonly { id: string; label: string; value: number; valueText?: string; colorStep: number }[];
}

export interface GroupSplitCardProps {
  groups: readonly GroupSplit[];
}

export function GroupSplitCard({ groups }: GroupSplitCardProps) {
  const t = useTheme();
  return (
    <View style={{ gap: 16, padding: 16, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface }}>
      {groups.map((group) => (
        <View key={group.id} style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
            <NativeText style={{ color: t.text, fontSize: 12.5, fontFamily: t.fonts?.medium }}>{group.name}</NativeText>
            <NativeText style={{ color: t.muted, fontSize: 12.5, fontFamily: t.fonts?.body, ...TABULAR }}>{group.total}</NativeText>
          </View>
          <SplitBar
            label={group.name}
            height={8}
            legend={false}
            parts={group.parts.map((part) => ({ id: part.id, label: part.label, value: part.value, valueText: part.valueText, color: stepColor(t, part.colorStep) }))}
          />
        </View>
      ))}
    </View>
  );
}

export interface InsightCardProps {
  title: string;
  body?: string;
  icon?: string | null;
}

export function InsightCard({ title, body, icon }: InsightCardProps) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 16, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface }}>
      <Icon name={iconOr(icon, "trend-up")} size={18} color={t.accent[700]} />
      <View style={{ flex: 1, gap: 2 }}>
        <NativeText style={{ color: t.text, fontSize: 13, fontFamily: t.fonts?.medium }}>{title}</NativeText>
        {body ? (
          <Text variant="caption" tone="muted">
            {body}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
