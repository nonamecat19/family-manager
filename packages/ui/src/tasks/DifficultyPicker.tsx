import { View } from "react-native";

import { Chip } from "../actions/Chip.tsx";
import { Label } from "../text/Heading.tsx";
import { DIFFICULTY_CHOICES, type TaskDifficulty } from "./types.ts";

export interface DifficultyPickerProps {
  label: string;
  value: TaskDifficulty;
  onChange: (difficulty: TaskDifficulty) => void;
  labels: Record<TaskDifficulty, string>;
  disabled?: boolean;
  testID?: string;
}

export function DifficultyPicker({ label, value, onChange, labels, disabled = false, testID = "task-difficulty" }: DifficultyPickerProps) {
  return (
    <View role="group" aria-label={label} style={{ gap: 6 }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {DIFFICULTY_CHOICES.map((choice) => (
          <Chip
            key={choice}
            testID={`${testID}-${choice}`}
            label={labels[choice]}
            tone="accent2"
            active={value === choice}
            disabled={disabled}
            onPress={() => onChange(choice)}
          />
        ))}
      </View>
    </View>
  );
}
