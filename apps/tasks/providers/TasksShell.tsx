import { toErrorText } from "@fm/api";
import { AppShell, Button, ErrorText, Loading, Text, type ShellAction, type ShellItem } from "@fm/ui";
import { TaskFilters, TaskItem, TasksWorkspace } from "@fm/ui/tasks";
import { Slot, useGlobalSearchParams, useRouter, useSegments } from "expo-router";

import { useTaskList } from "../components/task/useTaskList.ts";
import { useTaskText } from "../components/task/view.ts";

type Section = "tasks" | "birthdays" | "settings";

const PATHS: Record<Section, "/" | "/birthdays" | "/settings"> = { tasks: "/", birthdays: "/birthdays", settings: "/settings" };

function sectionOf(segment: string | undefined): Section {
  return segment === "birthdays" || segment === "settings" ? segment : "tasks";
}

export function TasksShell() {
  const { t, view, item } = useTaskText();
  const router = useRouter();
  const segments = useSegments() as string[];
  const params = useGlobalSearchParams<{ id?: string }>();
  const list = useTaskList();
  const section = sectionOf(segments[1]);
  const items: ShellItem[] = [
    { key: "tasks", label: t("app.tasks"), icon: "circle" },
    { key: "birthdays", label: t("app.birthdays"), icon: "heart" },
    { key: "settings", label: t("app.settings"), icon: "sliders-horizontal" },
  ];
  const action: ShellAction = { label: t("tasks.add"), icon: "plus", onPress: () => router.push("/tasks/new") };
  const select = (key: string) => router.push(PATHS[sectionOf(key)]);

  if (section !== "tasks") {
    return (
      <AppShell title={t("gate.appName")} items={items} current={section} onSelect={select} action={action}>
        <Slot />
      </AppShell>
    );
  }

  const openId = segments[2] === "[id]" ? params.id : undefined;

  return (
    <TasksWorkspace
      title={t("gate.appName")}
      items={items}
      current="tasks"
      onSelect={select}
      action={action}
      emptyTitle={t("tasks.noneOpen")}
      emptyBody={t("tasks.noneOpenBody")}
      open={<Slot />}
      list={
        <>
          <TaskFilters
            value={list.filter}
            onChange={list.setFilter}
            labels={{ mine: t("tasks.filter.mine"), all: t("tasks.filter.all"), done: t("tasks.filter.done") }}
          />
          {list.toggleError ? <ErrorText testID="tasks-toggle-error">{toErrorText(list.toggleError, t("tasks.toggleFailed"))}</ErrorText> : null}
          {list.pending ? (
            <Loading />
          ) : list.failed ? (
            <>
              <ErrorText>{toErrorText(list.failed.error, t("common.loadFailed"))}</ErrorText>
              <Button testID="tasks-retry" title={t("common.tryAgain")} onPress={() => void list.tasksQuery.refetch()} />
            </>
          ) : list.tasks.length === 0 ? (
            <Text testID="tasks-empty" variant="small" tone="muted">
              {t("tasks.empty")}
            </Text>
          ) : (
            list.tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={view(task, undefined, list.tint)}
                strings={item}
                disabled={list.busy}
                selected={task.id === openId}
                onPress={() => router.push(`/tasks/${task.id}`)}
                onToggle={() => list.toggle(task)}
              />
            ))
          )}
          {list.tasksQuery.hasNextPage ? (
            <Button title={t("tasks.showMore")} tone="quiet" busy={list.tasksQuery.isFetchingNextPage} onPress={list.loadMore} />
          ) : null}
        </>
      }
    />
  );
}
