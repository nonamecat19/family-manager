import { useDeleteReminder, useReminders, useUpsertReminder, type Reminder } from "@fm/api/finance";
import { useRouter } from "expo-router";
import { useState } from "react";
import { PlanRow, PlanSection, ReminderForm } from "@fm/ui/finance";
import { EmptyState, Fab, GateMessage, Loading, Screen, ScreenHeader, ScrollBody, Sheet, Text, showAlert } from "@fm/ui";

import { useI18n } from "@/components/i18n";
import { useLoadError } from "@/hooks/loadError.ts";
import { reminderKindIcon, reminderKindKey, useNewReminder } from "@/hooks/recurring.ts";

export default function RemindersScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loadError = useLoadError();

  const [creating, setCreating] = useState(false);

  const reminders = useReminders(true);
  const upsert = useUpsertReminder();
  const remove = useDeleteReminder();
  const draft = useNewReminder(() => setCreating(false));

  const list = reminders.data ?? [];

  const confirmRemove = (reminder: Reminder) => {
    showAlert(t("reminders.deleteTitle"), t("reminders.deleteBody", { title: reminder.title }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("common.delete"), style: "destructive", onPress: () => remove.mutate(reminder.id) },
    ]);
  };

  return (
    <Screen>
      <ScrollBody>
        <ScreenHeader title={t("reminders.title")} onBack={() => router.back()} backLabel={t("common.back")} />

        {reminders.isPending ? (
          <Loading label={t("common.loadingEllipsis")} />
        ) : reminders.isError ? (
          <GateMessage {...loadError(reminders.error, () => void reminders.refetch())} />
        ) : list.length === 0 ? (
          <EmptyState
            title={t("reminders.emptyTitle")}
            body={t("reminders.emptyBody")}
            action={{ label: t("reminders.new"), onPress: () => setCreating(true) }}
          />
        ) : (
          <>
            <PlanSection title={t("reminders.all")}>
              {list.map((reminder, index) => (
                <PlanRow
                  key={reminder.id}
                  title={reminder.title}
                  subtitle={t(reminderKindKey(reminder.kind))}
                  icon={reminderKindIcon(reminder.kind)}
                  note={reminder.enabled ? t("reminders.on") : t("reminders.off")}
                  onPress={() => upsert.mutate({ reminderId: reminder.id, kind: reminder.kind, title: reminder.title, enabled: !reminder.enabled })}
                  onLongPress={() => confirmRemove(reminder)}
                  divider={index < list.length - 1}
                />
              ))}
            </PlanSection>
            <Text variant="caption" tone="muted">
              {t("reminders.tapHint")}
            </Text>
          </>
        )}
      </ScrollBody>

      <Fab label={t("reminders.new")} onPress={() => setCreating(true)} />

      <Sheet visible={creating} onClose={() => setCreating(false)} title={t("reminders.new")} scroll>
        <ReminderForm
          strings={{ title: t("reminders.titleField"), save: t("common.save") }}
          title={draft.title}
          onChangeTitle={draft.setTitle}
          kinds={[
            { id: "custom", label: t("reminders.kindCustom") },
            { id: "budget", label: t("reminders.kindBudget") },
            { id: "recurring", label: t("reminders.kindRecurring") },
          ]}
          kind={draft.kind}
          onKind={draft.setKind}
          error={draft.error}
          busy={draft.busy}
          onSave={draft.save}
        />
      </Sheet>
    </Screen>
  );
}
