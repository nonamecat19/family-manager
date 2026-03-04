import { useFamily } from "@fm/api";
import type { Member } from "@fm/sdk/family/v1/family_pb";
import { useCallback, useMemo } from "react";

export function useMemberDirectory() {
  const family = useFamily();
  const members: Member[] = useMemo(() => family.data?.members ?? [], [family.data]);

  const nameOf = useCallback(
    (userId: string): string => {
      const member = members.find((m) => m.userId === userId);
      return member?.displayName ?? member?.email ?? "";
    },
    [members],
  );

  return { members, nameOf, isPending: family.isPending };
}
