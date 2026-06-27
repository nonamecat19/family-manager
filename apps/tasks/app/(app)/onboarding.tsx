import { toDisplayError, toErrorText, useCreateFamily, useFamily, useInviteMember } from "@fm/api";
import { NO_FAMILY_SETUP, setUpFamily, useSetFamilySettings, type FamilySetupStep } from "@fm/api/tasks";
import { useAuth } from "@fm/auth";
import { useRouter } from "expo-router";
import { getCalendars } from "expo-localization";
import { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, Text, View } from "react-native";

import { useI18n } from "../../components/i18n/index.tsx";
import { Badge, Button, Field, Icon, Kicker, Avatar, Screen, Sheet, organic, LanguageSection } from "@fm/ui";

const FALLBACK_TIMEZONE = "Europe/Kyiv";

const SETUP_ERRORS = {
  create: "onboarding.createError",
  timezone: "onboarding.timezoneError",
  invite: "onboarding.inviteError",
} as const satisfies Record<FamilySetupStep, string>;

export default function OnboardingScreen() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const { refreshNow } = useAuth();

  const family = useFamily();
  const createFamily = useCreateFamily();
  const inviteMember = useInviteMember();
  const setFamilySettings = useSetFamilySettings();

  const existing = family.data?.family ?? null;
  const members = family.data?.members ?? [];

  const [name, setName] = useState(existing?.name ?? "");
  const [invites, setInvites] = useState<string[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorRef, setErrorRef] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [progress, setProgress] = useState(NO_FAMILY_SETUP);
  const [sent, setSent] = useState<string[]>([]);

  const busy = createFamily.isPending || inviteMember.isPending || setFamilySettings.isPending;
  const typedName = name.trim();

  const addInvite = async () => {
    const email = inviteEmail.trim();
    if (email === "") return;
    setInviteError(null);
    if (existing) {
      try {
        await inviteMember.mutateAsync({ familyId: existing.id, email });
        setSent((current) => [...current, email]);
      } catch (e) {
        setInviteError(toErrorText(e, t("household.inviteError")));
        return;
      }
    }
    setInvites((current) => (current.includes(email) ? current : [...current, email]));
    setInviteEmail("");
    setInviteOpen(false);
  };

  const submit = async () => {
    setError(null);
    setErrorRef(null);
    setNameError(null);

    if (!existing && typedName === "") {
      setNameError(t("onboarding.nameRequired"));
      return;
    }

    if (!existing || progress.familyId !== "") {
      const result = await setUpFamily(
        {
          create: async () => (await createFamily.mutateAsync(typedName)).family?.id ?? "",
          setTimezone: async () => {
            await refreshNow();
            await setFamilySettings.mutateAsync(getCalendars()[0]?.timeZone ?? FALLBACK_TIMEZONE);
          },
          invite: async (familyId, email) => {
            await inviteMember.mutateAsync({ familyId, email });
          },
        },
        invites.filter((email) => !sent.includes(email)),
        progress,
      );
      setSent((current) => [...current, ...result.invited]);
      if (result.failed) {
        const failed = result.failed;
        setProgress({ familyId: result.familyId, timezoneSet: result.timezoneSet });
        const stepText = t(SETUP_ERRORS[failed.step], { email: failed.email ?? "" });
        const shown = toDisplayError(failed.error, stepText);
        if (failed.email && !shown.retryable) setInvites((current) => current.filter((email) => email !== failed.email));
        setError(shown.message === stepText ? stepText : `${stepText}\n${shown.message}`);
        setErrorRef(shown.reference ?? null);
        return;
      }
      setProgress(NO_FAMILY_SETUP);
    }

    await family.refetch();
    router.replace("/(app)");
  };

  return (
    <Screen>
      <KeyboardAvoidingView className="flex-1" behavior="padding">
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 22.4, paddingTop: 40, paddingBottom: 16.8 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="mb-5.6 h-[44px] w-[44px] items-center justify-center rounded-md border border-accent">
            <Icon name="users-three" size={22} color={organic.accent[600]} />
          </View>

          <View className="mb-5.6">
            <Text className="text-27 font-fig-med leading-[31px] text-fg">{t("onboarding.title")}</Text>
            <Text className="mt-2.1 text-13.5 leading-[21px] text-neutral-600">{t("onboarding.subtitle")}</Text>
          </View>

          <Field
            testID="onboarding-name"
            label={t("onboarding.familyName")}
            placeholder={t("onboarding.familyNamePlaceholder")}
            value={name}
            onChangeText={(next) => {
              setName(next);
              if (nameError) setNameError(null);
            }}
            editable={!existing && !busy}
            error={nameError ?? undefined}
          />

          <Kicker className="mb-2.1 mt-5.6">{t("onboarding.members")}</Kicker>
          <View className="gap-2.1">
            {members.map((member, index) => (
              <View key={member.userId} className="flex-row items-center gap-3.5 rounded-2xl bg-neutral-100 px-lg py-3.5">
                <Avatar name={member.displayName} index={index} size={32} />
                <View className="flex-1">
                  <Text className="text-15.5 font-fig-bold text-fg">
                    {member.displayName}
                  </Text>
                  <Text className="mt-0.5 text-12 text-neutral-600">{member.email}</Text>
                </View>
                {existing && member.userId === existing.ownerUserId ? (
                  <Badge label={t("onboarding.owner")} tone="accent" />
                ) : undefined}
              </View>
            ))}

            {invites.map((email, index) => (
              <View key={email} className="flex-row items-center gap-3.5 rounded-2xl bg-neutral-100 px-lg py-3.5">
                <Avatar name={email} index={members.length + index} size={32} />
                <View className="flex-1">
                  <Text className="text-15.5 font-fig-bold text-fg">
                    {email}
                  </Text>
                  <Text className="mt-0.5 text-12 text-neutral-600">{t("onboarding.pending")}</Text>
                </View>
                <Icon name="clock" size={15} color={organic.neutral[600]} />
              </View>
            ))}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("onboarding.inviteByLink")}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => setInviteOpen(true)}
            className="mt-2.8 flex-row items-center justify-center gap-1.4 rounded-md border border-dashed border-neutral-400 px-4.2 py-2.8"
            style={({ pressed }) => (pressed ? { opacity: 0.75 } : null)}
          >
            <Icon name="user-plus" size={17} color={organic.neutral[600]} />
            <Text className="text-13 font-fig-med text-neutral-600">{t("onboarding.inviteByLink")}</Text>
          </Pressable>

          <View className="flex-1" />

          {error ? (
            <Text className="mb-2.1 text-12.5 leading-[19px] text-error">{error}</Text>
          ) : null}
          {errorRef ? (
            <Text className="mb-2.1 text-12 text-neutral-600">{t("common.errorReference", { ref: errorRef })}</Text>
          ) : null}

          <Button testID="onboarding-submit" title={busy ? t("common.loadingEllipsis") : t("onboarding.next")} tone="quiet" disabled={busy} onPress={() => void submit()} />

          <View className="mt-2.8 flex-row justify-center gap-1.25" pointerEvents="none">
            {Array.from({ length: 3 }, (_, index) => (
              <View
                key={index}
                className="h-[3px] rounded-sm"
                style={{
                  width: index === 0 ? 18 : 6,
                  backgroundColor: index === 0 ? organic.accent.DEFAULT : organic.neutral[800],
                }}
              />
            ))}
          </View>

          <LanguageSection compact value={locale} onChange={setLocale} />
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet
        visible={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setInviteError(null);
        }}
        title={t("onboarding.inviteByLink")}
      >
        <Field
          label={t("auth.email")}
          value={inviteEmail}
          onChangeText={setInviteEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          error={inviteError ?? undefined}
        />
        <View className="mt-4.2">
          <Button title={t("common.add")} disabled={inviteEmail.trim() === "" || inviteMember.isPending} onPress={() => void addInvite()} />
        </View>
      </Sheet>
    </Screen>
  );
}
