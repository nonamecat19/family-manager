import { useState } from "react";

import { Button } from "../actions/Button.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Stack } from "../layout/Box.tsx";
import { Text } from "../text/Text.tsx";

export function normalizeUserCode(raw: string): string {
  const letters = raw.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8);
  return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
}

export interface ApproveDeviceStrings {
  body: string;
  placeholder: string;
  approve: string;
  deny: string;
  approved: string;
  denied: string;
}

export interface ApproveDeviceFormProps {
  strings: ApproveDeviceStrings;
  busy: boolean;
  error: string | null;
  onApprove: (code: string, done: () => void) => void;
  onDeny: (code: string, done: () => void) => void;
}

export function ApproveDeviceForm({ strings, busy, error, onApprove, onDeny }: ApproveDeviceFormProps) {
  const [code, setCode] = useState("");
  const [decided, setDecided] = useState<"approved" | "denied" | null>(null);
  const canSubmit = code.length === 9 && !busy;

  return (
    <Stack gap="lg">
      <Text variant="small" tone="muted">
        {strings.body}
      </Text>
      {decided ? (
        <Text testID="approve-device-result" variant="title">
          {decided === "approved" ? strings.approved : strings.denied}
        </Text>
      ) : (
        <>
          <TextField
            testID="approve-device-code"
            label={strings.placeholder}
            value={code}
            onChangeText={(value) => setCode(normalizeUserCode(value))}
            placeholder={strings.placeholder}
            autoCapitalize="characters"
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Stack gap="md">
            <Button
              testID="approve-device-approve"
              title={strings.approve}
              size="lg"
              disabled={!canSubmit}
              busy={busy}
              onPress={() => onApprove(code, () => setDecided("approved"))}
            />
            <Button
              testID="approve-device-deny"
              title={strings.deny}
              tone="outline"
              size="lg"
              disabled={!canSubmit}
              onPress={() => {
                if (!canSubmit) return;
                onDeny(code, () => setDecided("denied"));
              }}
            />
          </Stack>
        </>
      )}
    </Stack>
  );
}
