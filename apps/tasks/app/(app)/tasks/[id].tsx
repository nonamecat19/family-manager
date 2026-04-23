import { toDisplayError, toErrorText } from "@fm/api";
import { useTask, useUpdateTask, useCompleteTask, useReopenTask, useDeleteTask } from "@fm/api/tasks";
import { Code } from "@connectrpc/connect";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Modal as NativeModal, Pressable, ScrollView, Text, View } from "react-native";

import { useI18n } from "../../../components/i18n/index.tsx";
import { BADGE_TEXT_MAX_SCALE, Button, Card, EmptyState, ErrorText, Icon, Screen, ScreenHeader, useTheme, dialogName } from "@fm/ui";
import { Priority, TaskStatus } from "@fm/api/tasks";
import { memberColor } from "../../../components/kit/tokens.ts";
import { priorityLabel, dueLabel } from "../../../components/task/utils.tsx";
import { TaskForm, type TaskFormData } from "../../../components/task/TaskForm.tsx";
import { useTaskMembers } from "../../../components/task/useTaskMembers.ts";
import { isMissingTask, isTaskId, queryableTaskId } from "../../../components/task/taskLink.ts";

export default function TaskDetailScreen() {
  const { t } = useI18n();
  const theme = useTheme();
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
  const [editData, setEditData] = useState<TaskFormData>({ title: "", assigneeUserIds: [] });

  const linkValid = isTaskId(taskId);
  const pending = linkValid && (taskQuery.isPending || membersState === "loading");
  const failed = taskQuery.isError ? taskQuery : membersState === "failed" ? members : null;
  const retry = () => {
    if (taskQuery.isError) void taskQuery.refetch();
    if (membersState !== "ready") retryMembers();
  };

  if (pending) {
    return (
      <Screen>
        <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center">
          <View className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        </View>
      </Screen>
    );
  }

  const taskErrorCode = taskQuery.isError ? (taskQuery.error as { code?: Code }).code : undefined;
  if (!linkValid || isMissingTask({ id: taskId, errorCode: taskErrorCode })) {
    return (
      <Screen>
        <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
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
        <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
        <View className="flex-1 justify-center gap-2.8 px-5.6 items-center">
          <Text className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</Text>
          {shown.reference ? <Text className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</Text> : null}
          <Pressable accessibilityRole="button" onPress={retry} className="items-center rounded-full bg-accent py-3.75 px-6">
            <Text className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  const task = taskQuery.data;
  if (!task) return null;

  const memberList = members.data?.members ?? [];
  const memberMap = new Map(memberList.map((m) => [m.userId, m]));
  const assignees = task.assigneeUserIds.map((id) => memberMap.get(id)).filter(Boolean);

  const clearActionErrors = () => {
    completeTask.reset();
    reopenTask.reset();
    deleteTask.reset();
  };

  const handleComplete = async () => {
    clearActionErrors();
    try {
      await completeTask.mutateAsync(task.id);
      await taskQuery.refetch();
    } catch {
      return;
    }
  };

  const handleReopen = async () => {
    clearActionErrors();
    try {
      await reopenTask.mutateAsync(task.id);
      await taskQuery.refetch();
    } catch {
      return;
    }
  };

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
      title: task.title,
      notes: task.notes,
      priority: task.priority,
      dueOn: task.dueOn,
      dueTime: task.dueTime,
      assigneeUserIds: [...task.assigneeUserIds],
    });
    setShowEditSheet(true);
  };

  const handleSave = async (data: typeof editData) => {
    try {
      await updateTask.mutateAsync({ id: task.id, ...data });
      await taskQuery.refetch();
      setShowEditSheet(false);
    } catch {
      return;
    }
  };

  const priorityColors: Record<number, string> = {
    [Priority.LOW]: theme.accent2.DEFAULT,
    [Priority.MEDIUM]: theme.accent.DEFAULT,
    [Priority.HIGH]: theme.danger,
    [Priority.URGENT]: theme.danger,
    [Priority.UNSPECIFIED]: theme.neutral[600],
  };

  const priorityBgColors: Record<number, string> = {
    [Priority.LOW]: theme.accent2[100],
    [Priority.MEDIUM]: theme.accent[100],
    [Priority.HIGH]: theme.neutral[100],
    [Priority.URGENT]: theme.neutral[100],
    [Priority.UNSPECIFIED]: theme.neutral[100],
  };

  const priorityColor = priorityColors[task.priority];
  const priorityBg = priorityBgColors[task.priority];
  const isDone = task.status === TaskStatus.DONE;
  const isOverdue = task.overdue;

  return (
    <Screen>
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View className="gap-5 px-5.5 pb-7 pt-sm">
          <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />

          <Card>
            <View className="p-lg gap-3">
              <View className="flex-row items-start gap-3">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: isDone }}
                  accessibilityLabel={isDone ? t("tasks.markOpen") : t("tasks.markDone")}
                  onPress={isDone ? handleReopen : handleComplete}
                  hitSlop={12}
                  className={`h-8 w-8 flex-none items-center justify-center rounded-full ${isDone ? "bg-accent" : "border-2 border-neutral-400"}`}
                >
                  {isDone ? <View className="h-4 w-4 rounded-full bg-white" /> : null}
                </Pressable>

                <View className="flex-1 min-w-0">
                  <View className="flex-row items-center gap-2 flex-wrap">
                    <Text className={`text-19 ${isDone ? "line-through text-neutral-500" : "text-fg"}`} style={{ fontFamily: "NunitoSans_700Bold" }} numberOfLines={2}>
                      {task.title}
                    </Text>
                    {task.priority !== Priority.UNSPECIFIED && task.priority !== Priority.MEDIUM ? (
                      <View className="flex-none rounded-full px-2.5 py-0.5" style={{ backgroundColor: priorityBg }}>
                        <Text className="text-11 font-fig-bold" style={{ color: priorityColor, fontFamily: "NunitoSans_700Bold" }}>
                          {priorityLabel(task.priority)}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {task.notes ? <Text className="mt-2 text-15 text-neutral-600">{task.notes}</Text> : null}

                  <View className="mt-3 flex-row items-center gap-2.5 flex-wrap">
                    {task.dueOn && (
                      <View className="flex-row items-center gap-1">
                        <Icon name="calendar-dots" size={14} color={theme.muted} />
                        <Text className={`text-13 ${isOverdue && !isDone ? "text-error" : "text-neutral-600"}`}>
                          {dueLabel(task.dueOn, task.dueTime, isOverdue)}
                        </Text>
                      </View>
                    )}

                    {assignees.length > 0 && (
                      <View className="flex-row items-center gap-1">
                        <Icon name="user" size={14} color={theme.muted} />
                        <View className="flex-row items-center -ml-1">
                          {assignees.slice(0, 3).map((member, index) => (
                            <View key={member!.userId} className="h-7 w-7 flex-none items-center justify-center rounded-full border-2 border-bg" style={{ backgroundColor: memberColor(index), marginLeft: index > 0 ? -8 : 0 }}>
                              <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} className="text-11 font-fig-bold" style={{ color: theme.neutral[100] }}>
                                {member!.displayName.slice(0, 2).toUpperCase()}
                              </Text>
                            </View>
                          ))}
                          {assignees.length > 3 && (
                            <View className="h-7 w-7 flex-none items-center justify-center rounded-full border-2 border-bg bg-neutral-200" style={{ marginLeft: -8 }}>
                              <Text maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE} className="text-11 font-fig-bold text-neutral-600">+{assignees.length - 3}</Text>
                            </View>
                          )}
                        </View>
                      </View>
                    )}
                  </View>
                </View>
              </View>

              <View className="mt-2 flex-row gap-2">
                <Button title={t("common.edit")} tone="quiet" onPress={openEdit} />
                <Button title={isDone ? t("tasks.markOpen") : t("tasks.markDone")} tone="quiet" onPress={isDone ? handleReopen : handleComplete} />
                <Button title={t("common.delete")} tone="quiet" onPress={() => setShowDeleteConfirm(true)} />
              </View>
              {actionError ? (
                <View testID="task-action-error" accessibilityRole="alert">
                  <ErrorText>{toErrorText(actionError, t("tasks.toggleFailed"))}</ErrorText>
                </View>
              ) : null}
            </View>
          </Card>
        </View>
      </ScrollView>

      <Modal visible={showDeleteConfirm} onClose={() => setShowDeleteConfirm(false)} accessibilityLabel={t("common.cancel")} title={t("tasks.deleteConfirm")}>
        <View className="rounded-2xl bg-bg p-6 gap-4">
          <Text className="text-19 font-fig-bold text-fg">{t("tasks.deleteConfirm")}</Text>
          <Text className="text-15 text-neutral-600">{t("tasks.deleteConfirmMessage")}</Text>
          <View className="flex-row gap-3">
            <Button title={t("common.cancel")} tone="quiet" onPress={() => setShowDeleteConfirm(false)} />
            <Button title={t("common.delete")} tone="danger" onPress={handleDelete} />
          </View>
        </View>
      </Modal>

      <EditTaskSheet
        visible={showEditSheet}
        onClose={() => setShowEditSheet(false)}
        members={memberList}
        initialData={editData}
        onSave={handleSave}
        errorMessage={updateTask.isError ? toErrorText(updateTask.error, t("common.loadFailed")) : undefined}
      />
    </Screen>
  );
}

