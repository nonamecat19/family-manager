import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Divider } from "../layout/Divider.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { Badge } from "../data/Badge.tsx";
import { Card, CardHeader } from "../data/Card.tsx";
import { Text } from "../text/Text.tsx";
import type { FamilyInvitationView, FamilyMemberView } from "./types.ts";

function Row({ children, testID }: { children: ReactNode; testID?: string }) {
  return <View testID={testID} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>{children}</View>;
}

function Muted({ children }: { children: ReactNode }) {
  return (
    <Text variant="note" tone="muted">
      {children}
    </Text>
  );
}

export interface FamilyNameCardStrings {
  heading: string;
  rename: string;
  save: string;
  cancel: string;
  nameLabel: string;
  required: string;
}

export interface FamilyNameCardProps {
  name: string;
  isAdmin: boolean;
  strings: FamilyNameCardStrings;
  onRename: (name: string) => Promise<void>;
  error?: string | null;
  busy?: boolean;
}

export function FamilyNameCard({
  name,
  isAdmin,
  strings,
  onRename,
  error = null,
  busy = false,
}: FamilyNameCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [localError, setLocalError] = useState<string | null>(null);

  const start = () => {
    setDraft(name);
    setLocalError(null);
    setEditing(true);
  };

  const submit = async () => {
    const next = draft.trim();
    if (next === "") {
      setLocalError(strings.required);
      return;
    }
    if (next === name) {
      setEditing(false);
      return;
    }
    await onRename(next);
    setEditing(false);
  };

  return (
    <Card>
      <CardHeader
        title={strings.heading}
        action={isAdmin && !editing ? <Button title={strings.rename} tone="link" size="sm" onPress={start} /> : undefined}
      />
      <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 12 }}>
        {editing ? (
          <>
            <TextField
              label={strings.nameLabel}
              value={draft}
              onChangeText={(text) => {
                setDraft(text);
                setLocalError(null);
              }}
              autoFocus
              error={localError ?? error}
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button title={strings.save} onPress={() => void submit()} busy={busy} />
              </View>
              <View style={{ flex: 1 }}>
                <Button title={strings.cancel} tone="quiet" onPress={() => setEditing(false)} disabled={busy} />
              </View>
            </View>
          </>
        ) : (
          <Text variant="title">{name}</Text>
        )}
      </View>
    </Card>
  );
}

export interface FamilyMembersCardStrings {
  heading: string;
  you: string;
  admin: string;
  remove: string;
  empty: string;
}

export interface FamilyMembersCardProps {
  members: readonly FamilyMemberView[];
  isAdmin: boolean;
  strings: FamilyMembersCardStrings;
  onRemove: (member: FamilyMemberView) => void;
  removingUserId?: string | null;
}

export function FamilyMembersCard({
  members,
  isAdmin,
  strings,
  onRemove,
  removingUserId = null,
}: FamilyMembersCardProps) {
  return (
    <Card>
      <CardHeader title={strings.heading} />
      {members.length === 0 ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
          <Muted>{strings.empty}</Muted>
        </View>
      ) : (
        members.map((member, index) => (
          <View key={member.userId}>
            {index > 0 ? <Divider /> : null}
            <Row testID={`member-${member.userId}`}>
              <Avatar name={member.displayName || member.email} index={index} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <Text variant="title">
                    {member.displayName || member.email}
                    {member.isSelf ? ` ${strings.you}` : ""}
                  </Text>
                  {member.role === "admin" ? <Badge label={strings.admin} tone="accent" /> : null}
                </View>
                <Muted>{member.email}</Muted>
              </View>
              {isAdmin && !member.isSelf ? (
                <Button
                  title={strings.remove}
                  tone="dangerLink"
                  size="sm"
                  onPress={() => onRemove(member)}
                  busy={removingUserId === member.userId}
                />
              ) : null}
            </Row>
          </View>
        ))
      )}
    </Card>
  );
}

export interface FamilyInvitationsCardStrings {
  heading: string;
  revoke: string;
  empty: string;
  expired: string;
}

export interface FamilyInvitationsCardProps {
  invitations: readonly FamilyInvitationView[];
  strings: FamilyInvitationsCardStrings;
  onRevoke: (invitation: FamilyInvitationView) => void;
  revokingId?: string | null;
}

export function FamilyInvitationsCard({
  invitations,
  strings,
  onRevoke,
  revokingId = null,
}: FamilyInvitationsCardProps) {
  return (
    <Card>
      <CardHeader title={strings.heading} />
      {invitations.length === 0 ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
          <Muted>{strings.empty}</Muted>
        </View>
      ) : (
        invitations.map((invitation, index) => (
          <View key={invitation.id}>
            {index > 0 ? <Divider /> : null}
            <Row>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="title">{invitation.email}</Text>
                {invitation.expiresLabel ? <Muted>{invitation.expiresLabel}</Muted> : null}
              </View>
              {invitation.pending ? (
                <Button
                  title={strings.revoke}
                  tone="dangerLink"
                  size="sm"
                  onPress={() => onRevoke(invitation)}
                  busy={revokingId === invitation.id}
                />
              ) : (
                <Badge label={strings.expired} />
              )}
            </Row>
          </View>
        ))
      )}
    </Card>
  );
}

export interface LeaveFamilyCardStrings {
  heading: string;
  body: string;
  leave: string;
  confirm: string;
  cancel: string;
  lastAdmin: string;
}

export interface LeaveFamilyCardProps {
  strings: LeaveFamilyCardStrings;
  canLeave: boolean;
  onLeave: () => void;
  busy?: boolean;
  error?: string | null;
}

export function LeaveFamilyCard({
  strings,
  canLeave,
  onLeave,
  busy = false,
  error = null,
}: LeaveFamilyCardProps) {
  const [confirming, setConfirming] = useState(false);

  return (
    <Card>
      <CardHeader title={strings.heading} />
      <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
        <Muted>{canLeave ? strings.body : strings.lastAdmin}</Muted>
        {error ? <ErrorText>{error}</ErrorText> : null}
        {confirming ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title={strings.confirm} tone="danger" onPress={onLeave} busy={busy} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={strings.cancel} tone="quiet" onPress={() => setConfirming(false)} disabled={busy} />
            </View>
          </View>
        ) : (
          <Button title={strings.leave} tone="danger" onPress={() => setConfirming(true)} disabled={!canLeave} />
        )}
      </View>
    </Card>
  );
}
