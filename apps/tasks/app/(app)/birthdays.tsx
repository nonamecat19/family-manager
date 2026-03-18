import { toDisplayError } from "@fm/api";
import { useBirthdays, useDeleteBirthday, type Birthday } from "@fm/api/tasks";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";

import { BirthdayItem } from "../../components/birthday/BirthdayItem.tsx";
import { useI18n } from "../../components/i18n/index.tsx";
import { Fab, Screen, ScreenHeader, useTheme } from "@fm/ui";

export default function BirthdaysScreen() {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const birthdaysQuery = useBirthdays();
  const deleteBirthday = useDeleteBirthday();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);

  if (birthdaysQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t("birthdays.title")} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.accent.DEFAULT} />
        </View>
      </Screen>
    );
  }

  if (birthdaysQuery.isError) {
    const shown = toDisplayError(birthdaysQuery.error, t("common.loadFailed"));
    return (
      <Screen>
        <ScreenHeader title={t("birthdays.title")} />
        <View className="flex-1 justify-center gap-2.8 px-5.6">
          <Text className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</Text>
          {shown.reference ? <Text className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</Text> : null}
          <Pressable accessibilityRole="button" onPress={() => void birthdaysQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <Text className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const birthdays = birthdaysQuery.data ?? [];

  const renderItem = ({ item }: { item: Birthday }) => (
    <BirthdayItem
      birthday={item}
      onPress={() => router.push(`/birthdays/new?id=${item.id}`)}
      onEdit={() => router.push(`/birthdays/new?id=${item.id}`)}
      onDelete={() => setShowDeleteConfirm(item.id)}
    />
  );

  const handleDelete = async () => {
    if (!showDeleteConfirm || deleteBirthday.isPending) return;
    await deleteBirthday.mutateAsync(showDeleteConfirm);
    setShowDeleteConfirm(null);
  };

  return (
    <Screen>
      <FlatList
        data={birthdays}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ gap: 8.4, paddingHorizontal: 22, paddingBottom: 112, paddingTop: 16, flexGrow: 1 }}
        ListHeaderComponent={
          <View className="mb-5">
            <ScreenHeader title={t("birthdays.title")} />
          </View>
        }
        ListEmptyComponent={
          <View className="flex-1 items-center justify-center py-10">
            <Text className="text-27 font-fig-med text-fg">{t("birthdays.empty")}</Text>
          </View>
        }
        showsVerticalScrollIndicator={false}
      />
      {showDeleteConfirm ? null : (
        <Fab testID="birthdays-add" label={t("birthdays.add")} onPress={() => router.push("/birthdays/new")} />
      )}

      {showDeleteConfirm ? (
        <View className="absolute inset-0 items-center justify-center p-4">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.cancel")}
            onPress={() => setShowDeleteConfirm(null)}
            className="absolute inset-0 bg-scrim"
          />
          <View className="w-full max-w-md rounded-2xl bg-surface p-6 gap-4">
            <Text className="text-19 font-fig-bold text-fg">{t("birthdays.deleteConfirm")}</Text>
            <Text className="text-15 text-neutral-600">{t("birthdays.deleteConfirmMessage")}</Text>
            <View className="flex-row gap-3">
              <Pressable accessibilityRole="button" onPress={() => setShowDeleteConfirm(null)} disabled={deleteBirthday.isPending} className="flex-1 items-center rounded-full bg-neutral-200 py-3.75">
                <Text className="text-15.5 text-neutral-700 font-fig-heavy">{t("common.cancel")}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void handleDelete()} disabled={deleteBirthday.isPending} className="flex-1 items-center rounded-full bg-error py-3.75">
                <Text className="text-15.5 text-white font-fig-heavy">{t("common.delete")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
