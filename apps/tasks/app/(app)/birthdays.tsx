import { toDisplayError, useBirthdays, useDeleteBirthday, type Birthday } from "@fm/api";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.tsx";
import { Fab, Screen, ScreenHeader } from "@fm/ui";
import { BirthdayItem } from "../../components/birthday/BirthdayItem.tsx";

export default function BirthdaysScreen() {
  const { t } = useI18n();
  const router = useRouter();

  const birthdaysQuery = useBirthdays();
  const deleteBirthday = useDeleteBirthday();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);

  const pending = birthdaysQuery.isPending;
  const failed = birthdaysQuery.isError ? birthdaysQuery : null;

  if (pending) {
    return (
      <Screen>
        <ScreenHeader title={t("birthdays.title")} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#E07A5F" />
        </View>
      </Screen>
    );
  }

  if (failed) {
    const shown = toDisplayError(failed.error, t("common.loadFailed"));
    return (
      <Screen>
        <ScreenHeader title={t("birthdays.title")} />
        <View className="flex-1 justify-center gap-2.8 px-5.6">
          <Text className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</Text>
          {shown.reference ? <Text className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</Text> : null}
          <Pressable onPress={() => void birthdaysQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <Text className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const birthdays = birthdaysQuery.data ?? [];

  const handleDelete = async (id: string) => {
    await deleteBirthday.mutateAsync(id);
    await birthdaysQuery.refetch();
    setShowDeleteConfirm(null);
  };

  const renderItem = ({ item }: { item: Birthday }) => (
    <BirthdayItem
      birthday={item}
      onPress={() => router.push(`/birthdays/${item.id}`)}
      onEdit={() => router.push(`/birthdays/new?id=${item.id}`)}
      onDelete={() => setShowDeleteConfirm(item.id)}
    />
  );

  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="gap-5 px-5.5 pb-7 pt-sm">
          <ScreenHeader title={t("birthdays.title")} actions={<Fab label={t("birthdays.add")} onPress={() => router.push("/birthdays/new")} />} />

          {birthdays.length === 0 ? (
            <View className="flex-1 items-center justify-center py-10">
              <Text className="text-27 font-fig-med text-fg">{t("birthdays.empty")}</Text>
            </View>
          ) : (
            <FlatList
              data={birthdays}
              renderItem={renderItem}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ gap: 8.4 }}
              ListEmptyComponent={() => null}
            />
          )}
        </View>
      </ScrollView>

      {showDeleteConfirm && (
        <Pressable className="fixed inset-0 bg-black/50 items-center justify-center p-4" onPress={() => setShowDeleteConfirm(null)}>
          <View className="w-full max-w-md bg-white rounded-2xl p-6 gap-4" onStartShouldSetResponder={() => true}>
            <Text className="text-19 font-fig-bold text-fg">{t("birthdays.deleteConfirm")}</Text>
            <Text className="text-15 text-neutral-600">{t("birthdays.deleteConfirmMessage")}</Text>
            <View className="flex-row gap-3">
              <Pressable className="flex-1" onPress={() => setShowDeleteConfirm(null)}>
                <View className="items-center rounded-full bg-neutral-200 py-3.75">
                  <Text className="text-15.5 text-neutral-700 font-fig-heavy">{t("common.cancel")}</Text>
                </View>
              </Pressable>
              <Pressable className="flex-1" onPress={() => handleDelete(showDeleteConfirm)}>
                <View className="items-center rounded-full bg-error py-3.75">
                  <Text className="text-15.5 text-white font-fig-heavy">{t("common.delete")}</Text>
                </View>
              </Pressable>
            </View>
          </View>
        </Pressable>
      )}
    </Screen>
  );
}