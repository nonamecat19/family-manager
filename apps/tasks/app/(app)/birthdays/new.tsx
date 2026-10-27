import { toDisplayError, useCreateBirthday, useUpdateBirthday, useBirthdays } from "@fm/api";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";

import { useI18n } from "../../../components/i18n/index.tsx";
import { Button, Field, Kicker, Screen, ScreenHeader, Stepper } from "@fm/ui";

export default function BirthdayEditScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const birthdayId = params.id;

  const isEditing = !!birthdayId;
  const birthdaysQuery = useBirthdays();
  const createBirthday = useCreateBirthday();
  const updateBirthday = useUpdateBirthday();

  const [name, setName] = useState("");
  const [day, setDay] = useState(1);
  const [month, setMonth] = useState(1);
  const [year, setYear] = useState<number | "">("");
  const [remindDaysBefore, setRemindDaysBefore] = useState(0);
  const [busy, setBusy] = useState(false);

  if (isEditing && birthdaysQuery.data) {
    const existing = birthdaysQuery.data.find((b) => b.id === birthdayId);
    if (existing) {
      setName(existing.name);
      setDay(existing.day);
      setMonth(existing.month);
      setYear(existing.year > 0 ? existing.year : "");
      setRemindDaysBefore(existing.remindDaysBefore);
    }
  }

  const pending = birthdaysQuery.isPending;
  const failed = birthdaysQuery.isError ? birthdaysQuery : null;

  if (pending) {
    return (
      <Screen>
        <ScreenHeader title={isEditing ? t("common.edit") : t("birthdays.add")} onBack={() => router.back()} />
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
        <ScreenHeader title={isEditing ? t("common.edit") : t("birthdays.add")} onBack={() => router.back()} />
        <View className="flex-1 justify-center gap-2.8 px-5.6 items-center">
          <View className="text-13.5 leading-[21px] text-neutral-600">{shown.message}</View>
          {shown.reference ? <View className="text-12 text-neutral-600">{t("common.errorReference", { ref: shown.reference })}</View> : null}
          <View onPress={() => void birthdaysQuery.refetch()} className="items-center rounded-full bg-accent py-3.75 px-6">
            <View className="text-15.5 text-white font-fig-heavy">{t("common.tryAgain")}</View>
          </View>
        </View>
      </Screen>
    );
  }

  const handleSave = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (isEditing) {
        await updateBirthday.mutateAsync({
          id: birthdayId!,
          name: name.trim(),
          day,
          month,
          year: year ? Number(year) : undefined,
          remindDaysBefore,
        });
      } else {
        await createBirthday.mutateAsync({
          name: name.trim(),
          day,
          month,
          year: year ? Number(year) : 0,
          remindDaysBefore,
        });
      }
      router.back();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 16 }}>
          <ScreenHeader title={isEditing ? t("common.edit") : t("birthdays.add")} onBack={() => router.back()} />

          <Field label={t("birthdays.nameLabel")} value={name} onChangeText={setName} placeholder={t("birthdays.nameLabel")} autoFocus />

          <View className="gap-2">
            <Kicker>{t("birthdays.dateLabel")}</Kicker>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <Field label={t("date.pickDate")} value={String(day)} onChangeText={(v) => setDay(Math.max(1, Math.min(31, Number(v) || 1)))} keyboardType="numeric" />
              </View>
              <View className="flex-1">
                <Field label={t("date.pickMonth")} value={String(month)} onChangeText={(v) => setMonth(Math.max(1, Math.min(12, Number(v) || 1)))} keyboardType="numeric" />
              </View>
              <View className="flex-1">
                <Field label={t("common.year")} value={String(year)} onChangeText={(v) => setYear(v)} keyboardType="numeric" placeholder="2000" />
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

          <View className="flex-row gap-3 mt-4">
            <Button title={t("common.cancel")} tone="quiet" onPress={() => router.back()} disabled={busy} />
            <Button title={t("common.save")} onPress={handleSave} disabled={busy || !name.trim()} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}