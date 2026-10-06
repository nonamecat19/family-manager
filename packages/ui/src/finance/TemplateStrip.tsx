import { ScrollView, View } from "react-native";

import { iconOr } from "../icons.tsx";
import { Stack } from "../layout/Box.tsx";
import { Label } from "../text/Heading.tsx";
import { Text } from "../text/Text.tsx";
import { AmountChip } from "./AmountChip.tsx";

export interface TemplateChoice {
  id: string;
  label: string;
  amount: string;
  icon?: string | null;
}

export interface TemplateStripProps {
  title: string;
  templates: readonly TemplateChoice[];
  selectedId?: string;
  onLog: (id: string) => void;
  onPrefill: (id: string) => void;
  newLabel?: string;
  onNew?: () => void;
  hint?: string;
  scroll?: boolean;
}

export function TemplateStrip({ title, templates, selectedId, onLog, onPrefill, newLabel, onNew, hint, scroll = false }: TemplateStripProps) {
  const chips = (
    <>
      {templates.map((template) => (
        <AmountChip
          key={template.id}
          label={template.label}
          amount={template.amount}
          icon={iconOr(template.icon)}
          selected={template.id === selectedId}
          onPress={() => onLog(template.id)}
          onLongPress={() => onPrefill(template.id)}
        />
      ))}
      {newLabel && onNew ? <AmountChip label={newLabel} icon="plus" dashed onPress={onNew} /> : null}
    </>
  );
  return (
    <Stack gap="sm">
      <Label>{title}</Label>
      {scroll ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {chips}
        </ScrollView>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{chips}</View>
      )}
      {hint ? (
        <Text variant="caption" tone="muted">
          {hint}
        </Text>
      ) : null}
    </Stack>
  );
}
