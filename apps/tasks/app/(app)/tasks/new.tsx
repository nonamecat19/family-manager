import { toDisplayError, useMembers, useCreateTask } from "@fm/api";
import { useRouter } from "expo-router";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";

import { useI18n } from "../../../components/i18n/index.tsx";
import { Screen, ScreenHeader } from "@fm/ui";
import { Priority } from "@fm/sdk/tasks/v1/tasks_pb";
import { TaskForm } from "../../../components/task/TaskForm.tsx";

export default function NewTaskScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const members = useMembers("");
  const createTask = useCreateTask();

  const pending = members.isPending;
  const failed = members.isError ? members : null;

  if (pending) {
    return (
      <Screen>
        <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center">
          <View className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        </View>
      </Screen>
    );
  }

  if (failed) {
    const shown = toDisplayError(failed.error, t("common.loadFailed"));
    return (
      <Screen>
        <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
        <View className="flex-1 justify-center gap-2.8 px-5.6 items-center">
          <View className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</View>
          {shown.reference ? <View className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</View> : null}
          <View onPress={() => void members.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <View className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</View>
          </View>
        </View>
      </Screen>
    );
  }

  const handleSave = async (data: {
    title: string;
    notes?: string;
    priority?: Priority;
    dueOn?: string;
    dueTime?: string;
    assigneeUserIds?: string[];
  }) => {
    try {
      await createTask.mutateAsync({
        title: data.title,
        notes: data.notes ?? "",
        priority: data.priority ?? Priority.MEDIUM,
        dueOn: data.dueOn ?? "",
        dueTime: data.dueTime ?? "",
        assigneeUserIds: data.assigneeUserIds ?? [],
      });
      router.back();
    } catch {
      // Error handled by mutation
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 16 }}>
          <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
          <TaskForm
            members={members.data ?? []}
            initialData={{ title: "", assigneeUserIds: [] }}
            onSave={handleSave}
            onClose={() => router.back()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}