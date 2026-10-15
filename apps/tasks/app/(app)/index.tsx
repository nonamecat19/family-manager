import { toDisplayError, toErrorText, useFamily, useMembers } from "@fm/api";
import {
  TaskStatus,
  useCompleteTask,
  useReopenTask,
  useTasks,
  type Task,
  type TaskListFilters,
} from "@fm/api/tasks";
import type { Theme } from "@fm/theme";
import { Code } from "@connectrpc/connect";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.tsx";
import { ErrorText, Fab, Screen, ScreenHeader, useTheme } from "@fm/ui";

import { TaskItem } from "../../components/task/TaskItem.tsx";
import { TaskFilters } from "../../components/task/TaskFilters.tsx";

type TaskFilter = NonNullable<TaskListFilters["filter"]>;

export default function TaskListScreen() {
  const { t } = useI18n();
  const theme = useTheme();
  const router = useRouter();
  const family = useFamily();
  const members = useMembers(family.data?.family?.id ?? "");
  const completeTask = useCompleteTask();
  const reopenTask = useReopenTask();

  const [filter, setFilter] = useState<TaskFilter>("mine");

  const tasksQuery = useTasks({ filter });
  const pending = tasksQuery.isPending || family.isPending || members.isPending;
  const failed = tasksQuery.isError ? tasksQuery : family.isError ? family : members.isError ? members : null;

  if (pending) {
    return (
      <Screen>
        <ScreenHeader title={t("tasks.title")} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.accent.DEFAULT} />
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
            <Text className="text-30 font-fig-bold text-fg">{t("gate.noHouseholdTitle")}</Text>
            <Text className="text-15.5 leading-[23px] text-neutral-700">{t("gate.noHouseholdBody")}</Text>
            <View className="items-center">
              <Pressable testID="tasks-create-household" accessibilityRole="button" onPress={() => router.push("/(app)/onboarding")} className="items-center rounded-full bg-accent py-3.75 px-6">
                <Text className="text-15.5 text-white font-fig-heavy">{t("gate.createHousehold")}</Text>
              </Pressable>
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
          <Text className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</Text>
          {shown.reference ? <Text className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</Text> : null}
          <Pressable testID="tasks-retry" accessibilityRole="button" onPress={() => void tasksQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <Text className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const toggleError = completeTask.isError ? completeTask.error : reopenTask.isError ? reopenTask.error : null;
  const tasks = tasksQuery.data?.pages.flatMap((page) => page.tasks) ?? [];
  const memberList = members.data?.members ?? [];
  const memberColorMap = new Map(memberList.map((member, index) => [member.userId, memberColor(index, theme)]));

  const handleTaskPress = (task: Task) => {
    router.push(`/tasks/${task.id}`);
  };

  const renderItem = ({ item }: { item: Task }) => (
    <TaskItem
      task={item}
      memberColors={memberColorMap}
      onPress={() => handleTaskPress(item)}
      disabled={completeTask.isPending || reopenTask.isPending}
      onToggle={() => {
        completeTask.reset();
        reopenTask.reset();
        if (item.status === TaskStatus.OPEN) {
          completeTask.mutate(item.id);
        } else {
          reopenTask.mutate(item.id);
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
      <FlatList
        testID="tasks-list"
        data={tasks}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ gap: 8.4, paddingHorizontal: 22, paddingBottom: 112 }}
        refreshing={tasksQuery.isRefetching}
        onRefresh={() => void tasksQuery.refetch()}
        onEndReached={() => {
          if (tasksQuery.hasNextPage && !tasksQuery.isFetchingNextPage) void tasksQuery.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View className="gap-5 pt-sm pb-1">
            <ScreenHeader title={t("tasks.title")} />
            <TaskFilters filter={filter} onChange={setFilter} labels={filterLabels} />
            {toggleError ? (
              <View testID="tasks-toggle-error" accessibilityRole="alert">
                <ErrorText>{toErrorText(toggleError, t("tasks.toggleFailed"))}</ErrorText>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View testID="tasks-empty" className="flex-1 items-center justify-center py-10">
            <Text className="text-27 font-fig-med text-fg">{t("tasks.empty")}</Text>
          </View>
        }
        ListFooterComponent={tasksQuery.isFetchingNextPage ? <ActivityIndicator /> : undefined}
      />
      <Fab testID="tasks-add" label={t("tasks.add")} onPress={() => router.push("/tasks/new")} />
    </Screen>
  );
}

function memberColor(index: number, theme: Theme) {
  const colors = [theme.accent.DEFAULT, theme.accent2.DEFAULT, theme.neutral[700], theme.neutral[600], theme.neutral[500]];
  return { bg: colors[index % colors.length] ?? theme.neutral[700], fg: theme.neutral[100] };
}
