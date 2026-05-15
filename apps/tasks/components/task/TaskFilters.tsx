import { Pressable, Text, View } from "react-native";
import type { TaskListFilters } from "@fm/api/tasks";

import { useFontScale, useTheme, pressA11y } from "@fm/ui";

interface TaskFiltersProps {
  filter: TaskFilter;
  onChange: (filter: TaskFilter) => void;
  labels: Record<TaskFilter, string>;
}

type TaskFilter = NonNullable<TaskListFilters["filter"]>;

export function TaskFilters({ filter, onChange, labels }: TaskFiltersProps) {
  const t = useTheme();
  const large = useFontScale() > 1;
  const options: TaskFilter[] = ["mine", "all", "done"];

  return (
    <View accessibilityRole="tablist" className="flex-row gap-1.5 rounded-full bg-neutral-200 p-1.25">
      {options.map((option) => {
        const active = option === filter;
        const choose = () => onChange(option);
        return (
          <Pressable
            key={option}
            testID={`tasks-filter-${option}`}
            {...pressA11y("tab", { selected: active }, choose)}
            accessibilityLabel={labels[option]}
            onPress={choose}
            className={`flex-1 items-center rounded-full py-2.25 ${active ? "bg-neutral-100" : ""}`}
          >
            <Text
              numberOfLines={large ? 1 : undefined}
              adjustsFontSizeToFit={large}
              minimumFontScale={0.6}
              className={`text-14 ${active ? "text-fg" : "text-neutral-600"}`}
              style={{ fontFamily: t.fonts?.bold }}
            >
              {labels[option]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
