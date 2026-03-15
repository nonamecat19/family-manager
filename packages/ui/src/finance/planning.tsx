import type { ReactNode } from "react";
import { Text as NativeText, View } from "react-native";

import { Button, type ButtonTone } from "../actions/Button.tsx";
import { Chip } from "../actions/Chip.tsx";
import { SegTabs } from "../actions/SegTabs.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { Divider } from "../layout/Divider.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Icon } from "../icons.tsx";
import { Inline, Stack } from "../layout/Box.tsx";
import { SettingsToggleRow } from "../settings/Settings.tsx";
import { Label } from "../text/Heading.tsx";
import { Text, TABULAR } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { AmountRow } from "./AmountRow.tsx";
import { IconBubble } from "./IconBubble.tsx";
import { Figures, type FigureItem } from "./insights.tsx";

export interface PlanSectionProps {
  title?: string;
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}

export function PlanSection({ title, action, children }: PlanSectionProps) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {title || action ? (
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
          {title ? <Label>{title}</Label> : <View />}
          {action ? <Button title={action.label} tone="link" size="sm" onPress={action.onPress} /> : null}
        </View>
      ) : null}
      <View style={{ overflow: "hidden", borderRadius: t.radius.lg, backgroundColor: t.surface, borderWidth: 1, borderColor: t.divider }}>{children}</View>
    </View>
  );
}

export interface PlanRowProps {
  title: string;
  subtitle?: string;
  icon?: string | null;
  colorStep?: number;
  amount?: string;
  note?: string;
  progress?: number;
  chevron?: boolean;
  actions?: readonly { label: string; onPress: () => void }[];
  onPress?: () => void;
  onLongPress?: () => void;
  divider?: boolean;
  testID?: string;
}

