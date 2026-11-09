import { toErrorText, useFamily, useShareNote, useShareNotebook, useShares, useUnshare } from "@fm/api";
import type { Member } from "@fm/sdk/family/v1/family_pb";
import { SharePermission, ShareSubject, type Share } from "@fm/sdk/notes/v1/notes_pb";
import { ErrorText, Sheet } from "@fm/ui/notes-app";
import { SharePanel, type AccessLevel } from "@fm/ui/notes";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useI18n } from "./i18n/index.ts";
import { changeAudience, pickAfterRefetch, selectedAudience, type Audience } from "./sharing.ts";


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

export interface ShareSheetProps {
  visible: boolean;
  onClose: () => void;
  noteId?: string;
  notebookId?: string;
  ownerUserId?: string;
  inside?: { notebookId: string; name: string };
}

const level = (permission: SharePermission): AccessLevel =>
  permission === SharePermission.EDIT ? "edit" : "view";

const permissionFor = (access: AccessLevel): SharePermission =>
  access === "edit" ? SharePermission.EDIT : SharePermission.VIEW;

export function ShareSheet({ visible, onClose, noteId, notebookId, ownerUserId, inside }: ShareSheetProps) {
  const { t } = useI18n();
  const target = notebookId ? { notebookId } : { noteId: noteId ?? "" };
  const shares = useShares(target);
  const inheritedShares = useShares({ notebookId: inside?.notebookId ?? "" });
  const { members, nameOf } = useMemberDirectory();
  const shareNote = useShareNote();
  const shareNotebook = useShareNotebook();
  const unshare = useUnshare();
  const [picked, setPicked] = useState<Audience | null>(null);
  const known = shares.data !== undefined && (!inside || inheritedShares.data !== undefined);

  useEffect(() => {
    const direct = shares.data;
    if (direct) setPicked((current) => pickAfterRefetch(current, direct));
  }, [shares.data, shares.dataUpdatedAt]);

  const rows = shares.data ?? [];
  const familyShare = rows.find((s) => s.subject === ShareSubject.FAMILY);
  const memberShare = (userId: string) =>
    rows.find((s) => s.subject === ShareSubject.MEMBER && s.memberUserId === userId);

  const grant = async (subject: ShareSubject, memberUserId: string, permission: SharePermission) => {
    if (notebookId) await shareNotebook.mutateAsync({ notebookId, subject, memberUserId, permission });
    else if (noteId) await shareNote.mutateAsync({ noteId, subject, memberUserId, permission });
  };

  const revoke = (shareId: string) => unshare.mutateAsync({ ...target, shareId });

  const report = (work: Promise<unknown>) =>
    void work.catch((error) => {
      setPicked(null);
      console.warn("[notes] sharing did not change", error);
    });

  const choose = async (next: Audience) => {
    setPicked(next);
    const change = changeAudience(rows, next);
    if (change.grantFamily) await grant(ShareSubject.FAMILY, "", SharePermission.VIEW);
    for (const shareId of change.revoke) await revoke(shareId);
  };

  const who = (share: Share) =>
    share.subject === ShareSubject.FAMILY ? t("share.wholeFamily") : nameOf(share.memberUserId);
  const accessLabels = { view: t("share.view"), edit: t("share.edit") };
  const failed = shares.error ?? inheritedShares.error ?? shareNote.error ?? shareNotebook.error ?? unshare.error;

  return (
    <Sheet
      visible={visible}
      onClose={() => {
        setPicked(null);
        onClose();
      }}
      title={notebookId ? t("share.titleNotebook") : t("share.title")}
    >
      {failed ? <ErrorText>{toErrorText(failed, t("share.failed"))}</ErrorText> : null}
      <SharePanel
        intro={members.length > 1 ? t("share.body") : t("share.noMembers")}
        audience={known ? selectedAudience(rows, inheritedShares.data ?? [], picked) : undefined}
        audienceLabels={{ me: t("share.onlyMe"), family: t("share.wholeFamily"), people: t("share.chosen") }}
        accessLabels={accessLabels}
        removeLabel={t("share.removeShare")}
        familyAccess={familyShare ? level(familyShare.permission) : undefined}
        busy={!known || shareNote.isPending || shareNotebook.isPending || unshare.isPending}
        people={members.map((member) => {
          const existing = memberShare(member.userId);
          return {
            id: member.userId,
            name: member.displayName || member.email,
            access: existing ? level(existing.permission) : undefined,
            note: member.userId === ownerUserId ? t("note.owner") : undefined,
          };
        })}
        inheritedTitle={inside ? t("share.inherited", { name: inside.name }) : undefined}
        inherited={(inheritedShares.data ?? []).map((share) => ({
          id: share.id,
          text: `${who(share)} · ${accessLabels[level(share.permission)]}`,
        }))}
        onAudience={(next) => report(choose(next))}
        onFamilyAccess={(access) => report(grant(ShareSubject.FAMILY, "", permissionFor(access)))}
        onPersonAccess={(userId, access) => report(grant(ShareSubject.MEMBER, userId, permissionFor(access)))}
        onPersonRemove={(userId) => {
          const existing = memberShare(userId);
          if (existing) report(revoke(existing.id));
        }}
      />
    </Sheet>
  );
}
