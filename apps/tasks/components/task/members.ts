export type MembersState = "loading" | "ready" | "failed" | "missingFamily";

export function membersFamilyId(claimsFamilyId: string | undefined, loadedFamilyId: string | undefined): string {
  return claimsFamilyId || loadedFamilyId || "";
}

export function membersState(input: {
  familyId: string;
  familyPending: boolean;
  membersPending: boolean;
  membersFailed: boolean;
}): MembersState {
  if (input.membersFailed) return "failed";
  if (!input.membersPending) return "ready";
  if (input.familyId === "" && !input.familyPending) return "missingFamily";
  return "loading";
}
