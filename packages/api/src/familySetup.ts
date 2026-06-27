export type FamilySetupStep = "create" | "timezone" | "invite";

export interface FamilySetupActions {
  create: () => Promise<string>;
  setTimezone: () => Promise<void>;
  invite: (familyId: string, email: string) => Promise<void>;
}

export interface FamilySetupProgress {
  familyId: string;
  timezoneSet: boolean;
}

export interface FamilySetupResult extends FamilySetupProgress {
  failed: { step: FamilySetupStep; error: unknown; email?: string } | null;
  invited: string[];
}

export const NO_FAMILY_SETUP: FamilySetupProgress = { familyId: "", timezoneSet: false };

export async function setUpFamily(
  actions: FamilySetupActions,
  invites: readonly string[],
  progress: FamilySetupProgress = NO_FAMILY_SETUP,
): Promise<FamilySetupResult> {
  const invited: string[] = [];
  let { familyId, timezoneSet } = progress;
  if (familyId === "") {
    try {
      familyId = await actions.create();
      if (familyId === "") throw new Error("the created family has no id");
    } catch (error) {
      return { familyId: "", timezoneSet: false, failed: { step: "create", error }, invited };
    }
  }
  if (!timezoneSet) {
    try {
      await actions.setTimezone();
    } catch (error) {
      return { familyId, timezoneSet, failed: { step: "timezone", error }, invited };
    }
    timezoneSet = true;
  }
  for (const email of invites) {
    try {
      await actions.invite(familyId, email);
    } catch (error) {
      return { familyId, timezoneSet, failed: { step: "invite", error, email }, invited };
    }
    invited.push(email);
  }
  return { familyId, timezoneSet, failed: null, invited };
}
