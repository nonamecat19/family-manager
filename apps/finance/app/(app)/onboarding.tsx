import { toDisplayError, toErrorText, useCreateFamily, useFamily, useInviteMember } from "@fm/api";
import { useBootstrapHousehold } from "@fm/api/finance";
import { useAuth } from "@fm/auth";
import { useRouter } from "expo-router";
import { getCalendars } from "expo-localization";
import { useState } from "react";
import { Avatar, Badge, Button, Card, CreateFamilyForm, Icon, KeyboardArea, ListRow, Label, Screen, ScrollArea, Sheet, Stack, TextField, useTheme } from "@fm/ui";

import { useI18n } from "@/components/i18n";

const BASE_CURRENCY = "UAH";
const FALLBACK_TIMEZONE = "Europe/Kyiv";

export default function OnboardingScreen() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const theme = useTheme();
  const { refreshNow } = useAuth();

  const family = useFamily();
  const createFamily = useCreateFamily();
  const inviteMember = useInviteMember();
  const bootstrap = useBootstrapHousehold();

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

  const busy = createFamily.isPending || inviteMember.isPending || bootstrap.isPending;
  const typedName = name.trim();

  const addInvite = async () => {
    const email = inviteEmail.trim();
    if (email === "") return;
    setInviteError(null);
    if (existing) {
      try {
        await inviteMember.mutateAsync({ familyId: existing.id, email });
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

    try {
      let familyId = existing?.id ?? "";
      if (!existing) {
        const created = await createFamily.mutateAsync(typedName);
        familyId = created.family?.id ?? "";
        await refreshNow();
        for (const email of invites) {
          await inviteMember.mutateAsync({ familyId, email });
        }
      }

      await bootstrap.mutateAsync({
        locale,
        baseCurrencyCode: BASE_CURRENCY,
        timezone: getCalendars()[0]?.timeZone ?? FALLBACK_TIMEZONE,
      });
      await family.refetch();
      router.replace("/(app)");
    } catch (e) {
      const shown = toDisplayError(e, t("onboarding.createError"));
      setError(shown.message);
      setErrorRef(shown.reference ?? null);
    }
  };

  return (
    <Screen>
      <KeyboardArea>
        <ScrollArea padding="xl" gap="lg">
          <CreateFamilyForm
            strings={{
              title: t("onboarding.title"),
              body: t("onboarding.body"),
              nameLabel: t("onboarding.nameLabel"),
              namePlaceholder: t("onboarding.namePlaceholder"),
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
            error={error}
            reference={errorRef ? t("common.errorReference", { ref: errorRef }) : null}
            mark="users-three"
            submitTone="quiet"
            language={{ value: locale, onChange: setLocale }}
          >
            <Stack gap="sm">
              <Label>{t("onboarding.members")}</Label>
              {members.map((member, index) => (
                <Card key={member.userId}>
                  <ListRow
                    title={member.displayName}
                    subtitle={member.email}
                    leading={<Avatar name={member.displayName} index={index} size={32} />}
                    trailing={existing && member.userId === existing.ownerUserId ? <Badge label={t("onboarding.owner")} tone="accent" /> : undefined}
                  />
                </Card>
              ))}
              {invites.map((email, index) => (
                <Card key={email}>
                  <ListRow
                    title={email}
                    subtitle={t("onboarding.pending")}
                    leading={<Avatar name={email} index={members.length + index} size={32} />}
                    trailing={<Icon name="clock" size={15} color={theme.muted} />}
                  />
                </Card>
              ))}
              <Button title={t("onboarding.inviteByLink")} tone="dashed" onPress={() => setInviteOpen(true)} disabled={busy} />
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
          <TextField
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
