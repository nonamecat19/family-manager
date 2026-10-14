import type { ReactNode } from "react";

import { Button, type ButtonTone } from "../actions/Button.tsx";
import { TextField } from "../forms/TextField.tsx";
import type { IconName } from "../icons.tsx";
import { Stack } from "../layout/Box.tsx";
import { LanguageChips } from "../preferences/LanguageChips.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { Text } from "../text/Text.tsx";
import { AccountHeading } from "./AccountHeading.tsx";
import type { LanguagePickerView } from "./SignInForm.tsx";

export interface CreateFamilyStrings {
  title: string;
  body: string;
  nameLabel: string;
  namePlaceholder?: string;
  submit: string;
  submitting: string;
}

export interface CreateFamilyFormProps {
  strings: CreateFamilyStrings;
  name: string;
  onChangeName: (value: string) => void;
  busy: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  nameEditable?: boolean;
  nameError?: string | null;
  error?: string | null;
  reference?: string | null;
  mark?: IconName;
  children?: ReactNode;
  footer?: ReactNode;
  submitTone?: ButtonTone;
  language?: LanguagePickerView;
}

export function CreateFamilyForm({
  strings,
  name,
  onChangeName,
  busy,
  canSubmit,
  onSubmit,
  nameEditable = true,
  nameError,
  error,
  reference,
  mark,
  children,
  footer,
  submitTone = "primary",
  language,
}: CreateFamilyFormProps) {
  return (
    <Stack gap="lg">
      <AccountHeading title={strings.title} body={strings.body} mark={mark} />
      <TextField
        testID="onboarding-name"
        label={strings.nameLabel}
        placeholder={strings.namePlaceholder}
        value={name}
        onChangeText={onChangeName}
        editable={nameEditable && !busy}
        error={nameError ?? undefined}
        returnKeyType="go"
        onSubmitEditing={() => {
          if (canSubmit) onSubmit();
        }}
      />
      {children}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {reference ? (
        <Text variant="caption" tone="muted">
          {reference}
        </Text>
      ) : null}
      <Button testID="onboarding-submit" title={busy ? strings.submitting : strings.submit} tone={submitTone} disabled={!canSubmit} busy={busy} onPress={onSubmit} />
      {footer}
      {language ? <LanguageChips value={language.value} onChange={language.onChange} /> : null}
    </Stack>
  );
}
