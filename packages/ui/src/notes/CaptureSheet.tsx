import { ScrollView, Text, TextInput, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { Chip } from "../actions/Chip.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { Icon } from "../icons.tsx";
import { Overlay } from "../overlays/Overlay.tsx";
import { useTheme } from "../theme.tsx";

export interface CaptureSheetLabels {
  title: string;
  online: string;
  offline: string;
  close: string;
  titlePlaceholder: string;
  bodyPlaceholder: string;
  note: string;
  task: string;
  noNotebook: string;
  save: string;
  failed: string;
}

export interface CaptureSheetProps {
  visible: boolean;
  onClose: () => void;
  labels: CaptureSheetLabels;
  online: boolean;
  title: string;
  onChangeTitle: (text: string) => void;
  body: string;
  onChangeBody: (text: string) => void;
  asTask: boolean;
  onKind: (asTask: boolean) => void;
  notebooks: readonly { id: string; name: string }[];
  notebookId: string;
  onNotebook: (notebookId: string) => void;
  status: string;
  failed: boolean;
  onSave: () => void;
}

export function CaptureSheet({
  visible,
  onClose,
  labels,
  online,
  title,
  onChangeTitle,
  body,
  onChangeBody,
  asTask,
  onKind,
  notebooks,
  notebookId,
  onNotebook,
  status,
  failed,
  onSave,
}: CaptureSheetProps) {
  const t = useTheme();
  return (
    <Overlay visible={visible} onClose={onClose} label={labels.title} placement="bottom">
        <View className="gap-3.5 px-4.5 pb-5.5 pt-2.5" style={{ backgroundColor: t.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}>
          <View className="h-[4px] w-[36px] self-center rounded-md" style={{ backgroundColor: t.neutral[400] }} />

          <View className="flex-row items-center gap-sm">
            <Text className="font-fig-med text-15" style={{ color: t.text }}>
              {labels.title}
            </Text>
            <View className="flex-row items-center gap-1.25 rounded-2xl px-sm py-0.75" style={{ backgroundColor: online ? t.accent[100] : t.accent[200] }}>
              <Icon name={online ? "cloud-check" : "cloud-slash"} size={12} color={t.accent[800]} />
              <Text className="font-fig text-11" style={{ color: t.accent[800] }}>
                {online ? labels.online : labels.offline}
              </Text>
            </View>
            <View className="ml-auto">
              <IconButton icon="x" label={labels.close} onPress={onClose} size={17} color={t.neutral[700]} />
            </View>
          </View>

          <View className="gap-1.5">
            <TextInput
              value={title}
              onChangeText={onChangeTitle}
              placeholder={labels.titlePlaceholder}
              placeholderTextColor={t.neutral[600]}
              testID="capture-title"
              accessibilityLabel={labels.titlePlaceholder}
              className="font-fig-med text-19"
              style={{ color: t.text }}
            />
            <TextInput
              value={body}
              onChangeText={onChangeBody}
              placeholder={labels.bodyPlaceholder}
              placeholderTextColor={t.neutral[600]}
              testID="capture-body"
              accessibilityLabel={labels.bodyPlaceholder}
              multiline
              className="min-h-[64px] font-fig text-15.5 leading-[25px]"
              style={{ color: t.text }}
            />
          </View>

          <View className="flex-row gap-1.75">
            <Chip label={labels.note} active={!asTask} onPress={() => onKind(false)} />
            <Chip label={labels.task} active={asTask} onPress={() => onKind(true)} />
          </View>

          {notebooks.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="max-h-[40px]">
              <View className="flex-row gap-1.75">
                <Chip label={labels.noNotebook} active={notebookId === ""} onPress={() => onNotebook("")} />
                {notebooks.map((n) => (
                  <Chip key={n.id} label={n.name} tone="accent2" active={notebookId === n.id} onPress={() => onNotebook(n.id)} />
                ))}
              </View>
            </ScrollView>
          ) : null}

          {failed ? (
            <Text className="font-fig text-12" style={{ color: t.accent2[800] }}>
              {labels.failed}
            </Text>
          ) : null}

          <View className="flex-row items-center gap-2.5">
            <Text className="flex-shrink font-fig text-12" style={{ color: t.neutral[700] }}>
              {status}
            </Text>
            <View className="ml-auto">
              <Button testID="capture-save" title={labels.save} onPress={onSave} disabled={title.trim() === "" && body.trim() === ""} />
            </View>
          </View>
        </View>
    </Overlay>
  );
}
