import { forwardRef, useImperativeHandle, useRef, useState, type ComponentRef } from "react";
import { Platform, TextInput, View, type TextInputProps } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { Icon } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";

type InputHandle = ComponentRef<typeof TextInput>;

export interface SearchFieldProps extends Omit<TextInputProps, "style" | "value" | "onChangeText"> {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: (text: string) => void;
}

export const SearchField = forwardRef<InputHandle, SearchFieldProps>(function SearchField(
  { label, value, onChangeText, onSubmit, testID, onFocus, onBlur, ...input },
  ref,
) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const [focused, setFocused] = useState(false);
  const field = useRef<InputHandle | null>(null);
  useImperativeHandle(ref, () => field.current as InputHandle, []);
  const web = Platform.OS === "web";
  return (
    <View
      {...(web ? ({ role: "search" } as object) : null)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 44,
        paddingLeft: 14,
        paddingRight: value ? 4 : 14,
        borderRadius: 999,
        backgroundColor: t.neutral[200],
        ...(focused && web ? { outlineWidth: 2, outlineStyle: "solid" as const, outlineColor: t.accent[700], outlineOffset: 1 } : null),
      }}
    >
      <Icon name="magnifying-glass" size={18} color={t.neutral[700]} />
      <TextInput
        ref={field}
        testID={testID}
        accessibilityLabel={label}
        placeholder={label}
        {...input}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit ? () => onSubmit(value) : undefined}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        inputMode="search"
        {...(web ? ({ role: "searchbox" } as object) : null)}
        placeholderTextColor={t.neutral[700]}
        style={{
          flex: 1,
          minWidth: 0,
          paddingVertical: 10,
          color: t.text,
          fontSize: 15,
          fontFamily: t.fonts?.body,
          ...(web ? ({ outlineStyle: "none" } as object) : null),
        }}
      />
      {value ? (
        <IconButton
          icon="x"
          size={16}
          label={tLabel("ui.clearSearch")}
          testID={testID ? `${testID}-clear` : undefined}
          onPress={() => {
            onChangeText("");
            field.current?.focus();
          }}
        />
      ) : null}
    </View>
  );
});
