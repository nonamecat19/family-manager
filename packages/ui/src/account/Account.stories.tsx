import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { Card } from "../data/Card.tsx";
import { ListRow } from "../data/ListRow.tsx";
import { Text } from "../text/Text.tsx";
import type { LanguageValue } from "../preferences/LanguageChips.tsx";
import { AccountHeading } from "./AccountHeading.tsx";
import { ApproveDeviceForm } from "./ApproveDeviceForm.tsx";
import { ConnectedAccounts, type ConnectedAccountView } from "./ConnectedAccounts.tsx";
import { CreateFamilyForm } from "./CreateFamilyForm.tsx";
import { SignInForm, type SignInMode, type TelegramSignInView } from "./SignInForm.tsx";

const signIn = {
  title: "Family money",
  signInBody: "Sign in to see your family's budgets.",
  registerBody: "Create an account. You can invite your family next.",
  name: "Name",
  email: "Email",
  password: "Password",
  signIn: "Sign in",
  createAccount: "Create account",
  switchToRegister: "No account yet? Create one",
  switchToLogin: "Already have an account? Sign in",
};

const telegramStrings = {
  button: "Sign in with Telegram",
  signingIn: "Signing in…",
  pendingHint: "Send this code to the bot in Telegram.",
  cancel: "Cancel",
  tryAgain: "Try again",
};

const words = {
  wrongPassword: "The email or password is wrong.",
  reference: "Reference: 7f3a-91c2",
  expired: "The code expired. Start again.",
  familyTitle: "Name your family",
  familyBody: "Everyone you invite sees the same budgets and lists.",
  familyName: "Family name",
  familyPlaceholder: "The Kovals",
  next: "Next",
  step: "Step 1 of 3",
  creating: "Creating…",
  member: "Olena Koval",
  memberEmail: "olena@example.com",
  provider: "Telegram",
  account: "@olena_k",
  linked: "Linked 3 March",
  emptyTitle: "No connected accounts",
  emptyBody: "Link Telegram in Settings to sign in from a chat.",
  loadFailed: "Could not load your accounts.",
  unlink: "Unlink",
  unlinkConfirm: "Unlink this account?",
  cancel: "Cancel",
  retry: "Try again",
  approveBody: "Enter the code shown on the device you want to sign in.",
  code: "Code",
  approve: "Approve",
  deny: "Deny",
  approved: "The device is signed in.",
  denied: "The request was denied.",
};

function telegram(phase: TelegramSignInView["phase"], extra: Partial<TelegramSignInView> = {}): TelegramSignInView {
  return { phase, strings: telegramStrings, onStart: fn(), onCancel: fn(), ...extra };
}

const meta = {
  title: "Account/Account",
  component: SignInForm,
  subcomponents: { CreateFamilyForm, ConnectedAccounts, ApproveDeviceForm, AccountHeading },
  args: {
    strings: signIn,
    mode: "login",
    email: "olena@example.com",
    password: "",
    name: "",
    onChangeEmail: fn(),
    onChangePassword: fn(),
    onChangeName: fn(),
    busy: false,
    canSubmit: false,
    onSubmit: fn(),
    onToggleMode: fn(),
    error: null,
    reference: null,
    mark: "wallet",
    telegram: telegram("idle"),
    language: { value: "en", onChange: fn() },
  },
} satisfies Meta<typeof SignInForm>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SignIn: Story = {
  render: function Render(args) {
    const [mode, setMode] = useState<SignInMode>(args.mode);
    const [password, setPassword] = useState("");
    const [language, setLanguage] = useState<LanguageValue>("en");
    return (
      <SignInForm
        {...args}
        mode={mode}
        password={password}
        onChangePassword={setPassword}
        canSubmit={password !== ""}
        onToggleMode={() => setMode(mode === "login" ? "register" : "login")}
        language={{ value: language, onChange: setLanguage }}
      />
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading", { name: signIn.title })).toBeInTheDocument();
    await expect(canvas.getByTestId("auth-sign-in")).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(canvas.getByTestId("auth-password"), "secret");
    await userEvent.click(canvas.getByTestId("auth-sign-in"));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByTestId("auth-switch-mode"));
    await expect(canvas.getByTestId("auth-name")).toBeInTheDocument();
    await expect(canvas.getByTestId("auth-register")).toBeInTheDocument();
  },
};

