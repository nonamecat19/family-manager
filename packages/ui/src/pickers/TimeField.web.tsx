import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { View } from "react-native";

import { Touchable } from "../actions/Touchable.tsx";
import { FormField, type FieldA11y } from "../forms/FormField.tsx";
import { inputTreatment } from "../forms/TextField.tsx";
import { Icon } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";
import { parseTimeOfDay, timeOfDay } from "./dates.ts";
import type { TimeFieldProps } from "./types.ts";

type Part = "hours" | "minutes";

const LIMIT: Record<Part, number> = { hours: 23, minutes: 59 };

export function TimeField({ label, value, onChange, hint, error, required = false, disabled = false, testID }: TimeFieldProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const time = parseTimeOfDay(value);
  const [focused, setFocused] = useState<Part | null>(null);
  const typed = useRef<{ part: Part; digits: string } | null>(null);
  const minutesRef = useRef<HTMLDivElement | null>(null);
  const hoursRef = useRef<HTMLDivElement | null>(null);
  const spoken = time ? timeOfDay(time.hours, time.minutes) : tLabel("ui.notSet");

  const emit = (part: Part, amount: number) => {
    const base = time ?? { hours: 0, minutes: 0 };
    onChange(part === "hours" ? timeOfDay(amount, base.minutes) : timeOfDay(base.hours, amount));
  };

  const step = (part: Part, by: number) => {
    const span = LIMIT[part] + 1;
    if (!time) {
      emit(part, by > 0 ? 0 : LIMIT[part]);
      return;
    }
    emit(part, (((time[part] + by) % span) + span) % span);
  };

  const type = (part: Part, digit: number) => {
    const pending = typed.current?.part === part ? typed.current.digits : "";
    const joined = Number(`${pending}${digit}`);
    const tens = Math.floor(LIMIT[part] / 10);
    if (pending === "" && digit <= tens) {
      typed.current = { part, digits: String(digit) };
      emit(part, digit);
      return;
    }
    typed.current = null;
    if (pending !== "" && joined > LIMIT[part] && part === "hours") {
      minutesRef.current?.focus();
      type("minutes", digit);
      return;
    }
    emit(part, pending !== "" ? joined : digit);
    if (part === "hours") minutesRef.current?.focus();
  };

  const onKeyDown = (part: Part) => (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const key = event.key;
    if (/^\d$/.test(key)) {
      event.preventDefault();
      type(part, Number(key));
      return;
    }
    typed.current = null;
    const moves: Record<string, () => void> = {
      ArrowUp: () => step(part, 1),
      ArrowDown: () => step(part, -1),
      PageUp: () => step(part, part === "minutes" ? 10 : 6),
      PageDown: () => step(part, part === "minutes" ? -10 : -6),
      Home: () => emit(part, 0),
      End: () => emit(part, LIMIT[part]),
      ArrowRight: () => part === "hours" && minutesRef.current?.focus(),
      ArrowLeft: () => part === "minutes" && hoursRef.current?.focus(),
      Backspace: () => !required && onChange(""),
      Delete: () => !required && onChange(""),
    };
    const move = moves[key];
    if (!move) return;
    event.preventDefault();
    move();
  };

  const { paddingHorizontal, paddingVertical, ...frame } = inputTreatment(t, error != null && error !== "");
  const segment = (part: Part): CSSProperties => ({
    minWidth: 28,
    padding: "2px 4px",
    borderRadius: 6,
    textAlign: "center",
    fontSize: 15,
    fontFamily: t.fonts?.body,
    fontVariantNumeric: "tabular-nums",
    color: time ? t.text : t.muted,
    backgroundColor: focused === part ? t.accentSoft : "transparent",
    outline: focused === part ? `2px solid ${t.accent[700]}` : "none",
    outlineOffset: 1,
    cursor: disabled ? "default" : "text",
  });

  const spin = (part: Part, ref: typeof hoursRef, a11y: FieldA11y) => (
    <div
      ref={ref}
      role="spinbutton"
      tabIndex={disabled ? -1 : 0}
      data-testid={testID ? `${testID}-${part}` : undefined}
      aria-label={`${label}, ${tLabel(part === "hours" ? "ui.hours" : "ui.minutes")}`}
      aria-valuemin={0}
      aria-valuemax={LIMIT[part]}
      aria-valuenow={time ? time[part] : undefined}
      aria-valuetext={spoken}
      aria-required={required || undefined}
      aria-invalid={a11y["aria-invalid"]}
      aria-describedby={a11y["aria-describedby"]}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown(part)}
      onFocus={() => setFocused(part)}
      onBlur={() => {
        typed.current = null;
        setFocused(null);
      }}
      style={segment(part)}
    >
      {time ? String(time[part]).padStart(2, "0") : "––"}
    </div>
  );

  return (
    <FormField label={label} hint={hint} error={error} required={required}>
      {(a11y) => (
        <View style={{ ...frame, flexDirection: "row", alignItems: "center", opacity: disabled ? 0.5 : 1 }}>
          <div
            role="group"
            aria-label={label}
            style={{ flex: 1, display: "flex", alignItems: "center", gap: 2, minHeight: 44, paddingLeft: paddingHorizontal, paddingRight: paddingHorizontal, paddingTop: paddingVertical, paddingBottom: paddingVertical, boxSizing: "border-box" }}
          >
            <span aria-hidden style={{ display: "flex", marginRight: 8 }}>
              <Icon name="clock" size={18} color={t.accent[600]} />
            </span>
            {spin("hours", hoursRef, a11y)}
            <span aria-hidden style={{ color: time ? t.text : t.muted, fontSize: 15, fontFamily: t.fonts?.body }}>
              :
            </span>
            {spin("minutes", minutesRef, a11y)}
          </div>
          {!required && time ? (
            <Touchable
              label={tLabel("ui.clearValue", { label })}
              onPress={() => onChange("")}
              disabled={disabled}
              radius={22}
              testID={testID ? `${testID}-clear` : undefined}
              style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            >
              <Icon name="x" size={18} color={t.muted} />
            </Touchable>
          ) : null}
        </View>
      )}
    </FormField>
  );
}
