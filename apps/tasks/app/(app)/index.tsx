import { toDisplayError, toErrorText, useFamily, useMembers } from "@fm/api";
import { TaskStatus, useCompleteTask, useReopenTask, useTasks, type TaskListFilters } from "@fm/api/tasks";
import { Code } from "@connectrpc/connect";
import { useRouter } from "expo-router";
import { useState } from "react";

import { Button, Display, ErrorText, Fab, List, Loading, Screen, ScreenHeader, Spacer, Stack, Text } from "@fm/ui";
import { TaskFilters, TaskItem } from "@fm/ui/tasks";

import { tintsOf, useTaskText } from "../../components/task/view.ts";

type TaskFilter = NonNullable<TaskListFilters["filter"]>;

export default function TaskListScreen() {
  const { t, view, item } = useTaskText();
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
        <Stack paddingX="xl" paddingY="sm">
          <ScreenHeader title={t("tasks.title")} />
        </Stack>
        <Loading />
      </Screen>
    );
  }

  if (failed) {
    const code = (failed.error as { code?: Code }).code;
    const missingFamily = code === Code.FailedPrecondition;
    const shown = toDisplayError(failed.error, t("common.loadFailed"));
    return (
      <Screen>
        <Stack paddingX="xl" paddingY="sm">
          <ScreenHeader title={t("tasks.title")} />
        </Stack>
        <Stack grow justify="center" gap="lg" paddingX="xl">
          {missingFamily ? (
            <>
              <Display size={30}>{t("gate.noHouseholdTitle")}</Display>
              <Text variant="small" tone="muted">
                {t("gate.noHouseholdBody")}
              </Text>
              <Button testID="tasks-create-household" title={t("gate.createHousehold")} size="lg" onPress={() => router.push("/(app)/onboarding")} />
            </>
          ) : (
            <>
              <Text variant="small" tone="muted">
                {shown.message}
              </Text>
              {shown.reference ? (
                <Text variant="caption" tone="muted">
                  {t("common.errorReference", { ref: shown.reference })}
                </Text>
              ) : null}
              <Button testID="tasks-retry" title={t("common.tryAgain")} size="lg" onPress={() => void tasksQuery.refetch()} />
            </>
          )}
        </Stack>
      </Screen>
    );
  }

  const toggleError = completeTask.isError ? completeTask.error : reopenTask.isError ? reopenTask.error : null;
  const tasks = tasksQuery.data?.pages.flatMap((page) => page.tasks) ?? [];
  const busy = completeTask.isPending || reopenTask.isPending;
  const tint = tintsOf(members.data?.members ?? []);

  return (
    <Screen>
      <List
        testID="tasks-list"
        items={tasks}
        keyOf={(task) => task.id}
        padding="xl"
        gap="sm"
        refreshing={tasksQuery.isRefetching}
        onRefresh={() => void tasksQuery.refetch()}
        onEndReached={() => {
          if (tasksQuery.hasNextPage && !tasksQuery.isFetchingNextPage) void tasksQuery.fetchNextPage();
        }}
        loadingMore={tasksQuery.isFetchingNextPage}
        header={
          <Stack gap="lg" paddingY="xs">
            <ScreenHeader title={t("tasks.title")} />
            <TaskFilters
              value={filter}
              onChange={setFilter}
              labels={{ mine: t("tasks.filter.mine"), all: t("tasks.filter.all"), done: t("tasks.filter.done") }}
            />
            {toggleError ? <ErrorText testID="tasks-toggle-error">{toErrorText(toggleError, t("tasks.toggleFailed"))}</ErrorText> : null}
          </Stack>
        }
        empty={
          <Stack testID="tasks-empty" grow align="center" justify="center" paddingY="2xl">
            <Display size={27}>{t("tasks.empty")}</Display>
          </Stack>
        }
        footer={
          <Stack paddingY="2xl">
            <Spacer size="2xl" />
          </Stack>
        }
        renderItem={(task) => (
          <TaskItem
            task={view(task, undefined, tint)}
            strings={item}
            disabled={busy}
            onPress={() => router.push(`/tasks/${task.id}`)}
            onToggle={() => {
              completeTask.reset();
              reopenTask.reset();
              if (task.status === TaskStatus.OPEN) completeTask.mutate(task.id);
              else reopenTask.mutate(task.id);
            }}
          />
        )}
      />
      <Fab testID="tasks-add" label={t("tasks.add")} onPress={() => router.push("/tasks/new")} />
    </Screen>
  );
}
