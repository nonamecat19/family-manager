import type { ReactNode } from "react";
import { Text as NativeText, View } from "react-native";

import { BudgetBar } from "../charts/BudgetBar.tsx";
import { DonutChart } from "../charts/DonutChart.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { Icon, iconOr } from "../icons.tsx";
import { Label } from "../text/Heading.tsx";
import { TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { IconBubble } from "./IconBubble.tsx";
import { stepColor } from "./tint.ts";

function Small({ children, tone = "muted", size = 11, lines }: { children: ReactNode; tone?: "muted" | "text" | "danger" | "accent"; size?: number; lines?: number }) {
  const t = useTheme();
  const color = tone === "text" ? t.text : tone === "danger" ? t.danger : tone === "accent" ? t.accent[700] : t.muted;
  return (
    <NativeText numberOfLines={lines} style={{ color, fontSize: size, fontFamily: t.fonts?.body, ...TABULAR }}>
      {children}
    </NativeText>
  );
}

export interface GalleryItemProps {
  title: string;
  size: string;
  children: ReactNode;
}

export function GalleryItem({ title, size, children }: GalleryItemProps) {
  const t = useTheme();
  return (
    <View style={{ flexGrow: 1, flexBasis: 160, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 2 }}>
        <Label>{title}</Label>
        <Small>{size}</Small>
      </View>
      <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface, padding: 12 }}>{children}</View>
    </View>
  );
}

export interface QuickAddPreviewProps {
  ownerLabel: string;
  otherLabel: string;
  templates: readonly { id: string; label: string; icon?: string | null; amount: string }[];
}

export function QuickAddPreview({ ownerLabel, otherLabel, templates }: QuickAddPreviewProps) {
  const t = useTheme();
  const cell = (key: string, icon: string | null | undefined, label: string, amount: string, highlighted: boolean) => (
    <View
      key={key}
      style={{ flex: 1, alignItems: "center", borderRadius: 10, borderWidth: 1, borderColor: highlighted ? t.accent[700] : t.divider, paddingVertical: 8, paddingHorizontal: 3, gap: 2 }}
    >
      <Icon name={iconOr(icon)} size={19} color={highlighted ? t.accent[700] : t.muted} />
      <Small tone={highlighted ? "accent" : "muted"} size={10} lines={1}>
        {label}
      </Small>
      <Small size={10}>{amount}</Small>
    </View>
  );
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Small>{ownerLabel}</Small>
        <Icon name="arrow-clockwise" size={12} color={t.muted} />
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {templates.map((template, index) => cell(template.id, template.icon, template.label, template.amount, index === 0))}
        {cell("other", "plus", otherLabel, "—", false)}
        {Array.from({ length: Math.max(3 - templates.length, 0) }, (_, index) => (
          <View key={`spacer-${index}`} style={{ flex: 1 }} />
        ))}
      </View>
    </View>
  );
}

export interface MonthPreviewProps {
  label: string;
  total: string;
  slices: readonly { id: string; value: number }[];
  overspentLabel?: string;
}

export function MonthPreview({ label, total, slices, overspentLabel }: MonthPreviewProps) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <DonutChart
        label={label}
        size={52}
        thickness={11}
        legend={false}
        segments={slices.map((slice, index) => ({ id: slice.id, label: slice.id, value: slice.value, color: stepColor(t, index) }))}
      />
      <View style={{ flex: 1 }}>
        <Small size={10}>{label}</Small>
        <Small tone="text" size={15}>
          {total}
        </Small>
        {overspentLabel ? (
          <Small tone="danger" size={10}>
            {overspentLabel}
          </Small>
        ) : null}
      </View>
    </View>
  );
}

export interface CategoryPreviewProps {
  emptyLabel: string;
  category?: { name: string; icon?: string | null; colorStep: number; amount: string } | null;
}

export function CategoryPreview({ emptyLabel, category }: CategoryPreviewProps) {
  if (!category) return <Small>{emptyLabel}</Small>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <IconBubble icon={category.icon} colorStep={category.colorStep} size={28} />
      <View style={{ flex: 1 }}>
        <Small size={10} lines={1}>
          {category.name}
        </Small>
        <Small tone="text" size={13.5}>
          {category.amount}
        </Small>
      </View>
    </View>
  );
}

export interface BudgetsAndFamilyPreviewProps {
  emptyLabel: string;
  budgets: readonly { id: string; label: string; spent: number; limit: number; valueText: string }[];
  members: readonly { id: string; name: string; amount: string }[];
}

export function BudgetsAndFamilyPreview({ emptyLabel, budgets, members }: BudgetsAndFamilyPreviewProps) {
  const t = useTheme();
  if (budgets.length === 0 && members.length === 0) return <Small>{emptyLabel}</Small>;
  return (
    <View style={{ gap: 12 }}>
      {budgets.length > 0 ? (
        <View style={{ gap: 8 }}>
          {budgets.map((budget) => (
            <BudgetBar key={budget.id} label={budget.label} spent={budget.spent} limit={budget.limit} valueText={budget.valueText} height={5} />
          ))}
        </View>
      ) : null}
      {members.length > 0 ? (
        <View style={{ gap: 6, paddingTop: budgets.length > 0 ? 12 : 0, borderTopWidth: budgets.length > 0 ? 1 : 0, borderTopColor: t.divider }}>
          {members.map((member, index) => (
            <View key={member.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Avatar name={member.name} index={index} size={20} />
              <View style={{ flex: 1 }}>
                <Small lines={1}>{member.name}</Small>
              </View>
              <Small tone="text">{member.amount}</Small>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export interface RecentPreviewProps {
  emptyLabel: string;
  lines: readonly { id: string; label: string; amount: string }[];
}

export function RecentPreview({ emptyLabel, lines }: RecentPreviewProps) {
  const t = useTheme();
  if (lines.length === 0) return <Small>{emptyLabel}</Small>;
  return (
    <View style={{ gap: 8 }}>
      {lines.map((line, index) => (
        <View key={line.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: stepColor(t, index) }} />
          <View style={{ flex: 1 }}>
            <Small size={11.5} lines={1}>
              {line.label}
            </Small>
          </View>
          <Small tone="text" size={11.5}>
            {line.amount}
          </Small>
        </View>
      ))}
    </View>
  );
}

export interface AccountsPreviewProps {
  emptyLabel: string;
  accounts: readonly { id: string; name: string; balance: string; negative?: boolean }[];
}

export function AccountsPreview({ emptyLabel, accounts }: AccountsPreviewProps) {
  if (accounts.length === 0) return <Small>{emptyLabel}</Small>;
  return (
    <View style={{ flexDirection: "row", gap: 16 }}>
      {accounts.map((account) => (
        <View key={account.id} style={{ flex: 1 }}>
          <Small size={10} lines={1}>
            {account.name}
          </Small>
          <Small tone={account.negative ? "danger" : "text"} size={12.5}>
            {account.balance}
          </Small>
        </View>
      ))}
    </View>
  );
}
