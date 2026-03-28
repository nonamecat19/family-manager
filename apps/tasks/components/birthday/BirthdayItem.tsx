import { birthdayAge, shouldDisplayBirthdayAge, type Birthday } from "@fm/api/tasks";
import { Pressable, Text, View } from "react-native";

import { Badge, Icon, useTheme } from "@fm/ui";
import { seriesColor } from "../kit/tokens.ts";
import { useI18n } from "../i18n/index.tsx";
import { daysUntilBirthday, isBirthdayToday } from "../task/utils.tsx";

interface BirthdayItemProps {
  birthday: Birthday;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function BirthdayItem({ birthday, onPress, onEdit, onDelete }: BirthdayItemProps) {
  const { t, format } = useI18n();
  const theme = useTheme();
  const today = isBirthdayToday(birthday.day, birthday.month);
  const daysUntil = daysUntilBirthday(birthday.day, birthday.month);
  const age = birthdayAge(birthday);
  const displayAge = shouldDisplayBirthdayAge(birthday) && age !== undefined;
  const color = seriesColor(birthday.id.charCodeAt(0) % 6);

  return (
    <View className="flex-row items-center gap-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={birthday.name}
        onPress={onPress}
        hitSlop={8}
        className="min-w-0 flex-1 flex-row items-center gap-3"
      >
        <View className="h-12 w-12 flex-none items-center justify-center rounded-full" style={{ backgroundColor: `${color}20` }}>
          <Text className="text-20" style={{ color }}>🎂</Text>
        </View>

        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-15.5 text-fg" style={{ fontFamily: theme.fonts?.semibold }} numberOfLines={1}>
              {birthday.name}
            </Text>
            {today ? <Badge label={t("birthdays.today", { name: birthday.name })} tone="accent" /> : null}
          </View>

          <View className="mt-1 flex-row flex-wrap items-center gap-3">
            <View className="flex-row items-center gap-1">
              <Text className="text-neutral-400">📅</Text>
              <Text testID={displayAge ? "birthday-date-age" : "birthday-date"} className="text-13 text-neutral-600">
                {format.dayMonth(new Date(2000, birthday.month - 1, birthday.day, 12))}
                {displayAge ? ` ${t("birthdays.turning", { age })}` : ""}
              </Text>
            </View>

            {daysUntil > 0 ? (
              <View className="flex-row items-center gap-1">
                <Text className="text-neutral-400">⏳</Text>
                <Text className="text-13 text-neutral-600">{t("birthdays.upcoming", { name: birthday.name, count: daysUntil })}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>

      <View className="flex-row items-center gap-2">
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.edit")} onPress={onEdit} hitSlop={12}>
          <Icon name="pencil" size={20} color={theme.muted} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t("common.delete")} onPress={onDelete} hitSlop={12}>
          <Icon name="trash" size={20} color={theme.muted} />
        </Pressable>
      </View>
    </View>
  );
}
