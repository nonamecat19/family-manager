import { Code } from "@connectrpc/connect";
import type { Member, Role } from "@fm/sdk/family/v1/family_pb";

const ROLE_ADMIN: Role = 1;

export interface FamilyStanding {
  self: Member | undefined;
  isAdmin: boolean;
  adminCount: number;
  canLeave: boolean;
}

export function familyStanding(
  members: readonly Member[] | undefined,
  userId: string | undefined,
): FamilyStanding {
  const roster = members ?? [];
  const self = userId ? roster.find((member) => member.userId === userId) : undefined;
  const isAdmin = self?.role === ROLE_ADMIN;
  const adminCount = roster.filter((member) => member.role === ROLE_ADMIN).length;

  return {
    self,
    isAdmin,
    adminCount,
    canLeave: self !== undefined && (!isAdmin || adminCount > 1),
  };
}

export type FamilyStandingOfToken = "member" | "outside" | "unknown";

export function tokenStanding(
  familyId: string,
  answer: { familyId: string | undefined; noFamily: boolean },
): FamilyStandingOfToken {
  if (familyId === "") return "unknown";
  if (answer.noFamily) return "outside";
  if (!answer.familyId) return "unknown";
  return answer.familyId === familyId ? "member" : "outside";
}

export type FamilyGateView = "navigator" | "loading" | "blocked";

export interface FamilyGateInput {
  status: "pending" | "error" | "success";
  isOnboarding: boolean;
  memberId: string;
  mountedFor: string | null;
  hasLocalFamily?: boolean;
  unreachable?: boolean;
}

export function familyGateView({
  status,
  isOnboarding,
  memberId,
  mountedFor,
  hasLocalFamily = false,
  unreachable = false,
}: FamilyGateInput): FamilyGateView {
  if (isOnboarding || status === "success") return "navigator";
  if (hasLocalFamily && (status === "pending" || unreachable)) return "navigator";
  if (status === "error") return "blocked";
  return mountedFor === memberId ? "navigator" : "loading";
}

export type FamilyGateState = "loading" | "noFamily" | "error" | "ready";

export function isNoFamily(error: unknown): boolean {
  return (error as { code?: Code } | null | undefined)?.code === Code.FailedPrecondition;
}

export function familyGateState(view: FamilyGateView, error: unknown): FamilyGateState {
  if (view === "navigator") return "ready";
  if (view === "loading") return "loading";
  return isNoFamily(error) ? "noFamily" : "error";
}
