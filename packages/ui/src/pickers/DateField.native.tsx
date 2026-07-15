import { useUiTranslate } from "../labels.tsx";
import { formatDate, isIsoDate } from "./dates.ts";
import { NativeField } from "./NativeField.tsx";
import type { DateFieldProps } from "./types.ts";

export function DateField({ label, value, onChange, locale, hint, error, required, disabled, min, max, testID }: DateFieldProps) {
  const tLabel = useUiTranslate();
  const set = isIsoDate(value);
  return (
    <NativeField
      mode="date"
      label={label}
      value={set ? value : ""}
      text={set ? formatDate(value, locale) : tLabel("ui.pickDate")}
      empty={!set}
      onChange={onChange}
      locale={locale}
      hint={hint}
      error={error}
      required={required}
      disabled={disabled}
      min={min}
      max={max}
      testID={testID}
    />
  );
}
