import { toDisplayError, toErrorText } from "@fm/api";
import { Code } from "@connectrpc/connect";
import { useRouter } from "expo-router";
import { useWindowDimensions } from "react-native";

import { Button, Display, EmptyState, ErrorText, Fab, List, Loading, Screen, ScreenHeader, Spacer, Stack, Text } from "@fm/ui";
import { TaskFilters, TaskItem, tasksSideBySide } from "@fm/ui/tasks";

import { useTaskList } from "../../components/task/useTaskList.ts";
import { useTaskText } from "../../components/task/view.ts";

export default function TaskListScreen() {
  const { t, view, item } = useTaskText();
  const router = useRouter();
  const { tasksQuery, filter, setFilter, pending, failed, toggleError, tasks, busy, memberList, toggle, loadMore } = useTaskList();
  const { width } = useWindowDimensions();

  if (tasksSideBySide(width)) {
    return (
      <Stack grow justify="center">
        <EmptyState testID="tasks-none-open" icon="check-square" title={t("tasks.noneOpen")} body={t("tasks.noneOpenBody")} />
      </Stack>
    );
  }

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
        onEndReached={loadMore}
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
            task={view(task, memberList)}
            strings={item}
            disabled={busy}
            onPress={() => router.push(`/tasks/${task.id}`)}
            onToggle={() => toggle(task)}
          />
        )}
      />
      <Fab testID="tasks-add" label={t("tasks.add")} onPress={() => router.push("/tasks/new")} />
    </Screen>
  );
}
