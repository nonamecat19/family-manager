import { useFamily, useMembers } from "@fm/api";
import { useAuth } from "@fm/auth";

import { membersFamilyId, membersState } from "./members.ts";

export function useTaskMembers() {
  const { claims } = useAuth();
  const family = useFamily();
  const familyId = membersFamilyId(claims?.familyId, family.data?.family?.id);
  const members = useMembers(familyId);
  const state = membersState({
    familyId,
    familyPending: family.isPending,
    membersPending: members.isPending,
    membersFailed: members.isError,
  });
  const retry = () => {
    if (familyId === "") void family.refetch();
    else void members.refetch();
  };
  return { members, state, retry };
}
