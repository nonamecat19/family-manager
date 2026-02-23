import { toDisplayError } from "@fm/api";
import { birthdayAge, shouldDisplayBirthdayAge, useBirthdays, useDeleteBirthday, type Birthday } from "@fm/api/tasks";
import { useRouter } from "expo-router";
import { useState } from "react";

import { Button, Dialog, Display, Fab, List, Loading, Screen, ScreenHeader, Spacer, Stack, Text } from "@fm/ui";
import { BirthdayItem, type BirthdayView } from "@fm/ui/tasks";

import { useI18n } from "../../components/i18n/index.tsx";
import { daysUntilBirthday, isBirthdayToday } from "../../components/task/wire.ts";

export default function BirthdaysScreen() {
  const { t, format } = useI18n();
  const router = useRouter();
  const birthdaysQuery = useBirthdays();
  const deleteBirthday = useDeleteBirthday();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  const header = (
    <Stack padding="xl">
      <ScreenHeader title={t("birthdays.title")} />
    </Stack>
  );

  if (birthdaysQuery.isPending) {
    return (
      <Screen>
        {header}
        <Loading />
      </Screen>
    );
  }

  if (birthdaysQuery.isError) {
    const shown = toDisplayError(birthdaysQuery.error, t("common.loadFailed"));
    return (
      <Screen>
        {header}
        <Stack grow justify="center" gap="md" paddingX="xl">
          <Text variant="small" tone="muted">
            {shown.message}
          </Text>
          {shown.reference ? (
            <Text variant="caption" tone="muted">
              {t("common.errorReference", { ref: shown.reference })}
            </Text>
          ) : null}
          <Button title={t("common.tryAgain")} size="lg" onPress={() => void birthdaysQuery.refetch()} />
        </Stack>
      </Screen>
    );
  }

  const birthdays = birthdaysQuery.data ?? [];

  const viewOf = (birthday: Birthday): BirthdayView => {
    const age = birthdayAge(birthday);
    const showsAge = shouldDisplayBirthdayAge(birthday) && age !== undefined;
    const daysUntil = daysUntilBirthday(birthday.day, birthday.month);
    const date = format.dayMonth(new Date(2000, birthday.month - 1, birthday.day, 12));
    return {
      id: birthday.id,
      name: birthday.name,
      date: showsAge ? `${date} ${t("birthdays.turning", { age })}` : date,
      showsAge,
      today: isBirthdayToday(birthday.day, birthday.month) ? t("birthdays.today", { name: birthday.name }) : undefined,
      countdown: daysUntil > 0 ? t("birthdays.upcoming", { name: birthday.name, count: daysUntil }) : undefined,
      tint: birthday.id.charCodeAt(0) % 6,
    };
  };

  const handleDelete = async () => {
    if (!showDeleteConfirm || deleteBirthday.isPending) return;
    await deleteBirthday.mutateAsync(showDeleteConfirm);
    setShowDeleteConfirm(null);
  };

  return (
    <Screen>
      <List
        items={birthdays}
        keyOf={(birthday) => birthday.id}
        padding="xl"
        gap="sm"
        header={
          <Stack paddingY="xs">
            <ScreenHeader title={t("birthdays.title")} />
          </Stack>
        }
        empty={
          <Stack grow align="center" justify="center" paddingY="2xl">
            <Display size={27}>{t("birthdays.empty")}</Display>
          </Stack>
        }
        footer={
          <Stack paddingY="2xl">
            <Spacer size="2xl" />
          </Stack>
        }
        renderItem={(birthday) => (
          <BirthdayItem
            birthday={viewOf(birthday)}
            editLabel={t("common.edit")}
            deleteLabel={t("common.delete")}
            onPress={() => router.push(`/birthdays/new?id=${birthday.id}`)}
            onEdit={() => router.push(`/birthdays/new?id=${birthday.id}`)}
            onDelete={() => setShowDeleteConfirm(birthday.id)}
          />
        )}
      />
      {showDeleteConfirm ? null : <Fab testID="birthdays-add" label={t("birthdays.add")} onPress={() => router.push("/birthdays/new")} />}
      <Dialog
        visible={showDeleteConfirm !== null}
        title={t("birthdays.deleteConfirm")}
        message={t("birthdays.deleteConfirmMessage")}
        confirmLabel={t("common.delete")}
        tone="danger"
        busy={deleteBirthday.isPending}
        onConfirm={() => void handleDelete()}
        onCancel={() => setShowDeleteConfirm(null)}
      />
    </Screen>
  );
}
