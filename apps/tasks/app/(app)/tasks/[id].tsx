import { toDisplayError, toErrorText } from "@fm/api";
import { TaskStatus, useCompleteTask, useDeleteTask, useReopenTask, useTask, useUpdateTask } from "@fm/api/tasks";
import { Code } from "@connectrpc/connect";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { Button, Dialog, EmptyState, Loading, Screen, ScreenHeader, ScrollArea, Sheet, Stack, Text } from "@fm/ui";
import { TaskDetail, TaskForm, type TaskFormValue } from "@fm/ui/tasks";

import { isMissingTask, isTaskId, queryableTaskId } from "../../../components/task/taskLink.ts";
import { useTaskMembers } from "../../../components/task/useTaskMembers.ts";
import { changedDifficulty } from "../../../components/task/difficulty.ts";
import { difficultyValue, difficultyView, memberViews, priorityChoice, tintsOf, priorityValue, useTaskText } from "../../../components/task/view.ts";
import { pressSave, useTaskShortcuts } from "../../../components/task/shortcuts.ts";
import { pickerTime, wireTime } from "../../../components/task/wire.ts";

export default function TaskDetailScreen() {
  const { t, locale, view, detail, form } = useTaskText();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const taskId = params.id;

  const taskQuery = useTask(queryableTaskId(taskId));
  const { members, state: membersState, retry: retryMembers } = useTaskMembers();
  const updateTask = useUpdateTask();
  const completeTask = useCompleteTask();
  const reopenTask = useReopenTask();
  const deleteTask = useDeleteTask();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showEditSheet, setShowEditSheet] = useState(false);
  const [editData, setEditData] = useState<{ value: TaskFormValue; dueTime: string } | null>(null);

  const clearActionErrors = () => {
    completeTask.reset();
    reopenTask.reset();
    deleteTask.reset();
  };

  const handleToggle = async () => {
    const current = taskQuery.data;
    if (!current || completeTask.isPending || reopenTask.isPending) return;
    clearActionErrors();
    try {
      if (current.status === TaskStatus.DONE) await reopenTask.mutateAsync(current.id);
      else await completeTask.mutateAsync(current.id);
      await taskQuery.refetch();
    } catch {
      return;
    }
  };

  useEffect(() => {
    completeTask.reset();
    reopenTask.reset();
    deleteTask.reset();
    updateTask.reset();
  }, [taskId]);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  const focused = useIsFocused();
  useTaskShortcuts({ done: () => void handleToggle(), close, save: showEditSheet ? pressSave : undefined }, focused);

  const linkValid = isTaskId(taskId);
  const pending = linkValid && (taskQuery.isPending || membersState === "loading");
  const failed = taskQuery.isError ? taskQuery : membersState === "failed" ? members : null;
  const retry = () => {
    if (taskQuery.isError) void taskQuery.refetch();
    if (membersState !== "ready") retryMembers();
  };
  const header = (
    <Stack padding="xl">
      <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
    </Stack>
  );

  if (pending) {
    return (
      <Screen>
        {header}
        <Loading />
      </Screen>
    );
  }

  const taskErrorCode = taskQuery.isError ? (taskQuery.error as { code?: Code }).code : undefined;
  if (!linkValid || isMissingTask({ id: taskId, errorCode: taskErrorCode })) {
    return (
      <Screen>
        {header}
        <EmptyState
          testID="task-not-found"
          title={t("tasks.notFound")}
          body={t("tasks.notFoundBody")}
          action={{ label: t("tasks.backToList"), onPress: () => router.replace("/") }}
        />
      </Screen>
    );
  }

  if (failed || membersState === "missingFamily") {
    const shown = failed ? toDisplayError(failed.error, t("common.loadFailed")) : { message: t("common.loadFailed"), reference: undefined };
    return (
      <Screen>
        {header}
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

  const task = taskQuery.data;
  if (!task) return null;

  const memberList = members.data?.members ?? [];
  const names = new Map(memberList.map((member) => [member.userId, member.displayName]));
  const shownTask = view(task, (userId) => (names.get(userId) ?? "").slice(0, 2).toUpperCase(), tintsOf(memberList));
  const taskView = { ...shownTask, assignees: shownTask.assignees.filter((assignee) => names.has(assignee.id)) };

  const handleDelete = async () => {
    clearActionErrors();
    try {
      await deleteTask.mutateAsync(task.id);
    } catch {
      setShowDeleteConfirm(false);
      return;
    }
    router.back();
  };

  const actionError = completeTask.isError ? completeTask.error : reopenTask.isError ? reopenTask.error : deleteTask.isError ? deleteTask.error : null;

  const openEdit = () => {
    clearActionErrors();
    setEditData({
      value: {
        title: task.title,
        notes: task.notes,
        priority: priorityChoice(task.priority),
        dueOn: task.dueOn,
        dueTime: pickerTime(task.dueTime),
        assigneeIds: [...task.assigneeUserIds],
        difficulty: difficultyView(task.difficulty),
      },
      dueTime: task.dueTime,
    });
    setShowEditSheet(true);
  };

  const handleSave = async (value: TaskFormValue) => {
    const before = editData?.value.difficulty;
    const difficulty = before === undefined ? undefined : changedDifficulty(before, value.difficulty);
    try {
      await updateTask.mutateAsync({
        id: task.id,
        title: value.title,
        notes: value.notes,
        priority: priorityValue(value.priority),
        difficulty: difficulty === undefined ? undefined : difficultyValue(difficulty),
        dueOn: value.dueOn,
        dueTime: wireTime(value.dueTime, editData?.dueTime ?? ""),
        assigneeUserIds: [...value.assigneeIds],
      });
      await taskQuery.refetch();
      setShowEditSheet(false);
    } catch {
      return;
    }
  };

  return (
    <Screen>
      <ScrollArea padding="xl" gap="lg">
        <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
        <TaskDetail
          task={taskView}
          strings={detail}
          error={actionError ? toErrorText(actionError, t("tasks.toggleFailed")) : undefined}
          onToggle={() => void handleToggle()}
          onEdit={openEdit}
          onDelete={() => setShowDeleteConfirm(true)}
        />
      </ScrollArea>

      <Dialog
        visible={showDeleteConfirm}
        title={t("tasks.deleteConfirm")}
        message={t("tasks.deleteConfirmMessage")}
        confirmLabel={t("common.delete")}
        tone="danger"
        onConfirm={() => void handleDelete()}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      <Sheet visible={showEditSheet} onClose={() => setShowEditSheet(false)} title={t("common.edit")} scroll>
        {showEditSheet && editData ? (
          <TaskForm
            initial={editData.value}
            members={memberViews(memberList)}
            strings={form}
            locale={locale}
            autoFocus
            onSave={handleSave}
            onCancel={() => setShowEditSheet(false)}
            error={updateTask.isError ? toErrorText(updateTask.error, t("common.loadFailed")) : undefined}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}
