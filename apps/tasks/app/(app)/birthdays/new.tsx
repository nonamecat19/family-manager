import { toDisplayError } from "@fm/api";
import { useBirthdays, useCreateBirthday, useUpdateBirthday } from "@fm/api/tasks";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useI18n } from "../../../components/i18n/index.tsx";
import { Button, ErrorText, Field, Grid, Inline, KeyboardArea, Label, Loading, Screen, ScreenHeader, ScrollArea, Stack, Text } from "@fm/ui";
import { ReminderPicker } from "@fm/ui/tasks";

export default function BirthdayEditScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const birthdayId = params.id;
  const isEditing = typeof birthdayId === "string" && birthdayId.length > 0;
  const birthdaysQuery = useBirthdays();
  const createBirthday = useCreateBirthday();
  const updateBirthday = useUpdateBirthday();

  const [name, setName] = useState("");
  const [day, setDay] = useState("1");
  const [month, setMonth] = useState("1");
  const [year, setYear] = useState<number | "">("");
  const [remindDaysBefore, setRemindDaysBefore] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    if (!isEditing || !birthdaysQuery.data) return;
    const existing = birthdaysQuery.data.find((birthday) => birthday.id === birthdayId);
    if (!existing) return;
    setName(existing.name);
    setDay(String(existing.day));
    setMonth(String(existing.month));
    setYear(existing.year > 0 ? existing.year : "");
    setRemindDaysBefore(existing.remindDaysBefore);
  }, [birthdayId, birthdaysQuery.data, isEditing]);

  const title = isEditing ? t("common.edit") : t("birthdays.add");
  const header = (
    <Stack padding="xl">
      <ScreenHeader title={title} onBack={() => router.back()} />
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

  const existingBirthday = isEditing ? birthdaysQuery.data?.find((birthday) => birthday.id === birthdayId) : undefined;

  const validDate = inRange(day, 31) && inRange(month, 12);

  const handleSave = async () => {
    if (!name.trim() || !validDate || busy) return;
    setBusy(true);
    setSaveError(null);
    try {
      if (isEditing && birthdayId) {
        await updateBirthday.mutateAsync({
          id: birthdayId,
          name: name.trim(),
          day: Number(day),
          month: Number(month),
          year: year === "" ? 0 : year,
          remindDaysBefore,
        });
      } else {
        await createBirthday.mutateAsync({
          name: name.trim(),
          day: Number(day),
          month: Number(month),
          year: year === "" ? 0 : year,
          remindDaysBefore,
        });
      }
      router.back();
    } catch (error) {
      setSaveError(error);
    } finally {
      setBusy(false);
    }
  };

  const error = saveError ? toDisplayError(saveError, t("common.loadFailed")) : null;

  return (
    <Screen>
      <KeyboardArea>
        <ScrollArea padding="xl" gap="lg">
          <ScreenHeader title={title} onBack={() => router.back()} />

          {isEditing && !existingBirthday ? (
            <Text variant="small" tone="muted">
              {t("common.loadFailed")}
            </Text>
          ) : null}

          <Field testID="birthday-name" label={t("birthdays.nameLabel")} value={name} onChangeText={setName} placeholder={t("birthdays.nameLabel")} autoFocus={!isEditing} />

          <Stack gap="sm">
            <Label>{t("birthdays.dateLabel")}</Label>
            <Grid columns={3} gap="md">
              <Field testID="birthday-day" label={t("date.pickDate")} value={day} onChangeText={setDay} maxLength={2} keyboardType="numeric" />
              <Field testID="birthday-month" label={t("date.pickMonth")} value={month} onChangeText={setMonth} maxLength={2} keyboardType="numeric" />
              <Field testID="birthday-year" label={t("common.year")} value={String(year)} onChangeText={(value) => setYear(value === "" ? "" : Math.max(1, Math.min(9999, Number(value) || 1)))} keyboardType="numeric" placeholder={t("common.year")} />
            </Grid>
          </Stack>

          <ReminderPicker
            testID="birthday-remind"
            label={t("birthdays.remindLabel")}
            value={remindDaysBefore}
            valueText={remindDaysBefore === 0 ? t("birthdays.remindSameDay") : t("birthdays.remindValue", { count: remindDaysBefore })}
            onChange={setRemindDaysBefore}
            min={0}
            max={30}
          />

          {error ? (
            <Stack gap="xs">
              <ErrorText>{error.message}</ErrorText>
              {error.reference ? (
                <Text variant="caption" tone="muted">
                  {t("common.errorReference", { ref: error.reference })}
                </Text>
              ) : null}
            </Stack>
          ) : null}

          <Inline gap="md" wrap>
            <Button title={t("common.cancel")} tone="quiet" onPress={() => router.back()} disabled={busy} />
            <Button testID="birthday-save" title={t("common.save")} onPress={() => void handleSave()} disabled={busy || !name.trim() || !validDate || (isEditing && !existingBirthday)} busy={busy} />
          </Inline>
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}

function inRange(text: string, max: number): boolean {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= max;
}
