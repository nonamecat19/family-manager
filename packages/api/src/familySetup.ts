export type FamilySetupStep = "create" | "timezone" | "invite";

export interface FamilySetupActions {
  create: () => Promise<string>;
  setTimezone: () => Promise<void>;
  invite: (familyId: string, email: string) => Promise<void>;
}

export interface FamilySetupResult {
  familyId: string;
  failed: { step: FamilySetupStep; error: unknown } | null;
  invited: string[];
}

export async function setUpFamily(
  actions: FamilySetupActions,
  invites: readonly string[],
  createdFamilyId = "",
): Promise<FamilySetupResult> {
  const invited: string[] = [];
  let familyId = createdFamilyId;
  if (familyId === "") {
    try {
      familyId = await actions.create();
    } catch (error) {
      return { familyId: "", failed: { step: "create", error }, invited };
    }
  }
  try {
    await actions.setTimezone();
  } catch (error) {
    return { familyId, failed: { step: "timezone", error }, invited };
  }
  for (const email of invites) {
    try {
      await actions.invite(familyId, email);
    } catch (error) {
      return { familyId, failed: { step: "invite", error }, invited };
    }
    invited.push(email);
  }
  return { familyId, failed: null, invited };
}
