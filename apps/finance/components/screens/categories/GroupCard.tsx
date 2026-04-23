import { Pressable, Text, View } from "react-native";

import { Card, type CategoryGridItem, CategoryIconGrid, IconCircle, tintFor } from "@/components/kit";
import { Icon, IconButton, Inline, organic, pressA11y } from "@fm/ui";

export interface GroupCardProps {
  name: string;
  icon?: string | null;
  colorStep: number;
  meta: string;
  expanded: boolean;
  onToggle: () => void;
  categories: readonly CategoryGridItem[];
  addLabel: string;
  onAddCategory: () => void;
  onSelectCategory: (item: CategoryGridItem) => void;
  onLongPressCategory?: (item: CategoryGridItem) => void;
  editLabel?: string;
  onEdit?: () => void;
}

export function GroupCard({
  name,
  icon,
  colorStep,
  meta,
  expanded,
  onToggle,
  categories,
  addLabel,
  onAddCategory,
  onSelectCategory,
  onLongPressCategory,
  editLabel,
  onEdit,
}: GroupCardProps) {
  return (
    <Card padded={false} className="overflow-hidden border border-border">
      <Inline>
        <Pressable
          {...pressA11y("button", { expanded })}
          onPress={onToggle}
          className="flex-1 flex-row items-center gap-2.8 px-2.8 py-2.8"
          style={({ pressed }) => (pressed ? { opacity: 0.82 } : null)}
        >
          <IconCircle icon={icon} tint={tintFor(colorStep)} size={34} />
          <View className="flex-1">
            <Text className="text-14 font-fig-med text-fg" numberOfLines={1}>
              {name}
            </Text>
            <Text className="mt-0.5 text-10.5 text-neutral-600" numberOfLines={1}>
              {meta}
            </Text>
          </View>
          <Icon
            name={expanded ? "caret-up" : "caret-down"}
            size={14}
            color={expanded ? organic.neutral[600] : organic.neutral[700]}
          />
        </Pressable>
        {onEdit ? (
          <IconButton icon="pencil-simple" label={editLabel ?? name} size={16} onPress={onEdit} />
        ) : null}
      </Inline>

      {expanded ? (
        <CategoryIconGrid
          items={categories}
          onSelect={onSelectCategory}
          onLongPress={onLongPressCategory}
          more={{ label: addLabel, onPress: onAddCategory }}
          className="px-2.1 pb-2.8"
        />
      ) : null}
    </Card>
  );
}
