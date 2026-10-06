import type { ReactNode } from "react";
import { Text as NativeText, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { Stack } from "../layout/Box.tsx";
import { Label } from "../text/Heading.tsx";
import { Text, TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { AmountRow } from "./AmountRow.tsx";
import { ChipGroup } from "./FilterForm.tsx";
import { IconBubble } from "./IconBubble.tsx";
import { stepTint, TINT_STEPS } from "./tint.ts";

export interface GridItem {
  id: string;
  label: string;
  icon?: string | null;
  colorStep?: number;
}

export interface CategoryIconGridProps {
  items: readonly GridItem[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onLongPress?: (id: string) => void;
  columns?: number;
  more?: { label: string; onPress: () => void };
}

export function CategoryIconGrid({ items, selectedId, onSelect, onLongPress, columns = 4, more }: CategoryIconGridProps) {
  const t = useTheme();
  const width: `${number}%` = `${100 / columns}%`;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      {items.map((item, index) => {
        const selected = item.id === selectedId;
        return (
          <Touchable
            key={item.id}
            label={item.label}
            selected={selected}
            onPress={() => onSelect(item.id)}
            onLongPress={onLongPress ? () => onLongPress(item.id) : undefined}
            radius={t.radius.md}
            style={{ width, alignItems: "center", paddingVertical: 8, gap: 6 }}
          >
            <View style={{ padding: 2, borderRadius: 999, borderWidth: 2, borderColor: selected ? t.accent.DEFAULT : "transparent" }}>
              <IconBubble icon={item.icon} colorStep={item.colorStep ?? index} size={42} />
            </View>
            <NativeText
              numberOfLines={1}
              style={{ textAlign: "center", fontSize: 12, color: selected ? t.text : t.muted, fontFamily: selected ? t.fonts?.bold : t.fonts?.body }}
            >
              {item.label}
            </NativeText>
          </Touchable>
        );
      })}
      {more ? (
        <Touchable label={more.label} onPress={more.onPress} radius={t.radius.md} style={{ width, alignItems: "center", paddingVertical: 8, gap: 6 }}>
          <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", borderWidth: 1, borderStyle: "dashed", borderColor: t.neutral[500] }}>
            <Icon name="dots-three" size={20} color={t.muted} />
          </View>
          <NativeText numberOfLines={1} style={{ textAlign: "center", fontSize: 12, color: t.muted, fontFamily: t.fonts?.body }}>
            {more.label}
          </NativeText>
        </Touchable>
      ) : null}
    </View>
  );
}

export interface GroupCardProps {
  name: string;
  icon?: string | null;
  colorStep: number;
  meta: string;
  expanded: boolean;
  onToggle: () => void;
  categories: readonly GridItem[];
  addLabel: string;
  onAddCategory: () => void;
  onSelectCategory: (id: string) => void;
  onLongPressCategory?: (id: string) => void;
  editLabel?: string;
  onEdit?: () => void;
}

export function GroupCard({
  name,
  icon,
  colorStep,
  meta,
  expanded,
  onToggle,
  categories,
  addLabel,
  onAddCategory,
  onSelectCategory,
  onLongPressCategory,
  editLabel,
  onEdit,
}: GroupCardProps) {
  const t = useTheme();
  return (
    <View style={{ overflow: "hidden", borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Touchable
          expanded={expanded}
          onPress={onToggle}
          radius={0}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 12, padding: 12 }}
        >
          <IconBubble icon={icon} colorStep={colorStep} size={34} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <NativeText numberOfLines={1} style={{ color: t.text, fontSize: 14.5, fontFamily: t.fonts?.medium }}>
              {name}
            </NativeText>
            <NativeText numberOfLines={1} style={{ marginTop: 2, color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>
              {meta}
            </NativeText>
          </View>
          <Icon name={expanded ? "caret-up" : "caret-down"} size={14} color={t.muted} />
        </Touchable>
        {onEdit ? <IconButton icon="pencil-simple" label={editLabel ?? name} size={16} onPress={onEdit} /> : null}
      </View>
      {expanded ? (
        <View style={{ paddingHorizontal: 8, paddingBottom: 12 }}>
          <CategoryIconGrid
            items={categories}
            onSelect={onSelectCategory}
            onLongPress={onLongPressCategory}
            more={{ label: addLabel, onPress: onAddCategory }}
          />
        </View>
      ) : null}
    </View>
  );
}

export interface HomeGroupCardProps {
  name: string;
  icon?: string | null;
  colorStep: number;
  amount: string;
  meta?: string;
  caption?: string;
  budget?: { spent: number; limit: number; over: boolean };
  onPress?: () => void;
}

export function HomeGroupCard({ name, icon, colorStep, amount, meta, caption, budget, onPress }: HomeGroupCardProps) {
  const t = useTheme();
  const ratio = budget && budget.limit > 0 ? Math.min(Math.max(budget.spent, 0) / budget.limit, 1) : 0;
  const body = (
    <>
      <IconBubble icon={icon} colorStep={colorStep} size={34} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <NativeText numberOfLines={1} style={{ color: t.text, fontSize: 14.5, fontFamily: t.fonts?.medium }}>
          {name}
        </NativeText>
        {budget ? (
          <View style={{ marginTop: 6, width: 120, height: 3, borderRadius: 2, overflow: "hidden", backgroundColor: t.neutral[200] }}>
            <View style={{ width: `${Math.round(ratio * 100)}%`, height: 3, backgroundColor: budget.over ? t.danger : t.accent.DEFAULT }} />
          </View>
        ) : meta ? (
          <NativeText numberOfLines={1} style={{ marginTop: 2, color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>
            {meta}
          </NativeText>
        ) : null}
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <NativeText style={{ color: t.text, fontSize: 14.5, fontFamily: t.fonts?.semibold, ...TABULAR }}>{amount}</NativeText>
        {caption ? (
          <NativeText style={{ marginTop: 2, color: budget?.over ? t.danger : t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>{caption}</NativeText>
        ) : null}
      </View>
      <Icon name="caret-right" size={13} color={t.muted} />
    </>
  );
  const frame = { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, padding: 12, borderRadius: t.radius.md, borderWidth: 1, borderColor: t.divider, backgroundColor: t.surface };
  return onPress ? (
    <Touchable onPress={onPress} radius={t.radius.md} style={frame}>
      {body}
    </Touchable>
  ) : (
    <View style={frame}>{body}</View>
  );
}

function IconChoices({ label, icons, value, onChange, colorStep }: { label: string; icons: readonly IconName[]; value: string; onChange: (icon: IconName) => void; colorStep: number }) {
  const t = useTheme();
  return (
    <Stack gap="sm">
      <Label>{label}</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {icons.map((option) => (
          <Touchable key={option} label={option} selected={value === option} onPress={() => onChange(option)} radius={999} style={{ opacity: value === option ? 1 : 0.45, borderRadius: 999 }}>
            <View style={{ borderRadius: 999, borderWidth: 2, borderColor: value === option ? t.accent.DEFAULT : "transparent" }}>
              <IconBubble icon={option} colorStep={colorStep} size={36} />
            </View>
          </Touchable>
        ))}
      </View>
    </Stack>
  );
}

function DangerZone({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={{ marginTop: 8, gap: 8, borderTopWidth: 1, borderTopColor: t.divider, paddingTop: 12 }}>{children}</View>;
}

export interface GroupFormStrings {
  name: string;
  icon: string;
  color: string;
  colorLabel: (step: number) => string;
  monthlyBudget: string;
  budgetHint: string;
  save: string;
  moveTo: string;
  delete: string;
}

export interface GroupFormProps {
  strings: GroupFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  icon: string;
  icons: readonly IconName[];
  onIcon: (icon: IconName) => void;
  colorStep: number;
  onColorStep: (step: number) => void;
  limit: string;
  onChangeLimit: (value: string) => void;
  currency: string;
  targets: readonly { id: string; label: string }[];
  targetId: string;
  onTarget: (id: string) => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
  onDelete: () => void;
}

export function GroupForm({
  strings,
  name,
  onChangeName,
  icon,
  icons,
  onIcon,
  colorStep,
  onColorStep,
  limit,
  onChangeLimit,
  currency,
  targets,
  targetId,
  onTarget,
  error,
  busy = false,
  onSave,
  onDelete,
}: GroupFormProps) {
  const t = useTheme();
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={name} onChangeText={onChangeName} autoCapitalize="sentences" />
      <IconChoices label={strings.icon} icons={icons} value={icon} onChange={onIcon} colorStep={colorStep} />
      <Stack gap="sm">
        <Label>{strings.color}</Label>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {Array.from({ length: TINT_STEPS }, (_, step) => {
            const tint = stepTint(t, step);
            return (
              <Touchable
                key={step}
                label={strings.colorLabel(step + 1)}
                selected={colorStep === step}
                onPress={() => onColorStep(step)}
                radius={999}
                style={{ width: 30, height: 30, borderRadius: 999, backgroundColor: tint.bg, borderWidth: colorStep === step ? 2 : 0, borderColor: tint.fg }}
              >
                {null}
              </Touchable>
            );
          })}
        </View>
      </Stack>
      <Stack gap="sm">
        <Label>{strings.monthlyBudget}</Label>
        <AmountRow label={strings.monthlyBudget} value={limit} onChangeValue={onChangeLimit} currency={currency} />
        <Text variant="caption" tone="muted" align="center">
          {strings.budgetHint}
        </Text>
      </Stack>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button title={strings.save} onPress={onSave} disabled={busy} />
      <DangerZone>
        {targets.length > 0 ? <ChipGroup title={strings.moveTo} options={targets} selected={[targetId]} onToggle={onTarget} /> : null}
        <Button title={strings.delete} tone="danger" onPress={onDelete} disabled={busy} />
      </DangerZone>
    </Stack>
  );
}

export interface CategoryFormStrings {
  name: string;
  icon: string;
  group: string;
  save: string;
  moveTo: string;
  moveHint: string;
  delete: string;
}

export interface CategoryFormProps {
  strings: CategoryFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  icon: string;
  icons: readonly IconName[];
  onIcon: (icon: IconName) => void;
  colorStep: number;
  groups: readonly { id: string; label: string }[];
  groupId: string;
  onGroup: (id: string) => void;
  targets: readonly { id: string; label: string }[];
  targetId: string;
  onTarget: (id: string) => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
  onDelete: () => void;
}

export function CategoryForm({
  strings,
  name,
  onChangeName,
  icon,
  icons,
  onIcon,
  colorStep,
  groups,
  groupId,
  onGroup,
  targets,
  targetId,
  onTarget,
  error,
  busy = false,
  onSave,
  onDelete,
}: CategoryFormProps) {
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={name} onChangeText={onChangeName} autoCapitalize="sentences" />
      <IconChoices label={strings.icon} icons={icons} value={icon} onChange={onIcon} colorStep={colorStep} />
      <ChipGroup title={strings.group} options={groups} selected={[groupId]} onToggle={onGroup} />
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button title={strings.save} onPress={onSave} disabled={busy} />
      <DangerZone>
        <ChipGroup title={strings.moveTo} options={targets} selected={[targetId]} onToggle={onTarget} />
        <Text variant="caption" tone="muted">
          {strings.moveHint}
        </Text>
        <Button title={strings.delete} tone="danger" onPress={onDelete} disabled={busy} />
      </DangerZone>
    </Stack>
  );
}
