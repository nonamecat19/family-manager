import { useFamily, useInviteMember, useMembers } from "@fm/api";
import { useRecipes } from "@fm/api/recipes";
import { useAuth } from "@fm/auth";
import { Role } from "@fm/sdk/family/v1/family_pb";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  Avatar,
  DangerLink,
  DashedButton,
  Display,
  Inline,
  ListRow,
  PillButton,
  PrimaryButton,
  Screen,
  ScrollBody,
  SettingsList,
  SettingsSection,
  Sheet,
  Stack,
  StatGroup,
  StatTile,
  Text,
  TextField,
  initialOf,
} from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";
import { formatDuration } from "../../components/organic/format.ts";

export default function ProfileScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { signOut, status } = useAuth();
  const family = useFamily();
  const familyId = family.data?.family?.id ?? "";
  const members = useMembers(familyId);
  const recipes = useRecipes();

  const invite = useInviteMember();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");

  const all = recipes.data ?? [];
  const cooks = new Set(all.map((r) => r.authorUserId).filter((id) => id !== "")).size;
  const totalMinutes = all.reduce((n, r) => n + r.prepSeconds + r.cookSeconds, 0);
  const people = members.data?.members ?? [];
  const familyName = family.data?.family?.name;

  return (
    <Screen>
      <ScrollBody>
        <Inline gap="lg">
          <Avatar name={familyName ?? ""} initial={initialOf(familyName ?? t("profile.familyFallback"))} size={72} />
          <Stack grow gap="xs">
            <Display size={23}>{familyName ?? t("profile.householdFallback")}</Display>
            <Text variant="small" tone="muted">
              {t("profile.keeperOfTheCookbook")}
            </Text>
          </Stack>
        </Inline>

        <StatGroup>
          <StatTile value={`${all.length}`} label={t("profile.statRecipes")} />
          <StatTile value={`${members.data?.members.length ?? cooks}`} label={t("profile.statCooks")} />
          <StatTile value={formatDuration(totalMinutes, t) || "—"} label={t("profile.statTimeWrittenDown")} />
        </StatGroup>

        <SettingsSection title={t("profile.family")}>
          <SettingsList inset="content">
            {people.map((member, i) => (
              <ListRow
                key={member.userId}
                title={member.displayName || member.email}
                leading={<Avatar name={member.userId} index={i} initial={initialOf(member.displayName || member.email)} size={40} />}
                meta={member.role === Role.ADMIN ? t("profile.owner") : t("profile.cook")}
                divider={i < people.length - 1}
              />
            ))}
            {people.length === 0 && <Text tone="muted">{t("profile.justYouSoFar")}</Text>}
          </SettingsList>
        </SettingsSection>

        <DashedButton title={t("profile.inviteSomeone")} onPress={() => setInviteOpen(true)} />

        <PillButton title={t("profile.yourFavourites")} onPress={() => router.push("/(app)/favorites")} />

        <PillButton testID="open-preferences" title={t("profile.preferences")} onPress={() => router.push("/(app)/preferences")} />

        <DangerLink
          title={status === "authenticated" ? t("settings.signOut") : t("auth.signIn")}
          onPress={() => {
            void signOut();
            router.replace("/(auth)/login");
          }}
        />
      </ScrollBody>

      <Sheet visible={inviteOpen} onClose={() => setInviteOpen(false)} title={t("profile.inviteACook")}>
        <Stack gap="lg">
          <Stack gap="sm">
            <Text variant="kicker" tone="muted">{t("profile.theirEmail")}</Text>
            <TextField
              accessibilityLabel={t("profile.email")}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder={t("profile.emailPlaceholder")}
            />
          </Stack>
          <PrimaryButton
            title={invite.isPending ? t("profile.sending") : t("profile.sendTheInvitation")}
            disabled={email.trim() === "" || familyId === "" || invite.isPending}
            onPress={() =>
              invite.mutate(
                { familyId, email: email.trim() },
                {
                  onSuccess: () => {
                    setEmail("");
                    setInviteOpen(false);
                  },
                },
              )
            }
          />
        </Stack>
      </Sheet>
    </Screen>
  );
}
