import { toErrorText, useTelegramLogin } from "@fm/api";
import { useSignInForm } from "@fm/api/account";
import { appExtra } from "@fm/api/app-extra";
import { useAuth } from "@fm/auth";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { KeyboardArea, Screen, ScrollArea, SignInForm } from "@fm/ui";

import { useI18n } from "../../i18n/index.tsx";
import { useScreenTitle } from "../../hooks/screenTitle.ts";

const { telegramBot } = appExtra(Constants.expoConfig?.extra, "http://localhost:8083");

export default function LoginScreen() {
  const { signIn } = useAuth();
  const { t, locale, setLocale } = useI18n();
  useScreenTitle();
  const telegram = useTelegramLogin({ bot: telegramBot, open: Linking.openURL });
  const form = useSignInForm({ signIn, fallback: { login: t("auth.loginError"), register: t("auth.registerError") } });

  const failure =
    telegram.phase === "denied"
      ? t("auth.telegramDenied")
      : telegram.phase === "expired"
        ? t("auth.telegramExpired")
        : telegram.phase === "error"
          ? toErrorText(telegram.error, t("auth.telegramError"))
          : null;

  return (
    <Screen>
      <KeyboardArea>
        <ScrollArea centered padding="xl" gap="lg">
          <SignInForm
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
            mark="wallet"
            telegram={
              telegram.available
                ? {
                    phase: telegram.phase,
                    userCode: telegram.userCode,
                    failure,
                    strings: {
                      button: t("auth.telegramButton"),
                      signingIn: t("auth.telegramSigningIn"),
                      pendingHint: t("auth.telegramPendingHint"),
                      cancel: t("common.cancel"),
                      tryAgain: t("common.tryAgain"),
                    },
                    onStart: () => void telegram.start(),
                    onCancel: telegram.cancel,
                  }
                : undefined
            }
            language={{ value: locale, onChange: setLocale }}
          />
        </ScrollArea>
      </KeyboardArea>
    </Screen>
  );
}
