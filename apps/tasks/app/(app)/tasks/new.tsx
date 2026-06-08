import { toDisplayError, toErrorText } from "@fm/api";
import { useCreateTask } from "@fm/api/tasks";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { useCallback, useState } from "react";

import { Button, KeyboardArea, Loading, Screen, ScreenHeader, ScrollArea, Stack, Text } from "@fm/ui";
import { TaskForm, type TaskFormValue } from "@fm/ui/tasks";

import { useTaskMembers } from "../../../components/task/useTaskMembers.ts";
import { difficultyValue, memberViews, priorityValue, useTaskText } from "../../../components/task/view.ts";
import { pressSave, useTaskShortcuts } from "../../../components/task/shortcuts.ts";
import { wireTime } from "../../../components/task/wire.ts";

const EMPTY: TaskFormValue = { title: "", notes: "", priority: "medium", dueOn: "", dueTime: "", assigneeIds: [], difficulty: "none" };

export default function NewTaskScreen() {
  const { t, locale, form } = useTaskText();
  const router = useRouter();
  const { members, state, retry } = useTaskMembers();
  const createTask = useCreateTask();
  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const focused = useIsFocused();
  useTaskShortcuts({ save: pressSave, close }, focused);
  const [visit, setVisit] = useState(0);
  const { reset } = createTask;
  useFocusEffect(
    useCallback(
      () => () => {
        reset();
        setVisit((count) => count + 1);
      },
      [reset],
    ),
  );

  if (state === "loading") {
    return (
      <Screen>
        <Stack padding="xl">
          <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
        </Stack>
        <Loading />
      </Screen>
    );
  }

  if (state === "failed" || state === "missingFamily") {
    const shown = state === "failed" ? toDisplayError(members.error, t("common.loadFailed")) : { message: t("common.loadFailed"), reference: undefined };
    return (
      <Screen>
        <Stack padding="xl">
          <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
        </Stack>
        <Stack grow justify="center" align="center" gap="md" paddingX="xl">
          <Text variant="small" tone="muted" align="center">
            {shown.message}
          </Text>
          {shown.reference ? (
            <Text variant="caption" tone="muted">
              {t("common.errorReference", { ref: shown.reference })}
            </Text>
          ) : null}
          <Button title={t("common.tryAgain")} size="lg" onPress={retry} />
        </Stack>
      </Screen>
    );
  }

  const save = async (value: TaskFormValue) => {
    try {
      await createTask.mutateAsync({
        title: value.title,
        notes: value.notes,
        priority: priorityValue(value.priority),
        difficulty: difficultyValue(value.difficulty ?? "none"),
        dueOn: value.dueOn,
        dueTime: wireTime(value.dueTime, ""),
        assigneeUserIds: [...value.assigneeIds],
      });
      router.back();
    } catch {
      return;
    }
  };

  return (
    <Screen>
      <KeyboardArea>
        <ScrollArea padding="xl" gap="lg">
          <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
          <TaskForm
            key={visit}
            initial={EMPTY}
            members={memberViews(members.data?.members ?? [])}
            strings={form}
            locale={locale}
            autoFocus
            onSave={save}
            onCancel={() => router.back()}
            error={createTask.isError ? toErrorText(createTask.error, t("common.loadFailed")) : undefined}
          />
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
