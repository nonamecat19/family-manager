import type { Share } from "@fm/sdk/notes/v1/notes_pb";

export type Audience = "me" | "family" | "people";

const MEMBER = 1;
const FAMILY = 2;

type Grant = Pick<Share, "id" | "subject">;

export function audienceOf(shares: readonly Grant[]): Audience {
  if (shares.some((share) => share.subject === FAMILY)) return "family";
  return shares.some((share) => share.subject === MEMBER) ? "people" : "me";
}

export interface AudienceChange {
  grantFamily: boolean;
  revoke: string[];
}

export function changeAudience(shares: readonly Grant[], next: Audience): AudienceChange {
  const ids = (subject?: number) =>
    shares.filter((share) => subject === undefined || share.subject === subject).map((share) => share.id);
  if (next === "me") return { grantFamily: false, revoke: ids() };
  if (next === "people") return { grantFamily: false, revoke: ids(FAMILY) };
  return { grantFamily: !shares.some((share) => share.subject === FAMILY), revoke: ids(MEMBER) };
}
