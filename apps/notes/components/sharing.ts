import type { Share } from "@fm/sdk/notes/v1/notes_pb";

export type Audience = "me" | "family" | "people";

const MEMBER = 1;
const FAMILY = 2;

type Grant = Pick<Share, "id" | "subject">;

export function audienceOf(shares: readonly Grant[]): Audience {
  if (shares.some((share) => share.subject === FAMILY)) return "family";
  return shares.some((share) => share.subject === MEMBER) ? "people" : "me";
}

const WIDTH: Record<Audience, number> = { me: 0, people: 1, family: 2 };

const pickingPeople = (picked: Audience | null, direct: readonly Grant[]) =>
  picked === "people" && !direct.some((share) => share.subject === FAMILY);

export function selectedAudience(
  direct: readonly Grant[],
  inherited: readonly Grant[],
  picked: Audience | null,
): Audience {
  if (pickingPeople(picked, direct)) return "people";
  if (picked !== null && WIDTH[picked] >= WIDTH[audienceOf(inherited)]) return picked;
  return audienceOf([...direct, ...inherited]);
}

export function pickAfterRefetch(picked: Audience | null, direct: readonly Grant[]): Audience | null {
  return pickingPeople(picked, direct) ? picked : null;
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
  return { grantFamily: !shares.some((share) => share.subject === FAMILY), revoke: [] };
}

type Access = Pick<Share, "subject" | "memberUserId" | "permission">;

export function widensAudience(target: readonly Access[], current: readonly Access[]): boolean {
  return target.some(
    (wanted) =>
      !current.some(
        (held) =>
          (held.subject === FAMILY ||
            (held.subject === wanted.subject && held.memberUserId === wanted.memberUserId)) &&
          held.permission >= wanted.permission,
      ),
  );
}
