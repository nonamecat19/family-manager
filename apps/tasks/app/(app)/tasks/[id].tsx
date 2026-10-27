import { toDisplayError, useMembers, useTask, useUpdateTask, useCompleteTask, useReopenTask, useDeleteTask, type Task } from "@fm/api";
import { Code } from "@connectrpc/connect";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";

import { useI18n } from "../../../components/i18n/index.tsx";
import { Button, Card, Icon, Screen, ScreenHeader, memberColor } from "@fm/ui";
import { Priority, TaskStatus } from "@fm/sdk/tasks/v1/tasks_pb";
import { priorityLabel, dueLabel } from "../../../components/task/utils.tsx";
import { TaskForm } from "../../../components/task/TaskForm.tsx";

export default function TaskDetailScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const taskId = params.id;

  const taskQuery = useTask(taskId);
  const members = useMembers("");
  const updateTask = useUpdateTask();
  const completeTask = useCompleteTask();
  const reopenTask = useReopenTask();
  const deleteTask = useDeleteTask();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showEditSheet, setShowEditSheet] = useState(false);
  const [editData, setEditData] = useState<Partial<Task> & { assigneeUserIds: string[] }>({ assigneeUserIds: [] });

  const pending = taskQuery.isPending || members.isPending;
  const failed = taskQuery.isError ? taskQuery : members.isError ? members : null;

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

  if (failed) {
    const code = (failed.error as { code?: Code }).code;
    if (code === Code.NotFound) {
      return (
        <Screen>
          <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
          <View className="flex-1 justify-center gap-2.8 px-5.6 items-center">
            <View className="text-13.5 leading-[21px] text-neutral-600">{t("common.loadFailed")}</View>
            <View onPress={() => void taskQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
              <View className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</View>
            </View>
          </View>
        </Screen>
      );
    }
    const shown = toDisplayError(failed.error, t("common.loadFailed"));
    return (
      <Screen>
        <ScreenHeader title={t("tasks.title")} onBack={() => router.back()} />
        <View className="flex-1 justify-center gap-2.8 px-5.6 items-center">
          <View className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</View>
          {shown.reference ? <View className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</View> : null}
          <View onPress={() => void taskQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <View className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</View>
          </View>
        </View>
      </Screen>
    );
  }

  const task = taskQuery.data;
  if (!task) return null;

  const memberList = members.data ?? [];
  const memberMap = new Map(memberList.map((m) => [m.userId, m]));
  const assignees = task.assigneeUserIds.map((id) => memberMap.get(id)).filter(Boolean);

  const handleComplete = async () => {
    await completeTask.mutateAsync(task.id);
    await taskQuery.refetch();
  };

  const handleReopen = async () => {
    await reopenTask.mutateAsync(task.id);
    await taskQuery.refetch();
  };

  const handleDelete = async () => {
    await deleteTask.mutateAsync(task.id);
    router.back();
  };

  const openEdit = () => {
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
    await updateTask.mutateAsync({ id: task.id, ...data });
    await taskQuery.refetch();
    setShowEditSheet(false);
  };

  const priorityColors: Record<number, string> = {
    [Priority.LOW]: "#8FBC8F",
    [Priority.MEDIUM]: "#E07A5F",
    [Priority.HIGH]: "#EF4444",
    [Priority.URGENT]: "#DC2626",
    [Priority.UNSPECIFIED]: "#9CA3AF",
  };

  const priorityBgColors: Record<number, string> = {
    [Priority.LOW]: "#ECFDF5",
    [Priority.MEDIUM]: "#FEF3E2",
    [Priority.HIGH]: "#FEF2F2",
    [Priority.URGENT]: "#FEF2F2",
    [Priority.UNSPECIFIED]: "#F3F4F6",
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
                  accessibilityLabel={isDone ? t("tasks.markOpen") : t("tasks.markDone")}
                  accessibilityState={{ selected: isDone }}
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
                        <Icon name="calendar" size={14} color="#9CA3AF" />
                        <Text className={`text-13 ${isOverdue && !isDone ? "text-error" : "text-neutral-600"}`}>
                          {dueLabel(task.dueOn, task.dueTime, isOverdue)}
                        </Text>
                      </View>
                    )}

                    {assignees.length > 0 && (
                      <View className="flex-row items-center gap-1">
                        <Icon name="user" size={14} color="#9CA3AF" />
                        <View className="flex-row items-center -ml-1">
                          {assignees.slice(0, 3).map((member, index) => (
                            <View key={member!.userId} className="h-7 w-7 flex-none items-center justify-center rounded-full border-2 border-bg" style={{ backgroundColor: memberColor(index).bg, marginLeft: index > 0 ? -8 : 0 }}>
                              <Text className="text-11 font-fig-bold" style={{ color: memberColor(index).fg }}>
                                {member!.displayName.slice(0, 2).toUpperCase()}
                              </Text>
                            </View>
                          ))}
                          {assignees.length > 3 && (
                            <View className="h-7 w-7 flex-none items-center justify-center rounded-full border-2 border-bg bg-neutral-200" style={{ marginLeft: -8 }}>
                              <Text className="text-11 font-fig-bold text-neutral-600">+{assignees.length - 3}</Text>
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
            </View>
          </Card>
        </View>
      </ScrollView>

      <Modal visible={showDeleteConfirm} onClose={() => setShowDeleteConfirm(false)}>
        <View className="rounded-2xl bg-white p-6 gap-4">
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
        task={task}
        members={memberList}
        initialData={editData}
        onSave={handleSave}
      />
    </Screen>
  );
}

function Modal({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  if (!visible) return null;
  return (
    <View className="flex-1 bg-black/50 items-center justify-center p-4" onStartShouldSetResponder={onClose}>
      <View onStartShouldSetResponder={() => true}>{children}</View>
    </View>
  );
}

function EditTaskSheet({
  visible,
  onClose,
  members,
  initialData,
  onSave,
}: {
  visible: boolean;
  onClose: () => void;
  members: Array<{ userId: string; displayName: string; email: string }>;
  initialData: Partial<Task> & { assigneeUserIds: string[] };
  onSave: (data: typeof initialData) => Promise<void>;
}) {
  if (!visible) return null;

  return (
    <Modal visible={true} onClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="w-full max-h-[90%] bg-white rounded-t-[28px] rounded-b-none">
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
          <View className="flex-row items-center justify-between">
            <Text className="text-19 font-fig-bold text-fg">{t("common.edit")}</Text>
            <Pressable onPress={onClose} hitSlop={16}>
              <Icon name="x" size={24} color="#9CA3AF" />
            </Pressable>
          </View>
          <TaskForm
            members={members}
            initialData={initialData}
            onSave={onSave}
            onClose={onClose}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}