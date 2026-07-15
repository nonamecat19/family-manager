import { useUiTranslate } from "../labels.tsx";
import { formatTime, isTimeOfDay } from "./dates.ts";
import { NativeField } from "./NativeField.tsx";
import type { TimeFieldProps } from "./types.ts";

export function TimeField({ label, value, onChange, locale, hint, error, required, disabled, testID }: TimeFieldProps) {
  const tLabel = useUiTranslate();
  const set = isTimeOfDay(value);
  return (
    <NativeField
      mode="time"
      label={label}
      value={set ? value : ""}
      text={set ? formatTime(value, locale) : tLabel("ui.pickTime")}
      empty={!set}
      onChange={onChange}
      locale={locale}
      hint={hint}
      error={error}
      required={required}
      disabled={disabled}
      testID={testID}
    />
  );
}