function Modal({ visible, onClose, accessibilityLabel, title, children }: { visible: boolean; onClose: () => void; accessibilityLabel: string; title: string; children: React.ReactNode }) {
  if (!visible) return null;
  return (
    <NativeModal visible transparent animationType="fade" onRequestClose={onClose} {...dialogName(title)}>
      <View className="flex-1 items-center justify-center p-4">
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onClose} className="absolute inset-0 bg-neutral-900/50" />
        <View className="w-full">{children}</View>
      </View>
    </NativeModal>
  );
}

function EditTaskSheet({
  visible,
  onClose,
  members,
  initialData,
  onSave,
  errorMessage,
}: {
  visible: boolean;
  onClose: () => void;
  members: Array<{ userId: string; displayName: string; email: string }>;
  initialData: TaskFormData;
  onSave: (data: TaskFormData) => Promise<void>;
  errorMessage?: string;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  if (!visible) return null;

  return (
    <Modal visible onClose={onClose} accessibilityLabel={t("common.cancel")} title={t("common.edit")}>
      <KeyboardAvoidingView behavior="padding" className="w-full max-h-[90%] rounded-t-[28px] bg-bg">
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
          <View className="flex-row items-center justify-between">
            <Text className="text-19 font-fig-bold text-fg">{t("common.edit")}</Text>
            <Pressable onPress={onClose} hitSlop={16}>
              <Icon name="x" size={24} color={theme.muted} />
            </Pressable>
          </View>
          <TaskForm
            members={members}
            initialData={initialData}
            onSave={onSave}
            onClose={onClose}
          />
          {errorMessage ? <Text className="text-13 text-error">{errorMessage}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
