import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { FormField } from "../forms/FormField.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Sheet } from "../overlays/Sheet.tsx";
import { useTheme } from "../theme.tsx";
import { clampDate, isIsoDate, isoFromLocal, localDate, localeTag, localTime, timeFromLocal, todayIso, uses24Hour, weekStart } from "./dates.ts";
import { Trigger } from "./Trigger.tsx";

export interface NativeFieldProps {
  mode: "date" | "time";
  label: string;
  value: string;
  text: string;
  empty: boolean;
  onChange: (value: string) => void;
  locale: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  testID?: string;
}

export function NativeField({ mode, label, value, text, empty, onChange, locale, hint, error, required = false, disabled = false, min, max, testID }: NativeFieldProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => new Date());
  const minimumDate = mode === "date" && min && isIsoDate(min) ? localDate(min) : undefined;
  const maximumDate = mode === "date" && max && isIsoDate(max) ? localDate(max) : undefined;

  const initial = () =>
    mode === "date" ? localDate(clampDate(empty ? todayIso() : value, min, max)) : empty ? new Date() : localTime(value);
  const emit = (date: Date) => onChange(mode === "date" ? isoFromLocal(date) : timeFromLocal(date));

  const show = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: initial(),
        mode,
        is24Hour: uses24Hour(locale),
        firstDayOfWeek: weekStart(locale),
        minimumDate,
        maximumDate,
        title: label,
        onChange: (event, date) => {
          if (event.type === "set" && date) emit(date);
        },
      });
      return;
    }
    setDraft(initial());
    setOpen(true);
  };

  return (
    <View>
      <FormField label={label} hint={hint} error={error} required={required}>
        {(a11y, invalid) => (
          <Trigger
            label={label}
            text={text}
            empty={empty}
            icon={mode === "date" ? "calendar-dots" : "clock"}
            a11y={a11y}
            invalid={invalid}
            clearable={!required}
            disabled={disabled}
            onPress={show}
            onClear={() => onChange("")}
            testID={testID}
          />
        )}
      </FormField>
      {Platform.OS === "android" ? null : (
        <Sheet
          visible={open}
          onClose={() => setOpen(false)}
          title={label}
          footer={
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Button title={tLabel("common.cancel")} tone="quiet" onPress={() => setOpen(false)} />
              <Button
                title={tLabel("common.done")}
                onPress={() => {
                  emit(draft);
                  setOpen(false);
                }}
              />
            </View>
          }
        >
          <DateTimePicker
            value={draft}
            mode={mode}
            display={mode === "date" ? "inline" : "spinner"}
            locale={localeTag(locale)}
            themeVariant={t.scheme}
            accentColor={t.accent.DEFAULT}
            textColor={t.text}
            minimumDate={minimumDate}
            maximumDate={maximumDate}
            onChange={(_event, date) => {
              if (date) setDraft(date);
            }}
          />
        </Sheet>
      )}
    </View>
  );
}
