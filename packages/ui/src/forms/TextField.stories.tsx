import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { TextInput } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { Stack } from "../layout/Box.tsx";
import { useTheme } from "../theme.tsx";
import { FormField, type FieldA11y } from "./FormField.tsx";
import { TextArea, TextField } from "./TextField.tsx";

const words = {
  notes: "Notes",
  notesHint: "Only your family sees this.",
  title: "Title",
  titleError: "Enter a title",
  ukrainian: "Нотатка",
  code: "Invitation code",
  codeHint: "Six letters from the message",
  codeError: "This code has expired",
} as const;

const meta = {
  title: "Forms/TextField",
  component: TextField,
  subcomponents: { TextArea, FormField },
  args: {
    label: "Email",
    hint: "We send the invitation here.",
    placeholder: "name@example.com",
    required: true,
    error: null,
    testID: "email",
    className: "",
    onChangeText: fn(),
  },
} satisfies Meta<typeof TextField>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithHint: Story = {
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: "Email" });
    await expect(input).toHaveAttribute("aria-required", "true");
    await expect(input).toHaveAccessibleDescription("We send the invitation here.");
    await userEvent.type(input, "olena@example.com");
    await expect(args.onChangeText).toHaveBeenLastCalledWith("olena@example.com");
  },
};

export const WithError: Story = {
  args: { error: "This address is not valid", defaultValue: "olena@" },
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: "Email" });
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAccessibleDescription("We send the invitation here. This address is not valid");
  },
};

function Validated() {
  const [title, setTitle] = useState("");
  const [touched, setTouched] = useState(false);
  return (
    <Stack gap="lg">
      <TextField
        label={words.title}
        value={title}
        onChangeText={setTitle}
        onBlur={() => setTouched(true)}
        error={touched && title.trim() === "" ? words.titleError : null}
        testID="title"
      />
      <TextArea label={words.notes} hint={words.notesHint} testID="notes" />
      <TextField label={words.ukrainian} defaultValue="Купити хліб і молоко" />
    </Stack>
  );
}

export const ValidatesOnBlur: Story = {
  render: () => <Validated />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = canvas.getByTestId("title");
    await userEvent.click(title);
    await userEvent.tab();
    await expect(await canvas.findByText(words.titleError)).toBeInTheDocument();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(title, "Groceries");
    await expect(canvas.queryByText(words.titleError)).toBeNull();
    await expect(canvas.getByTestId("notes").tagName).toBe("TEXTAREA");
  },
};

function CodeInput({ a11y }: { a11y: FieldA11y }) {
  const t = useTheme();
  return <TextInput {...a11y} defaultValue="QWERTY" style={{ color: t.text, fontSize: 15, paddingVertical: 10 }} />;
}

export const CustomControl: Story = {
  render: () => (
    <FormField label={words.code} hint={words.codeHint} error={words.codeError} required className="self-stretch" testID="code">
      {(a11y) => <CodeInput a11y={a11y} />}
    </FormField>
  ),
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("textbox", { name: words.code });
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(input).toHaveAttribute("aria-required", "true");
    await expect(input).toHaveAccessibleDescription(`${words.codeHint} ${words.codeError}`);
  },
};

export const Multiline: Story = {
  render: () => (
    <TextArea label={words.notes} hint={words.notesHint} error={null} required={false} className="" defaultValue={words.ukrainian} testID="multiline" />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId("multiline").tagName).toBe("TEXTAREA");
  },
};
