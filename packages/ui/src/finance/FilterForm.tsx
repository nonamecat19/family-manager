import { View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { Chip } from "../actions/Chip.tsx";
import { Inline, Stack } from "../layout/Box.tsx";
import { Label } from "../text/Heading.tsx";

export interface FilterGroup {
  key: string;
  title: string;
  options: readonly { id: string; label: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}

export interface ChipGroupProps {
  title: string;
  options: readonly { id: string; label: string }[];
  selected: readonly string[];
  onToggle: (id: string) => void;
}

export function ChipGroup({ title, options, selected, onToggle }: ChipGroupProps) {
  return (
    <Stack gap="sm">
      <Label>{title}</Label>
      <Inline gap="sm" wrap>
        {options.map((option) => (
          <Chip key={option.id} label={option.label} active={selected.includes(option.id)} onPress={() => onToggle(option.id)} />
        ))}
      </Inline>
    </Stack>
  );
}

export interface FilterFormProps {
  groups: readonly FilterGroup[];
  clearLabel: string;
  doneLabel: string;
  onClear: () => void;
  onDone: () => void;
}

export function FilterForm({ groups, clearLabel, doneLabel, onClear, onDone }: FilterFormProps) {
  return (
    <Stack gap="lg">
      {groups.map((group) =>
        group.options.length === 0 ? null : (
          <ChipGroup key={group.key} title={group.title} options={group.options} selected={group.selected} onToggle={group.onToggle} />
        ),
      )}
      <Inline gap="sm">
        <Button title={clearLabel} tone="quiet" onPress={onClear} />
        <View style={{ flex: 1 }}>
          <Button title={doneLabel} onPress={onDone} />
        </View>
      </Inline>
    </Stack>
  );
}
