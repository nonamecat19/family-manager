import { toDisplayError } from "@fm/api";
import { useBirthdays, useCreateBirthday, useUpdateBirthday } from "@fm/api/tasks";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";

import { useI18n } from "../../../components/i18n/index.tsx";
import { Button, Field, Kicker, Screen, ScreenHeader, Stepper, useTheme } from "@fm/ui";

export default function BirthdayEditScreen() {
  const { t } = useI18n();
  const theme = useTheme();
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

  if (birthdaysQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={isEditing ? t("common.edit") : t("birthdays.add")} onBack={() => router.back()} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.accent.DEFAULT} />
        </View>
      </Screen>
    );
  }

  if (birthdaysQuery.isError) {
    const shown = toDisplayError(birthdaysQuery.error, t("common.loadFailed"));
    return (
      <Screen>
        <ScreenHeader title={isEditing ? t("common.edit") : t("birthdays.add")} onBack={() => router.back()} />
        <View className="flex-1 justify-center gap-2.8 px-5.6">
          <Text className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</Text>
          {shown.reference ? <Text className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</Text> : null}
          <Pressable accessibilityRole="button" onPress={() => void birthdaysQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <Text className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</Text>
          </Pressable>
        </View>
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
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 16 }}>
          <ScreenHeader title={isEditing ? t("common.edit") : t("birthdays.add")} onBack={() => router.back()} />

          {isEditing && !existingBirthday ? (
            <Text className="text-13.5 leading-[21px] text-neutral-600">{t("common.loadFailed")}</Text>
          ) : null}

          <Field testID="birthday-name" label={t("birthdays.nameLabel")} value={name} onChangeText={setName} placeholder={t("birthdays.nameLabel")} autoFocus={!isEditing} />

          <View className="gap-2">
            <Kicker>{t("birthdays.dateLabel")}</Kicker>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <Field testID="birthday-day" label={t("date.pickDate")} value={day} onChangeText={setDay} maxLength={2} keyboardType="numeric" />
              </View>
              <View className="flex-1">
                <Field testID="birthday-month" label={t("date.pickMonth")} value={month} onChangeText={setMonth} maxLength={2} keyboardType="numeric" />
              </View>
              <View className="flex-1">
                <Field testID="birthday-year" label={t("common.year")} value={String(year)} onChangeText={(value) => setYear(value === "" ? "" : Math.max(1, Math.min(9999, Number(value) || 1)))} keyboardType="numeric" placeholder={t("common.year")} />
              </View>
            </View>
          </View>

          <View className="gap-2">
            <Kicker>{t("birthdays.remindLabel")}</Kicker>
            <Stepper
              value={remindDaysBefore}
              onChange={setRemindDaysBefore}
              label={t("birthdays.remindDaysBefore")}
              min={0}
              max={30}
            />
          </View>

          {error ? (
            <View className="gap-1">
              <Text className="text-13.5 leading-[21px] text-error">{error.message}</Text>
              {error.reference ? <Text className="text-12 text-neutral-600">{t("common.errorReference", { ref: error.reference })}</Text> : null}
            </View>
          ) : null}

          <View className="mt-4 flex-row gap-3">
            <Button title={t("common.cancel")} tone="quiet" onPress={() => router.back()} disabled={busy} />
            <Button testID="birthday-save" title={t("common.save")} onPress={() => void handleSave()} disabled={busy || !name.trim() || !validDate || (isEditing && !existingBirthday)} busy={busy} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function inRange(text: string, max: number): boolean {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= max;
}
