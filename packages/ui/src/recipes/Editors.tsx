import { Image, Pressable, Text, View } from "react-native";

import { DashedButton } from "../actions/deprecated.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export interface PhotoPickerProps {
  imageUrl?: string;
  label: string;
  hint: string;
  onPress: () => void;
  testID?: string;
}

export function PhotoPicker({ imageUrl, label, hint, onPress, testID }: PhotoPickerProps) {
  const t = useTheme();
  return (
    <View className="flex-row items-center gap-lg">
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        className="h-[104px] w-[104px] flex-none items-center justify-center overflow-hidden rounded-full"
        style={{ backgroundColor: t.accent[200] }}
      >
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={{ width: 104, height: 104 }} resizeMode="contain" />
        ) : (
          <Icon name="plus" size={26} color={t.accent[700]} />
        )}
      </Pressable>
      <Text className="flex-1" style={{ color: t.muted, fontFamily: t.fonts?.semibold, fontSize: 13.5, lineHeight: 20 }}>
        {hint}
      </Text>
    </View>
  );
}

function SectionTitle({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Text className="mb-2.5 uppercase tracking-[1.2px]" style={{ color: t.muted, fontFamily: t.fonts?.bold, fontSize: 12 }}>
      {title}
    </Text>
  );
}

export interface IngredientDraft {
  name: string;
  amount: string;
  unit: string;
}

export interface IngredientEditorStrings {
  title: string;
  name: string;
  namePlaceholder: string;
  amount: string;
  amountPlaceholder: string;
  unit: string;
  unitPlaceholder: string;
  add: string;
}

export interface IngredientEditorProps {
  rows: readonly IngredientDraft[];
  strings: IngredientEditorStrings;
  onChange: (index: number, patch: Partial<IngredientDraft>) => void;
  onAdd: () => void;
  testID?: string;
}

export function IngredientEditor({ rows, strings, onChange, onAdd, testID }: IngredientEditorProps) {
  return (
    <View testID={testID}>
      <SectionTitle title={strings.title} />
      <View className="gap-sm">
        {rows.map((row, idx) => (
          <View key={idx} className="flex-row items-end gap-sm">
            <View className="min-w-0 flex-1">
              <TextField
                testID={`ingredient-name-${idx}`}
                label={idx === 0 ? strings.name : undefined}
                accessibilityLabel={strings.name}
                value={row.name}
                onChangeText={(name) => onChange(idx, { name })}
                placeholder={strings.namePlaceholder}
              />
            </View>
            <View style={{ width: 76 }}>
              <TextField
                testID={`ingredient-amount-${idx}`}
                label={idx === 0 ? strings.amount : undefined}
                accessibilityLabel={strings.amount}
                value={row.amount}
                onChangeText={(amount) => onChange(idx, { amount })}
                placeholder={strings.amountPlaceholder}
              />
            </View>
            <View style={{ width: 64 }}>
              <TextField
                testID={`ingredient-unit-${idx}`}
                label={idx === 0 ? strings.unit : undefined}
                accessibilityLabel={strings.unit}
                value={row.unit}
                onChangeText={(unit) => onChange(idx, { unit })}
                placeholder={strings.unitPlaceholder}
              />
            </View>
          </View>
        ))}
        <DashedButton title={strings.add} onPress={onAdd} />
      </View>
    </View>
  );
}

export interface StepDraft {
  instruction: string;
  durationMinutes: string;
}

export interface StepEditorStrings {
  title: string;
  step: (number: number) => string;
  instruction: string;
  instructionPlaceholder: string;
  timer: string;
  add: string;
}

export interface StepEditorProps {
  rows: readonly StepDraft[];
  strings: StepEditorStrings;
  onChange: (index: number, patch: Partial<StepDraft>) => void;
  onAdd: () => void;
  testID?: string;
}

export function StepEditor({ rows, strings, onChange, onAdd, testID }: StepEditorProps) {
  const t = useTheme();
  return (
    <View testID={testID}>
      <SectionTitle title={strings.title} />
      <View className="gap-2.5">
        {rows.map((row, idx) => (
          <View key={idx} className="gap-sm rounded-2xl px-3.5 py-3.5" style={{ backgroundColor: t.neutral[100] }}>
            <View className="flex-row items-center gap-2.5">
              <View className="h-[26px] w-[26px] items-center justify-center rounded-full" style={{ backgroundColor: t.accent2[300] }}>
                <Text style={{ color: t.accent2[900], fontFamily: t.fonts?.display, fontSize: 13 }}>{idx + 1}</Text>
              </View>
              <Text style={{ color: t.muted, fontFamily: t.fonts?.bold, fontSize: 12.5 }}>{strings.step(idx + 1)}</Text>
            </View>
            <TextField
              testID={`step-${idx}`}
              label={strings.instruction}
              value={row.instruction}
              onChangeText={(instruction) => onChange(idx, { instruction })}
              multiline
              placeholder={strings.instructionPlaceholder}
            />
            <TextField
              label={strings.timer}
              value={row.durationMinutes}
              onChangeText={(durationMinutes) => onChange(idx, { durationMinutes })}
              keyboardType="numeric"
              placeholder="0"
            />
          </View>
        ))}
        <DashedButton title={strings.add} onPress={onAdd} />
      </View>
    </View>
  );
}
