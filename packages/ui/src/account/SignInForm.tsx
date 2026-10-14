import { Text as NativeText, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { TextField } from "../forms/TextField.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { Stack } from "../layout/Box.tsx";
import { LanguageChips, type LanguageValue } from "../preferences/LanguageChips.tsx";
import { TextLink } from "../primitives.tsx";
import { TABULAR, Text, textStyle } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { AccountHeading } from "./AccountHeading.tsx";

export type SignInMode = "login" | "register";

export interface SignInStrings {
  title: string;
  signInBody: string;
  registerBody: string;
  name: string;
  email: string;
  password: string;
  signIn: string;
  createAccount: string;
  switchToRegister: string;
  switchToLogin: string;
}

export type TelegramSignInPhase = "idle" | "starting" | "pending" | "approved" | "denied" | "expired" | "error";

export interface TelegramSignInStrings {
  button: string;
  signingIn: string;
  pendingHint: string;
  cancel: string;
  tryAgain: string;
}

export interface TelegramSignInView {
  phase: TelegramSignInPhase;
  userCode?: string | null;
  failure?: string | null;
  strings: TelegramSignInStrings;
  onStart: () => void;
  onCancel: () => void;
}

export interface LanguagePickerView {
  value: LanguageValue;
  onChange: (next: LanguageValue) => void;
}

export interface SignInFormProps {
  strings: SignInStrings;
  mode: SignInMode;
  email: string;
  password: string;
  name: string;
  onChangeEmail: (value: string) => void;
  onChangePassword: (value: string) => void;
  onChangeName: (value: string) => void;
  busy: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  onToggleMode: () => void;
  error?: string | null;
  reference?: string | null;
  mark?: IconName;
  telegram?: TelegramSignInView;
  language?: LanguagePickerView;
}

export function SignInForm({
  strings,
  mode,
  email,
  password,
  name,
  onChangeEmail,
  onChangePassword,
  onChangeName,
  busy,
  canSubmit,
  onSubmit,
  onToggleMode,
  error,
  reference,
  mark,
  telegram,
  language,
}: SignInFormProps) {
  const login = mode === "login";
  return (
    <Stack gap="lg">
      <AccountHeading title={strings.title} body={login ? strings.signInBody : strings.registerBody} mark={mark} />
      {login ? null : <TextField testID="auth-name" label={strings.name} value={name} onChangeText={onChangeName} autoComplete="name" />}
      <TextField
        testID="auth-email"
        label={strings.email}
        value={email}
        onChangeText={onChangeEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
      />
      <TextField
        testID="auth-password"
        label={strings.password}
        value={password}
        onChangeText={onChangePassword}
        secureTextEntry
        autoComplete={login ? "current-password" : "new-password"}
        error={error ?? undefined}
        returnKeyType="go"
        onSubmitEditing={() => {
          if (canSubmit) onSubmit();
        }}
      />
      {reference ? (
        <Text variant="caption" tone="muted">
          {reference}
        </Text>
      ) : null}
      <Button
        testID={login ? "auth-sign-in" : "auth-register"}
        title={login ? strings.signIn : strings.createAccount}
        disabled={!canSubmit}
        busy={busy}
        onPress={onSubmit}
      />
      <TextLink testID="auth-switch-mode" label={login ? strings.switchToRegister : strings.switchToLogin} onPress={onToggleMode} />
      {telegram ? <TelegramSignIn {...telegram} /> : null}
      {language ? <LanguageChips value={language.value} onChange={language.onChange} /> : null}
    </Stack>
  );
}

const FAILED: readonly TelegramSignInPhase[] = ["denied", "expired", "error"];

function TelegramSignIn({ phase, userCode, failure, strings, onStart, onCancel }: TelegramSignInView) {
  const t = useTheme();
  if (phase === "pending" && userCode) {
    return (
      <Stack gap="sm" align="center">
        <NativeText selectable style={[textStyle(t, "title", t.text), TABULAR, { fontSize: 22, lineHeight: 28, letterSpacing: 3, textAlign: "center" }]}>
          {userCode}
        </NativeText>
        <Text variant="caption" tone="muted" align="center">
          {strings.pendingHint}
        </Text>
        <TextLink testID="auth-telegram-cancel" label={strings.cancel} onPress={onCancel} />
      </Stack>
    );
  }
  if (FAILED.includes(phase)) {
    return (
      <Stack gap="sm" align="center">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name="x" size={14} color={t.danger} />
          {failure ? <ErrorText testID="auth-telegram-failure">{failure}</ErrorText> : null}
        </View>
        <Button testID="auth-telegram-retry" title={strings.tryAgain} onPress={onStart} />
      </Stack>
    );
  }
  const working = phase === "starting" || phase === "approved";
  return <Button testID="auth-telegram" title={working ? strings.signingIn : strings.button} disabled={working} busy={working} onPress={onStart} />;
}
