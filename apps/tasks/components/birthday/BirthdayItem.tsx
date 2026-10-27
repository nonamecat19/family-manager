import { Pressable, Text, View } from "react-native";
import type { Birthday } from "@fm/api";

import { Badge, Icon, seriesColor } from "@fm/ui";
import { useI18n } from "../../i18n/index.tsx";
import { formatAge, daysUntilBirthday, isBirthdayToday } from "../../task/utils.tsx";

interface BirthdayItemProps {
  birthday: Birthday;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function BirthdayItem({ birthday, onPress, onEdit, onDelete }: BirthdayItemProps) {
  const { t } = useI18n();
  const today = isBirthdayToday(birthday.day, birthday.month);
  const daysUntil = daysUntilBirthday(birthday.day, birthday.month);
  const age = formatAge({ day: birthday.day, month: birthday.month, year: birthday.year });
  const hasYear = birthday.year > 0;

  const colorIndex = birthday.id.charCodeAt(0) % 6;
  const color = seriesColor(colorIndex);

  const monthGenKey = `common.monthGen.${birthday.month}` as const;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={birthday.name}
      onPress={onPress}
      hitSlop={12}
      className="flex-row items-center gap-3"
    >
      <View className="h-12 w-12 flex-none items-center justify-center rounded-full" style={{ backgroundColor: `${color}20` }}>
        <Text className="text-20" style={{ color }}>🎂</Text>
      </View>

      <View className="flex-1 min-w-0">
        <View className="flex-row items-center gap-2 flex-wrap">
          <Text className="text-15.5 text-fg" style={{ fontFamily: t.fonts?.semibold }} numberOfLines={1}>
            {birthday.name}
          </Text>
          {today && (
            <Badge label={t("birthdays.today", { name: birthday.name })} tone="accent" />
          )}
        </View>

        <View className="mt-1 flex-row items-center gap-3 text-13 text-neutral-600 flex-wrap">
          <View className="flex-row items-center gap-1">
            <Text className="text-neutral-400">📅</Text>
            <Text>
              {birthday.day} {t(monthGenKey)}
              {hasYear ? ` ${t("birthdays.turning", { age })}` : ""}
            </Text>
          </View>

          {daysUntil > 0 && (
            <View className="flex-row items-center gap-1">
              <Text className="text-neutral-400">⏳</Text>
              <Text>{t("birthdays.upcoming", { name: birthday.name, days: daysUntil })}</Text>
            </View>
          )}
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <Pressable accessibilityRole="button" accessibilityLabel="Edit" onPress={onEdit} hitSlop={12}>
          <Icon name="pencil" size={20} color={t.muted} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Delete" onPress={onDelete} hitSlop={12}>
          <Icon name="trash" size={20} color={t.muted} />
        </Pressable>
      </View>
    </Pressable>
  );
}