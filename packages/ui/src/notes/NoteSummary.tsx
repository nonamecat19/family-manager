import { Platform, Pressable, Text, TextInput, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Icon } from "../icons.tsx";
import { useTheme } from "../theme.tsx";

export interface ChecklistProgressProps {
  done: number;
  total: number;
  label: string;
}

export function ChecklistProgress({ done, total, label }: ChecklistProgressProps) {
  const t = useTheme();
  if (total <= 0) return null;
  const share = Math.min(1, Math.max(0, done / total));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={Platform.OS === "web" ? label : undefined}
      className="flex-row items-center gap-sm"
    >
      <View className="h-1.25 w-[56px] overflow-hidden rounded-full" style={{ backgroundColor: t.neutral[300] }}>
        <View className="h-1.25" style={{ backgroundColor: t.accent.DEFAULT, width: `${share * 100}%` }} />
      </View>
      <Text className="text-11" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {label}
      </Text>
    </View>
  );
}

export interface NoteRowProps {
  title: string;
  preview?: string;
  meta?: string;
  access: "private" | "shared";
  accessLabel: string;
  progress?: ChecklistProgressProps;
  onPress: () => void;
}

export function NoteRow({ title, preview, meta, access, accessLabel, progress, onPress }: NoteRowProps) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-xs border-b py-3"
      style={{ borderColor: t.neutral[300] }}
    >
      <View className="flex-row items-center gap-sm">
        <Text numberOfLines={1} className="flex-1 text-14.5" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
          {title}
        </Text>
        <View accessibilityRole="image" accessibilityLabel={accessLabel}>
          <Icon name={access === "private" ? "lock-simple" : "users-three"} size={13} color={t.neutral[600]} />
        </View>
      </View>
      {preview ? (
        <Text numberOfLines={2} className="text-12.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
          {preview}
        </Text>
      ) : null}
      {progress ? <ChecklistProgress {...progress} /> : null}
      {meta ? (
        <Text className="text-11" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
          {meta}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function PinnedCard({
  title,
  preview,
  progress,
  onPress,
}: {
  title: string;
  preview?: string;
  progress?: ChecklistProgressProps;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-w-[150px] gap-xs rounded-2xl p-3"
      style={{ backgroundColor: t.surface }}
    >
      <Text numberOfLines={2} className="text-14" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
        {title}
      </Text>
      {preview ? (
        <Text numberOfLines={3} className="text-12" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
          {preview}
        </Text>
      ) : null}
      {progress ? <ChecklistProgress {...progress} /> : null}
    </Pressable>
  );
}

export function CaptureBar({
  value,
  onChangeText,
  placeholder,
  submitLabel,
  onSubmit,
}: {
  value: string;
  onChangeText: (next: string) => void;
  placeholder: string;
  submitLabel: string;
  onSubmit: () => void;
}) {
  const t = useTheme();
  const empty = value.trim() === "";
  return (
    <View
      className="flex-row items-center gap-sm rounded-2xl border px-3 py-xs"
      style={{ borderColor: t.neutral[300], backgroundColor: t.surface }}
    >
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={empty ? undefined : onSubmit}
        placeholder={placeholder}
        placeholderTextColor={t.neutral[600]}
        accessibilityLabel={placeholder}
        returnKeyType="done"
        className="flex-1 py-sm text-14"
        style={{ color: t.text, fontFamily: t.fonts?.body }}
      />
      <IconButton icon="plus" label={submitLabel} size={18} color={t.accent.DEFAULT} disabled={empty} onPress={onSubmit} />
    </View>
  );
}
