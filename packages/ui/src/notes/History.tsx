import { Pressable, Text, View } from "react-native";

import type { Theme } from "@fm/theme";

import { InlineAction } from "../actions/deprecated.tsx";
import { EmptyState } from "../data/States.tsx";
import { useTheme } from "../theme.tsx";
import { pressA11y } from "../actions/pressA11y.ts";

export interface TrashEntry {
  id: string;
  title: string;
  detail: string;
}

export function TrashList({
  entries,
  restoreLabel,
  purgeLabel,
  emptyTitle,
  emptyBody,
  onRestore,
  onPurge,
}: {
  entries: readonly TrashEntry[];
  restoreLabel: string;
  purgeLabel: string;
  emptyTitle: string;
  emptyBody: string;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
}) {
  const t = useTheme();
  if (entries.length === 0) return <EmptyState title={emptyTitle} body={emptyBody} />;
  return (
    <View>
      {entries.map((entry) => (
        <View key={entry.id} className="gap-xs border-b py-3" style={{ borderColor: t.neutral[300] }}>
          <Text numberOfLines={1} className="text-14.5" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
            {entry.title}
          </Text>
          <Text className="text-12" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
            {entry.detail}
          </Text>
          <View className="flex-row gap-3.5">
            <InlineAction label={restoreLabel} onPress={() => onRestore(entry.id)} />
            <InlineAction label={purgeLabel} tone="danger" onPress={() => onPurge(entry.id)} />
          </View>
        </View>
      ))}
    </View>
  );
}

export interface VersionEntry {
  id: string;
  title: string;
  detail: string;
}

export function VersionList({
  entries,
  selectedId,
  onSelect,
}: {
  entries: readonly VersionEntry[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const t = useTheme();
  return (
    <View className="gap-xs">
      {entries.map((entry) => {
        const selected = entry.id === selectedId;
        return (
          <Pressable
            key={entry.id}
            {...pressA11y("button", { selected })}
            onPress={() => onSelect(entry.id)}
            className="gap-0.5 rounded-xl px-3 py-sm"
            style={{ backgroundColor: selected ? t.accentSoft : t.surface }}
          >
            <Text className="text-13" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
              {entry.title}
            </Text>
            <Text className="text-11.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
              {entry.detail}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface ComparedLine {
  key: string;
  text: string;
  change: "same" | "added" | "removed" | "changed";
  label?: string;
}

function lineTone(t: Theme, change: ComparedLine["change"]) {
  switch (change) {
    case "added":
      return { borderColor: t.accent.DEFAULT, backgroundColor: t.accentSoft };
    case "removed":
      return { borderColor: t.neutral[600], backgroundColor: t.neutral[200] };
    case "changed":
      return { borderColor: t.accent.DEFAULT, backgroundColor: t.surface };
    default:
      return undefined;
  }
}

export function VersionCompare({ lines }: { lines: readonly ComparedLine[] }) {
  const t = useTheme();
  return (
    <View className="gap-xs">
      {lines.map((line) => (
        <View
          key={line.key}
          className={`gap-0.5 rounded-md px-sm py-xs ${line.change === "same" ? "" : "border-l-2"}`}
          style={lineTone(t, line.change)}
        >
          {line.label ? (
            <Text className="text-10.5" style={{ color: t.neutral[700], fontFamily: t.fonts?.semibold }}>
              {line.label}
            </Text>
          ) : null}
          <Text
            className={`text-14 ${line.change === "removed" ? "line-through" : ""}`}
            style={{ color: t.text, fontFamily: t.fonts?.body }}
          >
            {line.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function UndoBar({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="alert"
      className="flex-row items-center gap-3 rounded-2xl border px-3.5 py-3"
      style={{ borderColor: t.neutral[300], backgroundColor: t.surface }}
    >
      <Text className="flex-1 text-13" style={{ color: t.text, fontFamily: t.fonts?.body }}>
        {message}
      </Text>
      <InlineAction label={actionLabel} onPress={onAction} />
    </View>
  );
}