export const SignInFailed: Story = {
  args: { password: "wrong", canSubmit: true, error: words.wrongPassword, reference: words.reference, telegram: telegram("expired", { failure: words.expired }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(words.wrongPassword)).toBeVisible();
    await expect(canvas.getByTestId("auth-telegram-retry")).toHaveAccessibleName(telegramStrings.tryAgain);
    await expect(canvas.getByTestId("auth-telegram-failure")).toHaveTextContent(words.expired);
  },
};

export const TelegramCode: Story = {
  args: { mark: undefined, language: undefined, telegram: telegram("pending", { userCode: "KQWD-PLMR" }) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("KQWD-PLMR")).toBeVisible();
  },
};

export const CreateFamily: Story = {
  render: function Render() {
    const [name, setName] = useState("");
    const submit = fn();
    return (
      <CreateFamilyForm
        strings={{ title: words.familyTitle, body: words.familyBody, nameLabel: words.familyName, namePlaceholder: words.familyPlaceholder, submit: words.next, submitting: words.creating }}
        mark="users-three"
        name={name}
        onChangeName={setName}
        busy={false}
        canSubmit={name.trim() !== ""}
        onSubmit={submit}
        nameEditable
        nameError={null}
        error={null}
        reference={null}
        language={{ value: "uk", onChange: fn() }}
        submitTone="quiet"
        footer={<Text variant="caption" tone="muted" align="center">{words.step}</Text>}
      >
        <Card padding="none">
          <ListRow title={words.member} subtitle={words.memberEmail} />
        </Card>
      </CreateFamilyForm>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("onboarding-submit")).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(canvas.getByTestId("onboarding-name"), "Kovals");
    await expect(canvas.getByTestId("onboarding-submit")).not.toHaveAttribute("aria-disabled", "true");
  },
};

const rows: ConnectedAccountView[] = [{ id: "telegram:1", provider: words.provider, account: words.account, linked: words.linked }];

const accountStrings = {
  emptyTitle: words.emptyTitle,
  emptyBody: words.emptyBody,
  loadFailed: words.loadFailed,
  unlink: words.unlink,
  unlinkConfirm: words.unlinkConfirm,
  cancel: words.cancel,
  retry: words.retry,
};

export const ConnectedAccountsList: Story = {
  render: function Render() {
    const [confirming, setConfirming] = useState<ConnectedAccountView | null>(null);
    const confirm = fn();
    return (
      <ConnectedAccounts
        testID="accounts"
        strings={accountStrings}
        status="ready"
        rows={rows}
        confirming={confirming}
        onAsk={setConfirming}
        onDismiss={() => setConfirming(null)}
        onConfirm={confirm}
        loadError={null}
        unlinkError={null}
        unlinkBusy={false}
        onRetry={fn()}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: `${words.unlink}: ${words.provider}, ${words.account}` }));
    const page = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(page.getByText(words.unlinkConfirm)).toBeVisible());
    await userEvent.click(page.getByRole("button", { name: words.cancel }));
    await waitFor(() => expect(page.queryByText(words.unlinkConfirm)).toBeNull());
  },
};

export const ConnectedAccountsStates: Story = {
  render: () => (
    <>
      <ConnectedAccounts strings={accountStrings} status="empty" rows={[]} confirming={null} onAsk={fn()} onDismiss={fn()} onConfirm={fn()} />
      <ConnectedAccounts strings={accountStrings} status="error" rows={[]} confirming={null} onAsk={fn()} onDismiss={fn()} onConfirm={fn()} loadError={words.reference} unlinkError={words.loadFailed} onRetry={fn()} />
    </>
  ),
};

export const ApproveDevice: Story = {
  render: () => (
    <ApproveDeviceForm
      strings={{ body: words.approveBody, placeholder: words.code, approve: words.approve, deny: words.deny, approved: words.approved, denied: words.denied }}
      busy={false}
      error={null}
      onApprove={(_code, done) => done()}
      onDeny={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByTestId("approve-device-code"), "kqwd plmr");
    await expect(canvas.getByTestId("approve-device-code")).toHaveValue("KQWD-PLMR");
    await userEvent.click(canvas.getByTestId("approve-device-approve"));
    await expect(canvas.getByTestId("approve-device-result")).toHaveTextContent(words.approved);
  },
};

export const Heading: Story = {
  render: () => <AccountHeading title={words.familyTitle} body={words.familyBody} mark="house" />,
};
