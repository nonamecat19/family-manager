import { forwardRef, type ComponentRef } from "react";
import { TextInput, type TextInputProps } from "react-native";

import type { Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { FormField } from "./FormField.tsx";

type InputHandle = ComponentRef<typeof TextInput>;

export interface TextFieldProps extends Omit<TextInputProps, "style"> {
  label?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  className?: string;
}

export function inputTreatment(t: Theme, invalid: boolean) {
  const edge = invalid ? t.danger : t.divider;
  switch (t.fieldStyle ?? "outline") {
    case "underline":
      return {
        borderBottomWidth: 1,
        borderColor: edge,
        paddingHorizontal: 0,
        paddingVertical: 10,
      } as const;
    case "filled":
      return {
        backgroundColor: t.neutral[100],
        borderRadius: t.radius.sm,
        borderWidth: 1,
        borderColor: invalid ? t.danger : t.neutral[300],
        paddingHorizontal: 16,
        paddingVertical: 12,
      } as const;
    default:
      return {
        backgroundColor: t.surface,
        borderRadius: t.radius.sm,
        borderWidth: 1,
        borderColor: invalid ? t.danger : t.neutral[800],
        paddingHorizontal: 14,
        paddingVertical: 11,
      } as const;
  }
}

export const TextField = forwardRef<InputHandle, TextFieldProps>(function TextField(
  { label, hint, error, required, className = "", testID, ...input },
  ref,
) {
  const t = useTheme();
  const multiline = input.multiline === true;
  return (
    <FormField label={label} hint={hint} error={error} required={required} className={className}>
      {(a11y, invalid) => (
        <TextInput
          ref={ref}
          testID={testID}
          {...a11y}
          {...input}
          placeholderTextColor={t.neutral[600]}
          style={{
            color: t.text,
            fontSize: 15,
            fontFamily: t.fonts?.body,
            ...inputTreatment(t, invalid),
            ...(multiline ? { minHeight: 86, borderRadius: t.radius.lg, textAlignVertical: "top" as const } : null),
          }}
        />
      )}
    </FormField>
  );
});

export const TextArea = forwardRef<InputHandle, Omit<TextFieldProps, "multiline">>(function TextArea(props, ref) {
  return <TextField ref={ref} multiline {...props} />;
});

export const Field = TextField;

export type FieldProps = TextFieldProps;
