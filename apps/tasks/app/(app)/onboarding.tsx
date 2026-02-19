import { toDisplayError, toErrorText, useCreateFamily, useFamily, useInviteMember } from "@fm/api";
import { NO_FAMILY_SETUP, setUpFamily, useSetFamilySettings, type FamilySetupStep } from "@fm/api/tasks";
import { useAuth } from "@fm/auth";
import { useRouter } from "expo-router";
import { getCalendars } from "expo-localization";
import { useState } from "react";

import { useI18n } from "../../components/i18n/index.tsx";
import { Avatar, Badge, Button, CreateFamilyForm, Field, Icon, KeyboardArea, Label, ListRow, Screen, ScrollArea, Sheet, Stack } from "@fm/ui";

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
      <KeyboardArea>
        <ScrollArea padding="xl">
          <CreateFamilyForm
            mark="users-three"
            strings={{
              title: t("onboarding.title"),
              body: t("onboarding.subtitle"),
              nameLabel: t("onboarding.familyName"),
              namePlaceholder: t("onboarding.familyNamePlaceholder"),
              submit: t("onboarding.next"),
              submitting: t("common.loadingEllipsis"),
            }}
            name={name}
            onChangeName={(next) => {
              setName(next);
              if (nameError) setNameError(null);
            }}
            nameEditable={!existing}
            nameError={nameError}
            busy={busy}
            canSubmit={!busy}
            onSubmit={() => void submit()}
            submitTone="quiet"
            error={error}
            reference={errorRef ? t("common.errorReference", { ref: errorRef }) : null}
            language={{ value: locale, onChange: setLocale }}
          >
            <Stack gap="sm">
              <Label>{t("onboarding.members")}</Label>
              {members.map((member, index) => (
                <ListRow
                  key={member.userId}
                  leading={<Avatar name={member.displayName} index={index} size={32} />}
                  title={member.displayName}
                  subtitle={member.email}
                  trailing={existing && member.userId === existing.ownerUserId ? <Badge label={t("onboarding.owner")} tone="accent" /> : undefined}
                />
              ))}
              {invites.map((email, index) => (
                <ListRow
                  key={email}
                  leading={<Avatar name={email} index={members.length + index} size={32} />}
                  title={email}
                  subtitle={t("onboarding.pending")}
                  trailing={<Icon name="clock" size={15} />}
                />
              ))}
              <Button
                tone="dashed"
                title={t("onboarding.inviteByLink")}
                icon={(color, size) => <Icon name="user-plus" size={size} color={color} />}
                disabled={busy}
                onPress={() => setInviteOpen(true)}
              />
            </Stack>
          </CreateFamilyForm>
        </ScrollArea>
      </KeyboardArea>

      <Sheet
        visible={inviteOpen}
        onClose={() => {
          setInviteOpen(false);
          setInviteError(null);
        }}
        title={t("onboarding.inviteByLink")}
      >
        <Stack gap="lg">
          <Field
            label={t("auth.email")}
            value={inviteEmail}
            onChangeText={setInviteEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            error={inviteError ?? undefined}
          />
          <Button title={t("common.add")} disabled={inviteEmail.trim() === "" || inviteMember.isPending} onPress={() => void addInvite()} />
        </Stack>
      </Sheet>
    </Screen>
  );
}
