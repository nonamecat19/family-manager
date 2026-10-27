import { toDisplayError, useFamily, useMembers, useTasks, type Task, type TaskFilter } from "@fm/api";
import { Code } from "@connectrpc/connect";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, View } from "react-native";

import { useI18n } from "../../components/i18n/index.tsx";
import { Fab, Screen, ScreenHeader } from "@fm/ui";

import { TaskItem } from "../../components/task/TaskItem.tsx";
import { TaskFilters } from "../../components/task/TaskFilters.tsx";

export default function TaskListScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const family = useFamily();
  const members = useMembers(family.data?.family?.id ?? "");

  const [filter, setFilter] = useState<TaskFilter>("mine");

  const tasksQuery = useTasks({ filter });
  const pending = tasksQuery.isPending || family.isPending || members.isPending;
  const failed = tasksQuery.isError ? tasksQuery : family.isError ? family : members.isError ? members : null;

  if (pending) {
    return (
      <Screen>
        <ScreenHeader title={t("tasks.title")} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#E07A5F" />
        </View>
      </Screen>
    );
  }

  if (failed) {
    const code = (failed.error as { code?: Code }).code;
    if (code === Code.FailedPrecondition) {
      return (
        <Screen>
          <ScreenHeader title={t("tasks.title")} />
          <View className="flex-1 justify-center gap-4.5 px-5.5">
            <View className="text-30 font-fig-bold text-fg">{t("gate.noHouseholdTitle")}</View>
            <View className="text-15.5 leading-[23px] text-neutral-700">{t("gate.noHouseholdBody")}</View>
            <View className="items-center">
              <View onPress={() => router.push("/(app)/onboarding")} className="items-center rounded-full bg-accent py-3.75 px-6">
                <View className="text-15.5 text-white font-fig-heavy">{t("gate.createHousehold")}</View>
              </View>
            </View>
          </View>
        </Screen>
      );
    }

    const shown = toDisplayError(failed.error, t("common.loadFailed"));
    return (
      <Screen>
        <ScreenHeader title={t("tasks.title")} />
        <View className="flex-1 justify-center gap-2.8 px-5.6">
          <View className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</View>
          {shown.reference ? <View className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</View> : null}
          <View onPress={() => void tasksQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <View className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</View>
          </View>
        </View>
      </Screen>
    );
  }

  const tasks = tasksQuery.data ?? [];
  const memberList = members.data ?? [];
  const memberColorMap = new Map(memberList.map((m, i) => [m.userId, memberColor(i)]));

  const handleTaskPress = (task: Task) => {
    router.push(`/tasks/${task.id}`);
  };

  const renderItem = ({ item }: { item: Task }) => (
    <TaskItem
      task={item}
      memberColors={memberColorMap}
      onPress={() => handleTaskPress(item)}
      onToggle={() => {
        if (item.status === 1) {
          tasksQuery.mutate(item.id);
        }
      }}
    />
  );

  const filterLabels: Record<TaskFilter, string> = {
    mine: t("tasks.filter.mine"),
    all: t("tasks.filter.all"),
    done: t("tasks.filter.done"),
  };

  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="gap-5 px-5.5 pb-7 pt-sm">
          <ScreenHeader title={t("tasks.title")} actions={<Fab label={t("tasks.add")} onPress={() => router.push("/tasks/new")} />} />

          <TaskFilters filter={filter} onChange={setFilter} labels={filterLabels} />

          {tasks.length === 0 ? (
            <View className="flex-1 items-center justify-center py-10">
              <View className="text-27 font-fig-med text-fg">{t("tasks.empty")}</View>
            </View>
          ) : (
            <FlatList
              data={tasks}
              renderItem={renderItem}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ gap: 8.4 }}
              ListEmptyComponent={() => null}
            />
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}