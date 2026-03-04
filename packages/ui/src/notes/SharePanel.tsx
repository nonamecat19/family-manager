import { ScrollView, Text, View } from "react-native";

import { Chip } from "../actions/Chip.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { Divider } from "../layout/Divider.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { Sheet } from "../overlays/Sheet.tsx";
import { useTheme } from "../theme.tsx";

export type Audience = "me" | "family" | "people";
export type AccessLevel = "view" | "edit";

export interface SharePerson {
  id: string;
  name: string;
  access?: AccessLevel;
  note?: string;
}

export interface ShareSheetProps extends SharePanelProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  failure?: string;
}

export function ShareSheet({ visible, title, onClose, failure, ...panel }: ShareSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {failure ? <ErrorText>{failure}</ErrorText> : null}
      <SharePanel {...panel} />
    </Sheet>
  );
}

export interface SharePanelProps {
  intro: string;
  audience?: Audience;
  audienceLabels: Record<Audience, string>;
  accessLabels: Record<AccessLevel, string>;
  removeLabel: string;
  familyAccess?: AccessLevel;
  people: readonly SharePerson[];
  inheritedTitle?: string;
  inherited: readonly { id: string; text: string }[];
  busy?: boolean;
  onAudience: (next: Audience) => void;
  onFamilyAccess: (access: AccessLevel) => void;
  onPersonAccess: (personId: string, access: AccessLevel) => void;
  onPersonRemove: (personId: string) => void;
}

const AUDIENCES: readonly Audience[] = ["me", "family", "people"];
const LEVELS: readonly AccessLevel[] = ["view", "edit"];

export function SharePanel({
  intro,
  audience,
  audienceLabels,
  accessLabels,
  removeLabel,
  familyAccess,
  people,
  inheritedTitle,
  inherited,
  busy = false,
  onAudience,
  onFamilyAccess,
  onPersonAccess,
  onPersonRemove,
}: SharePanelProps) {
  const t = useTheme();
  const body = { fontFamily: t.fonts?.body };
  return (
    <ScrollView className="max-h-[420px]" contentContainerClassName="gap-3">
      <Text className="text-12.5" style={{ ...body, color: t.neutral[700] }}>
        {intro}
      </Text>
      <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-sm">
        {AUDIENCES.map((option) => (
          <Chip
            key={option}
            label={audienceLabels[option]}
            active={audience === option}
            onPress={() => {
              if (!busy && option !== audience) onAudience(option);
            }}
          />
        ))}
      </View>

      {audience === "family" ? (
        <View className="flex-row gap-sm">
          {LEVELS.map((level) => (
            <Chip
              key={level}
              tone="accent2"
              label={accessLabels[level]}
              active={familyAccess === level}
              onPress={() => {
                if (!busy) onFamilyAccess(level);
              }}
            />
          ))}
        </View>
      ) : null}

      {audience === "people"
        ? people.map((person) => (
            <View key={person.id} className="flex-row items-center gap-sm">
              <Avatar name={person.name} size={24} />
              <Text numberOfLines={1} className="shrink text-13.5" style={{ ...body, color: t.text }}>
                {person.name}
              </Text>
              <View className="ml-auto flex-row items-center gap-1.5">
                {person.note ? (
                  <Text className="text-11.5" style={{ ...body, color: t.neutral[700] }}>
                    {person.note}
                  </Text>
                ) : (
                  LEVELS.map((level) => (
                    <Chip
                      key={level}
                      tone="accent2"
                      label={accessLabels[level]}
                      active={person.access === level}
                      onPress={() => {
                        if (!busy) onPersonAccess(person.id, level);
                      }}
                    />
                  ))
                )}
                {!person.note && person.access ? (
                  <IconButton
                    icon="x"
                    label={removeLabel}
                    size={14}
                    color={t.neutral[700]}
                    disabled={busy}
                    onPress={() => onPersonRemove(person.id)}
                  />
                ) : null}
              </View>
            </View>
          ))
        : null}

      {inherited.length > 0 ? (
        <View className="gap-xs">
          <Divider />
          <Text className="text-12" style={{ color: t.text, fontFamily: t.fonts?.semibold }}>
            {inheritedTitle}
          </Text>
          {inherited.map((entry) => (
            <Text key={entry.id} className="text-12" style={{ ...body, color: t.neutral[700] }}>
              {entry.text}
            </Text>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
