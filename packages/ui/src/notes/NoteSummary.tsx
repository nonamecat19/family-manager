import { Platform, Pressable, Text, TextInput, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Touchable } from "../actions/Touchable.tsx";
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
  onPress?: () => void;
  testID?: string;
}

export function NoteRow({ title, preview, meta, access, accessLabel, progress, onPress, testID }: NoteRowProps) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessible
      disabled={!onPress}
      testID={testID}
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
  access,
  accessLabel,
  onPress,
}: {
  title: string;
  preview?: string;
  progress?: ChecklistProgressProps;
  access?: "private" | "shared";
  accessLabel?: string;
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
      <View className="flex-row items-start gap-sm">
        <Text numberOfLines={2} className="flex-1 text-14" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
          {title}
        </Text>
        {access ? (
          <View accessibilityRole="image" accessibilityLabel={accessLabel}>
            <Icon name={access === "private" ? "lock-simple" : "users-three"} size={13} color={t.neutral[600]} />
          </View>
        ) : null}
      </View>
      {preview ? (
        <Text numberOfLines={3} className="text-12" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
          {preview}
        </Text>
      ) : null}
      {progress ? <ChecklistProgress {...progress} /> : null}
    </Pressable>
  );
}

export interface CaptureAudience {
  label: string;
  shared: boolean;
}

export interface CaptureToggle {
  label: string;
  active: boolean;
  onToggle: () => void;
  testID?: string;
}

export interface CaptureButton {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}

export interface CaptureBarProps {
  value: string;
  onChangeText: (next: string) => void;
  placeholder: string;
  submitLabel: string;
  onSubmit: () => void;
  audience?: CaptureAudience;
  checklist?: CaptureToggle;
  photo?: CaptureButton;
  expand?: CaptureButton;
  inputTestID?: string;
  submitTestID?: string;
}

export function CaptureBar({
  value,
  onChangeText,
  placeholder,
  submitLabel,
  onSubmit,
  audience,
  checklist,
  photo,
  expand,
  inputTestID,
  submitTestID,
}: CaptureBarProps) {
  const t = useTheme();
  const empty = value.trim() === "";
  const listing = checklist?.active ?? false;
  return (
    <View className="gap-xs">
      {audience ? (
        <View accessibilityLiveRegion="polite" className="flex-row items-center gap-xs px-xs">
          <Icon name={audience.shared ? "users-three" : "lock-simple"} size={12} color={t.neutral[700]} />
          <Text numberOfLines={2} className="flex-1 text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
            {audience.label}
          </Text>
        </View>
      ) : null}
      <View
        className="flex-row items-center gap-xs rounded-2xl border px-xs py-xs"
        style={{ borderColor: t.neutral[300], backgroundColor: t.surface }}
      >
        {checklist ? (
          <Touchable
            label={checklist.label}
            pressed={listing}
            radius={12}
            minSlop={8}
            testID={checklist.testID}
            onPress={checklist.onToggle}
            className="h-9 w-9 flex-none items-center justify-center rounded-xl"
          >
            <Icon
              name="check-square"
              size={18}
              weight={listing ? "fill" : "regular"}
              color={listing ? t.accent.DEFAULT : t.neutral[700]}
            />
          </Touchable>
        ) : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={empty || listing ? undefined : onSubmit}
          multiline={listing}
          placeholder={placeholder}
          placeholderTextColor={t.neutral[600]}
          accessibilityLabel={placeholder}
          returnKeyType={listing ? "default" : "done"}
          testID={inputTestID}
          className={`flex-1 py-sm text-14 ${checklist ? "" : "px-sm"} ${listing ? "max-h-[120px]" : ""}`}
          style={{ color: t.text, fontFamily: t.fonts?.body }}
        />
        {photo ? (
          <IconButton
            icon="image"
            label={photo.label}
            size={18}
            color={t.neutral[700]}
            disabled={photo.disabled}
            testID={photo.testID}
            onPress={photo.onPress}
          />
        ) : null}
        {expand ? (
          <IconButton
            icon="arrows-out-line-vertical"
            label={expand.label}
            size={18}
            color={t.neutral[700]}
            disabled={expand.disabled}
            testID={expand.testID}
            onPress={expand.onPress}
          />
        ) : null}
        <IconButton
          icon="plus"
          label={submitLabel}
          size={18}
          color={t.accent.DEFAULT}
          disabled={empty}
          testID={submitTestID}
          onPress={onSubmit}
        />
      </View>
    </View>
  );
}
