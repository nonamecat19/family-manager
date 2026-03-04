import { toErrorText, useTelegramLogin } from "@fm/api";
import { useSignInForm } from "@fm/api/account";
import { appExtra } from "@fm/api/app-extra";
import { useAuth } from "@fm/auth";
import Constants from "expo-constants";
import * as Linking from "expo-linking";

import { KeyboardArea, Screen, ScrollArea, SignInForm } from "@fm/ui/notes-app";

import { useI18n } from "../../components/i18n/index.ts";
import { useScreenTitle } from "../../components/screenTitle.ts";

const telegramBot = appExtra(Constants.expoConfig?.extra, "").telegramBot;

export default function LoginScreen() {
  const { t, locale, setLocale } = useI18n();
  useScreenTitle();
  const { signIn } = useAuth();
  const telegram = useTelegramLogin({ bot: telegramBot, open: Linking.openURL });
  const form = useSignInForm({ signIn, fallback: { login: t("login.loginError"), register: t("login.registerError") } });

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
              title: "Commonplace",
              signInBody: t("login.signInBody"),
              registerBody: t("login.registerBody"),
              name: t("auth.name"),
              email: t("auth.email"),
              password: t("auth.password"),
              signIn: t("auth.signIn"),
              createAccount: t("auth.createAccount"),
              switchToRegister: t("login.switchToRegister"),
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
