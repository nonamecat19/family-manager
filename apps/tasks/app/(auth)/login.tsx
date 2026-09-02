import { useSignInForm } from "@fm/api/account";
import { useAuth } from "@fm/auth";
import { KeyboardArea, Screen, ScrollArea, SignInForm } from "@fm/ui";

import { useI18n } from "../../components/i18n/index.tsx";
import { useScreenTitle } from "../../components/screenTitle.ts";

export default function LoginScreen() {
  const { signIn } = useAuth();
  const { t, locale, setLocale } = useI18n();
  useScreenTitle();

  const form = useSignInForm({ signIn, fallback: { login: t("auth.loginError"), register: t("auth.registerError") } });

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
            mode={form.mode}
            email={form.email}
            password={form.password}
            name={form.name}
            onChangeEmail={form.setEmail}
            onChangePassword={form.setPassword}
            onChangeName={form.setName}
            busy={form.busy}
            canSubmit={form.canSubmit}
            onSubmit={() => void form.submit()}
            onToggleMode={form.toggleMode}
            error={form.error}
            reference={form.reference ? t("common.errorReference", { ref: form.reference }) : null}
            language={{ value: locale, onChange: setLocale }}
          />
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