export function PlanRow({ title, subtitle, icon, colorStep = 0, amount, note, progress, chevron = false, actions, onPress, onLongPress, divider = true, testID }: PlanRowProps) {
  const t = useTheme();
  const body = (
    <>
      <IconBubble icon={icon} colorStep={colorStep} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <NativeText numberOfLines={1} style={{ color: t.text, fontSize: 14.5, fontFamily: t.fonts?.medium }}>
          {title}
        </NativeText>
        {subtitle ? (
          <NativeText numberOfLines={1} style={{ marginTop: 2, color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>
            {subtitle}
          </NativeText>
        ) : null}
      </View>
      {amount || note ? (
        <View style={{ alignItems: "flex-end" }}>
          {amount ? <NativeText style={{ color: t.text, fontSize: 14.5, fontFamily: t.fonts?.semibold, ...TABULAR }}>{amount}</NativeText> : null}
          {note ? <NativeText style={{ marginTop: 2, color: t.muted, fontSize: 12, fontFamily: t.fonts?.body }}>{note}</NativeText> : null}
        </View>
      ) : null}
      {chevron ? <Icon name="caret-right" size={16} color={t.muted} /> : null}
    </>
  );
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 12, paddingHorizontal: 16, paddingVertical: 12 };
  return (
    <View>
      {onPress || onLongPress ? (
        <Touchable testID={testID} onPress={onPress} onLongPress={onLongPress} radius={0} style={row}>
          {body}
        </Touchable>
      ) : (
        <View testID={testID} style={row}>
          {body}
        </View>
      )}
      {progress !== undefined ? (
        <View style={{ marginHorizontal: 16, marginBottom: 10, height: 5, borderRadius: 3, overflow: "hidden", backgroundColor: t.neutral[200] }}>
          <View style={{ height: 5, width: `${Math.round(Math.min(Math.max(progress, 0), 1) * 100)}%`, backgroundColor: t.accent.DEFAULT }} />
        </View>
      ) : null}
      {actions && actions.length > 0 ? (
        <Inline gap="sm" paddingX="lg">
          {actions.map((action) => (
            <Button key={action.label} title={action.label} tone="quiet" size="sm" onPress={action.onPress} />
          ))}
        </Inline>
      ) : null}
      {actions && actions.length > 0 ? <View style={{ height: 8 }} /> : null}
      {divider ? <Divider /> : null}
    </View>
  );
}

export interface PlanAction {
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
  disabled?: boolean;
}

export interface PlanDetailProps {
  figures: readonly FigureItem[];
  status?: string;
  action?: PlanAction;
  children?: ReactNode;
  footer: readonly PlanAction[];
  busy?: boolean;
}

export function PlanDetail({ figures, status, action, children, footer, busy = false }: PlanDetailProps) {
  const t = useTheme();
  return (
    <Stack gap="md">
      <Figures items={figures} />
      {status ? (
        <Text variant="caption" tone="muted">
          {status}
        </Text>
      ) : null}
      {action ? <Button title={action.label} tone={action.tone ?? "quiet"} onPress={action.onPress} disabled={action.disabled} /> : null}
      {children}
      {footer.length > 0 ? (
        <View style={{ marginTop: 8, gap: 8, borderTopWidth: 1, borderTopColor: t.divider, paddingTop: 12 }}>
          {footer.map((each) => (
            <Button key={each.label} title={each.label} tone={each.tone ?? "quiet"} onPress={each.onPress} disabled={busy} />
          ))}
        </View>
      ) : null}
    </Stack>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack gap="sm">
      <Label>{label}</Label>
      {children}
    </Stack>
  );
}

function Choices({ options, value, onChange }: { options: readonly { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <Inline gap="sm" wrap>
      {options.map((option) => (
        <Chip key={option.id} label={option.label} active={option.id === value} onPress={() => onChange(option.id)} />
      ))}
    </Inline>
  );
}

function Footer({ error, save, busy, onSave }: { error?: string | null; save: string; busy: boolean; onSave: () => void }) {
  return (
    <>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button title={save} onPress={onSave} disabled={busy} />
    </>
  );
}

function SurfaceToggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (next: boolean) => void; hint?: string }) {
  const t = useTheme();
  return (
    <View style={{ borderRadius: t.radius.md, backgroundColor: t.surface, paddingHorizontal: 12, paddingBottom: hint ? 8 : 0 }}>
      <SettingsToggleRow label={label} value={value} onValueChange={onChange} />
      {hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export interface InstallmentFormStrings {
  name: string;
  total: string;
  months: string;
  monthly: string;
  purchasedOn: string;
  firstDueOn: string;
  firstDueHint: string;
  account: string;
  save: string;
}

export interface InstallmentFormProps {
  strings: InstallmentFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  total: string;
  onChangeTotal: (value: string) => void;
  currency: string;
  months: string;
  onChangeMonths: (value: string) => void;
  presets: readonly number[];
  monthly: string;
  onChangeMonthly: (value: string) => void;
  monthlyPlaceholder: string;
  purchasedOn: string;
  onChangePurchasedOn: (value: string) => void;
  firstDueOn: string;
  onChangeFirstDueOn: (value: string) => void;
  accountName?: string;
  onPickAccount: () => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

export function InstallmentForm(props: InstallmentFormProps) {
  const { strings } = props;
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={props.name} onChangeText={props.onChangeName} autoCapitalize="sentences" />
      <Labelled label={strings.total}>
        <AmountRow label={strings.total} value={props.total} onChangeValue={props.onChangeTotal} currency={props.currency} />
      </Labelled>
      <Labelled label={strings.months}>
        <Choices
          options={props.presets.map((preset) => ({ id: String(preset), label: String(preset) }))}
          value={props.months}
          onChange={props.onChangeMonths}
        />
        <TextField accessibilityLabel={strings.months} value={props.months} onChangeText={props.onChangeMonths} keyboardType="number-pad" inputMode="numeric" />
      </Labelled>
      <TextField
        label={strings.monthly}
        value={props.monthly}
        onChangeText={props.onChangeMonthly}
        keyboardType="decimal-pad"
        inputMode="decimal"
        placeholder={props.monthlyPlaceholder}
      />
      <TextField label={strings.purchasedOn} value={props.purchasedOn} onChangeText={props.onChangePurchasedOn} />
      <TextField label={strings.firstDueOn} value={props.firstDueOn} onChangeText={props.onChangeFirstDueOn} />
      <Text variant="caption" tone="muted">
        {strings.firstDueHint}
      </Text>
      <Button title={props.accountName ?? strings.account} tone="quiet" onPress={props.onPickAccount} />
      <Footer error={props.error} save={strings.save} busy={props.busy ?? false} onSave={props.onSave} />
    </Stack>
  );
}

export interface InstallmentEditStrings {
  name: string;
  monthly: string;
  nextDue: string;
  save: string;
}

export interface InstallmentEditFormProps {
  strings: InstallmentEditStrings;
  name: string;
  onChangeName: (value: string) => void;
  monthly: string;
  onChangeMonthly: (value: string) => void;
  nextDue: string;
  onChangeNextDue: (value: string) => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

export function InstallmentEditForm({ strings, name, onChangeName, monthly, onChangeMonthly, nextDue, onChangeNextDue, error, busy = false, onSave }: InstallmentEditFormProps) {
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={name} onChangeText={onChangeName} />
      <TextField label={strings.monthly} value={monthly} onChangeText={onChangeMonthly} keyboardType="decimal-pad" inputMode="decimal" />
      <TextField label={strings.nextDue} value={nextDue} onChangeText={onChangeNextDue} />
      <Footer error={error} save={strings.save} busy={busy} onSave={onSave} />
    </Stack>
  );
}

export interface InvestmentFormStrings {
  name: string;
  kind: string;
  hint?: string;
  currentValue?: string;
  save: string;
}

export interface InvestmentFormProps {
  strings: InvestmentFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  kinds: readonly { id: string; label: string }[];
  kind: string;
  onKind: (id: string) => void;
  value?: { text: string; onChange: (value: string) => void; currency: string };
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

export function InvestmentForm({ strings, name, onChangeName, kinds, kind, onKind, value, error, busy = false, onSave }: InvestmentFormProps) {
  return (
    <Stack gap="md">
      {value && strings.currentValue ? (
        <Labelled label={strings.currentValue}>
          <AmountRow label={strings.currentValue} value={value.text} onChangeValue={value.onChange} currency={value.currency} />
        </Labelled>
      ) : null}
      <TextField label={strings.name} value={name} onChangeText={onChangeName} autoCapitalize="sentences" />
      <Labelled label={strings.kind}>
        <Choices options={kinds} value={kind} onChange={onKind} />
      </Labelled>
      {strings.hint ? (
        <Text variant="caption" tone="muted">
          {strings.hint}
        </Text>
      ) : null}
      <Footer error={error} save={strings.save} busy={busy} onSave={onSave} />
    </Stack>
  );
}

export interface SubscriptionFormStrings {
  name: string;
  amount: string;
  frequency: string;
  nMonths: string;
  dayOfMonth: string;
  dayOfMonthHint?: string;
  nextDue: string;
  endOn: string;
  autoPost: string;
  autoPostHint?: string;
  account?: string;
  save: string;
}

export interface SubscriptionFormProps {
  strings: SubscriptionFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  amount: string;
  onChangeAmount: (value: string) => void;
  currency: string;
  frequencies: readonly { id: string; label: string }[];
  frequency: string;
  onFrequency: (id: string) => void;
  showMonths: boolean;
  months: string;
  onChangeMonths: (value: string) => void;
  dayOfMonth: string;
  onChangeDayOfMonth: (value: string) => void;
  nextDue: string;
  onChangeNextDue: (value: string) => void;
  endOn: string;
  onChangeEndOn: (value: string) => void;
  endOnPlaceholder: string;
  autoPost: boolean;
  onAutoPost: (value: boolean) => void;
  accountName?: string;
  onPickAccount?: () => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

export function SubscriptionForm(props: SubscriptionFormProps) {
  const { strings } = props;
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={props.name} onChangeText={props.onChangeName} autoCapitalize="sentences" />
      <Labelled label={strings.amount}>
        <AmountRow label={strings.amount} value={props.amount} onChangeValue={props.onChangeAmount} currency={props.currency} />
      </Labelled>
      <Labelled label={strings.frequency}>
        <Choices options={props.frequencies} value={props.frequency} onChange={props.onFrequency} />
        {props.showMonths ? (
          <TextField label={strings.nMonths} value={props.months} onChangeText={props.onChangeMonths} keyboardType="number-pad" inputMode="numeric" />
        ) : null}
      </Labelled>
      <Labelled label={strings.dayOfMonth}>
        <TextField accessibilityLabel={strings.dayOfMonth} value={props.dayOfMonth} onChangeText={props.onChangeDayOfMonth} keyboardType="number-pad" inputMode="numeric" />
        {strings.dayOfMonthHint ? (
          <Text variant="caption" tone="muted">
            {strings.dayOfMonthHint}
          </Text>
        ) : null}
      </Labelled>
      <TextField label={strings.nextDue} value={props.nextDue} onChangeText={props.onChangeNextDue} />
      <TextField label={strings.endOn} value={props.endOn} onChangeText={props.onChangeEndOn} placeholder={props.endOnPlaceholder} />
      {strings.autoPostHint ? (
        <Text variant="caption" tone="muted">
          {strings.autoPostHint}
        </Text>
      ) : null}
      <SurfaceToggle label={strings.autoPost} value={props.autoPost} onChange={props.onAutoPost} />
      {props.onPickAccount ? <Button title={props.accountName ?? strings.account ?? ""} tone="quiet" onPress={props.onPickAccount} /> : null}
      <Footer error={props.error} save={strings.save} busy={props.busy ?? false} onSave={props.onSave} />
    </Stack>
  );
}

export interface RecurringFormStrings {
  name: string;
  amount: string;
  nextDue: string;
  account: string;
  category: string;
  autoPost: string;
  autoPostHint: string;
  save: string;
}

export interface RecurringFormProps {
  strings: RecurringFormStrings;
  name: string;
  onChangeName: (value: string) => void;
  amount: string;
  onChangeAmount: (value: string) => void;
  amountInvalid?: boolean;
  currency: string;
  units: readonly { id: string; label: string }[];
  unit: string;
  onUnit: (id: string) => void;
  nextDue: string;
  onChangeNextDue: (value: string) => void;
  nextDuePlaceholder: string;
  accountName?: string;
  onPickAccount: () => void;
  categoryName?: string;
  onPickCategory: () => void;
  autoPost: boolean;
  onAutoPost: (value: boolean) => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

function Tabs({ options, value, onChange }: { options: readonly { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  const labels: Record<string, string> = {};
  for (const option of options) labels[option.id] = option.label;
  return <SegTabs options={options.map((option) => option.id)} value={value} onChange={onChange} labels={labels} />;
}

export function RecurringForm(props: RecurringFormProps) {
  const { strings } = props;
  return (
    <Stack gap="md">
      <TextField label={strings.name} value={props.name} onChangeText={props.onChangeName} />
      <AmountRow label={strings.amount} value={props.amount} onChangeValue={props.onChangeAmount} currency={props.currency} invalid={props.amountInvalid} />
      <Tabs options={props.units} value={props.unit} onChange={props.onUnit} />
      <TextField label={strings.nextDue} value={props.nextDue} onChangeText={props.onChangeNextDue} placeholder={props.nextDuePlaceholder} />
      <Button title={props.accountName ?? strings.account} tone="quiet" onPress={props.onPickAccount} />
      <Button title={props.categoryName ?? strings.category} tone="quiet" onPress={props.onPickCategory} />
      <SurfaceToggle label={strings.autoPost} value={props.autoPost} onChange={props.onAutoPost} hint={strings.autoPostHint} />
      <Footer error={props.error} save={strings.save} busy={props.busy ?? false} onSave={props.onSave} />
    </Stack>
  );
}

export interface ReminderFormProps {
  strings: { title: string; save: string };
  title: string;
  onChangeTitle: (value: string) => void;
  kinds: readonly { id: string; label: string }[];
  kind: string;
  onKind: (id: string) => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

export function ReminderForm({ strings, title, onChangeTitle, kinds, kind, onKind, error, busy = false, onSave }: ReminderFormProps) {
  return (
    <Stack gap="md">
      <TextField label={strings.title} value={title} onChangeText={onChangeTitle} />
      <Tabs options={kinds} value={kind} onChange={onKind} />
      <Footer error={error} save={strings.save} busy={busy} onSave={onSave} />
    </Stack>
  );
}

export interface TemplateFormStrings {
  label: string;
  amount: string;
  account: string;
  category: string;
  save: string;
  amountNote: string;
}

export interface TemplateFormProps {
  strings: TemplateFormStrings;
  label: string;
  onChangeLabel: (value: string) => void;
  kinds: readonly { id: string; label: string }[];
  kind: string;
  onKind: (id: string) => void;
  amount: string;
  onChangeAmount: (value: string) => void;
  amountInvalid?: boolean;
  currency: string;
  accountName?: string;
  onPickAccount: () => void;
  categoryName?: string;
  onPickCategory: () => void;
  error?: string | null;
  busy?: boolean;
  onSave: () => void;
}

export function TemplateForm(props: TemplateFormProps) {
  const { strings } = props;
  return (
    <Stack gap="md">
      <TextField label={strings.label} value={props.label} onChangeText={props.onChangeLabel} />
      <Tabs options={props.kinds} value={props.kind} onChange={props.onKind} />
      <AmountRow label={strings.amount} value={props.amount} onChangeValue={props.onChangeAmount} currency={props.currency} invalid={props.amountInvalid} />
      <Button title={props.accountName ?? strings.account} tone="quiet" onPress={props.onPickAccount} />
      <Button title={props.categoryName ?? strings.category} tone="quiet" onPress={props.onPickCategory} />
      <Footer error={props.error} save={strings.save} busy={props.busy ?? false} onSave={props.onSave} />
      <Text variant="caption" tone="muted" align="center">
        {strings.amountNote}
      </Text>
    </Stack>
  );
}
