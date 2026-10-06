import { View } from "react-native";

import { Avatar } from "../data/Avatar.tsx";
import { ListRow } from "../data/ListRow.tsx";
import { Icon } from "../icons.tsx";
import { Stack } from "../layout/Box.tsx";
import { Label } from "../text/Heading.tsx";
import { useTheme } from "../theme.tsx";
import { IconBubble } from "./IconBubble.tsx";

export interface FinanceOption {
  id: string;
  label: string;
  icon?: string | null;
  colorStep?: number;
  avatar?: { name: string; index: number };
}

export interface OptionSection {
  key: string;
  title?: string;
  options: readonly FinanceOption[];
}

export interface OptionListProps {
  sections: readonly OptionSection[];
  selectedId: string;
  onSelect: (id: string, sectionKey: string) => void;
  testID?: string;
}

export function OptionList({ sections, selectedId, onSelect, testID }: OptionListProps) {
  const t = useTheme();
  return (
    <Stack gap="md" testID={testID}>
      {sections.map((section) =>
        section.options.length === 0 ? null : (
          <View key={section.key} style={{ gap: 6 }}>
            {section.title ? <Label>{section.title}</Label> : null}
            <View>
              {section.options.map((option, index) => (
                <ListRow
                  key={option.id}
                  title={option.label}
                  selected={option.id === selectedId}
                  divider={index < section.options.length - 1}
                  onPress={() => onSelect(option.id, section.key)}
                  leading={
                    option.avatar ? (
                      <Avatar name={option.avatar.name} index={option.avatar.index} size={34} />
                    ) : option.icon !== undefined ? (
                      <IconBubble icon={option.icon} colorStep={option.colorStep} size={32} />
                    ) : undefined
                  }
                  trailing={option.id === selectedId ? <Icon name="check" size={18} color={t.accent[700]} /> : undefined}
                />
              ))}
            </View>
          </View>
        ),
      )}
    </Stack>
  );
}
