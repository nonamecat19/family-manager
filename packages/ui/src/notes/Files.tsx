import { Image, Pressable, Text, View } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { InlineAction } from "../actions/deprecated.tsx";
import { useTheme } from "../theme.tsx";
import { FailureNote, type UnsentAction } from "./Unsent.tsx";

export interface FileItem {
  id: string;
  name: string;
  detail: string;
  failed?: boolean;
  onOpen?: () => void;
  actions?: UnsentAction[];
}

export interface FileListProps {
  title: string;
  items: FileItem[];
}

export function FileList({ title, items }: FileListProps) {
  const t = useTheme();
  if (items.length === 0) return null;
  return (
    <View className="gap-1.5">
      <Text accessibilityRole="header" className="text-11.5 uppercase tracking-[1.2px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.bold }}>
        {title}
      </Text>
      {items.map((item) => (
        <View key={item.id} className="flex-row items-center gap-2.5 rounded-xl px-3 py-2" style={{ backgroundColor: t.neutral[100] }}>
          <Icon name={item.failed ? "cloud-slash" : "file-text"} size={16} color={item.failed ? t.danger : t.neutral[700]} />
          <Pressable
            accessibilityRole={item.onOpen ? "link" : "text"}
            disabled={!item.onOpen}
            onPress={item.onOpen}
            className="flex-1"
          >
            <Text numberOfLines={1} className="text-13.5" style={{ color: t.neutral[900], fontFamily: t.fonts?.semibold }}>
              {item.name}
            </Text>
            <Text className="text-11.5" style={{ color: item.failed ? t.danger : t.neutral[700], fontFamily: t.fonts?.body }}>
              {item.detail}
            </Text>
          </Pressable>
          {(item.actions ?? []).map((action) => (
            <InlineAction
              key={action.label}
              label={action.label}
              onPress={action.onPress}
              tone={action.tone}
              disabled={action.disabled}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export interface PhotoBlockProps {
  uri: string | null;
  label: string;
  status: string;
}

export function PhotoBlock({ uri, label, status }: PhotoBlockProps) {
  const t = useTheme();
  if (uri) {
    return (
      <Image
        accessibilityRole="image"
        accessibilityLabel={label}
        source={{ uri }}
        resizeMode="contain"
        className="my-1.5 h-60 w-full rounded-xl"
        style={{ backgroundColor: t.neutral[100] }}
      />
    );
  }
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${label}, ${status}`}
      className="my-1.5 h-24 w-full flex-row items-center justify-center gap-2 rounded-xl"
      style={{ backgroundColor: t.neutral[100] }}
    >
      <Icon name="image" size={18} color={t.neutral[700]} />
      <Text className="text-12" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {status}
      </Text>
    </View>
  );
}

export interface FileSource {
  key: string;
  icon: IconName;
  label: string;
  onPress: () => void;
}

export interface NoteFilesPanelProps {
  title: string;
  sources: FileSource[];
  problem: string;
  problemAction?: { label: string; onPress: () => void };
  items: FileItem[];
}

export function NoteFilesPanel({ title, sources, problem, problemAction, items }: NoteFilesPanelProps) {
  const t = useTheme();
  if (sources.length === 0 && problem === "" && items.length === 0) return null;
  return (
    <View className="gap-2 pt-3">
      {sources.length > 0 ? (
        <View className="flex-row gap-1.5">
          {sources.map((source) => (
            <IconButton
              key={source.key}
              icon={source.icon}
              label={source.label}
              size={18}
              color={t.neutral[800]}
              onPress={source.onPress}
            />
          ))}
        </View>
      ) : null}
      {problem !== "" ? <FailureNote message={problem} /> : null}
      {problem !== "" && problemAction ? (
        <View className="flex-row">
          <InlineAction testID="files-problem-action" label={problemAction.label} onPress={problemAction.onPress} />
        </View>
      ) : null}
      <FileList title={title} items={items} />
    </View>
  );
}
