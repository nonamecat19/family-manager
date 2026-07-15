import { useState } from "react";
import { View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { FormField } from "../forms/FormField.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Overlay } from "../overlays/Overlay.tsx";
import { useTheme } from "../theme.tsx";
import { Calendar } from "./Calendar.web.tsx";
import { formatDate, isIsoDate } from "./dates.ts";
import { Trigger } from "./Trigger.tsx";
import type { DateFieldProps } from "./types.ts";

export function DateField({ label, value, onChange, locale, hint, error, required = false, disabled = false, min, max, testID }: DateFieldProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const [open, setOpen] = useState(false);
  const set = isIsoDate(value);
  return (
    <View>
      <FormField label={label} hint={hint} error={error} required={required}>
        {(a11y, invalid) => (
          <Trigger
            label={label}
            text={set ? formatDate(value, locale) : tLabel("ui.pickDate")}
            empty={!set}
            icon="calendar-dots"
            a11y={a11y}
            invalid={invalid}
            clearable={!required}
            disabled={disabled}
            expanded={open}
            onPress={() => setOpen(true)}
            onClear={() => onChange("")}
            testID={testID}
          />
        )}
      </FormField>
      <Overlay visible={open} onClose={() => setOpen(false)} label={label} placement="center" testID={testID ? `${testID}-dialog` : undefined}>
        <View style={{ gap: 12, padding: 16, borderRadius: t.radius.lg, backgroundColor: t.bg }}>
          {open ? (
            <Calendar
              value={set ? value : ""}
              locale={locale}
              min={min}
              max={max}
              onPick={(day) => {
                setOpen(false);
                onChange(day);
              }}
            />
          ) : null}
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <Button title={tLabel("common.cancel")} tone="quiet" size="sm" onPress={() => setOpen(false)} />
          </View>
        </View>
      </Overlay>
    </View>
  );
}
