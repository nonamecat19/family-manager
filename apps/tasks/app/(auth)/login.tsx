import { toDisplayError, useClients } from "@fm/api";
import { tokensFromResponse, useAuth } from "@fm/auth";
import { useState } from "react";
import { KeyboardArea, Screen, ScrollArea, SignInForm } from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";
import { useScreenTitle } from "../../components/screenTitle.ts";

export default function LoginScreen() {
  const { auth } = useClients();
  const { signIn } = useAuth();
  const { t, locale, setLocale } = useI18n();
  useScreenTitle();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errorRef, setErrorRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setErrorRef(null);
    setBusy(true);
    try {
      if (mode === "register") {
        await auth.register({ email, password, name });
      }
      const res = await auth.login({ email, password });
      await signIn(tokensFromResponse(res, Date.now()));
    } catch (e) {
      const shown = toDisplayError(e, mode === "register" ? t("auth.registerError") : t("auth.loginError"));
      setError(shown.message);
      setErrorRef(shown.reference ?? null);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = email.trim() !== "" && password !== "" && !busy;

  return (
    <Screen>
      <KeyboardArea>
        <ScrollArea centered padding="xl">
          <SignInForm
            mark="check"
            strings={{
              title: t("auth.title"),
              signInBody: t("auth.signInBody"),
              registerBody: t("auth.registerBody"),
              name: t("auth.name"),
              email: t("auth.email"),
              password: t("auth.password"),
              signIn: t("auth.signIn"),
              createAccount: t("auth.createAccount"),
              switchToRegister: t("auth.switchToRegister"),
              switchToLogin: t("auth.switchToLogin"),
            }}
            mode={mode}
            email={email}
            password={password}
            name={name}
            onChangeEmail={setEmail}
            onChangePassword={setPassword}
            onChangeName={setName}
            busy={busy}
            canSubmit={canSubmit}
            onSubmit={() => void submit()}
            onToggleMode={() => {
              setMode(mode === "login" ? "register" : "login");
              setError(null);
            }}
            error={error}
            reference={errorRef ? t("common.errorReference", { ref: errorRef }) : null}
            language={{ value: locale, onChange: setLocale }}
          />
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
