import { toDisplayError, toErrorText } from "@fm/api";
import { useCreateTask } from "@fm/api/tasks";
import { useRouter } from "expo-router";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";

import { useI18n } from "../../../components/i18n/index.tsx";
import { Screen, ScreenHeader } from "@fm/ui";
import { TaskForm, type TaskFormData } from "../../../components/task/TaskForm.tsx";
import { useTaskMembers } from "../../../components/task/useTaskMembers.ts";

export default function NewTaskScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const { members, state, retry } = useTaskMembers();
  const createTask = useCreateTask();

  if (state === "loading") {
    return (
      <Screen>
        <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center">
          <View className="h-6 w-6 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        </View>
      </Screen>
    );
  }

  if (state === "failed" || state === "missingFamily") {
    const shown = state === "failed" ? toDisplayError(members.error, t("common.loadFailed")) : { message: t("common.loadFailed"), reference: undefined };
    return (
      <Screen>
        <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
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

  const handleSave = async (data: TaskFormData) => {
    try {
      await createTask.mutateAsync(data);
      router.back();
    } catch {
      return;
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 16 }}>
          <ScreenHeader title={t("tasks.add")} onBack={() => router.back()} />
          <TaskForm
            members={members.data?.members ?? []}
            initialData={{ title: "", assigneeUserIds: [] }}
            onSave={handleSave}
            onClose={() => router.back()}
          />
          {createTask.isError ? <Text className="text-13 text-error">{toErrorText(createTask.error, t("common.loadFailed"))}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
