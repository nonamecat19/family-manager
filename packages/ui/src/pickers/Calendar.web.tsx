import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { Icon } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { useTheme } from "../theme.tsx";
import {
  addDays,
  addMonths,
  clampDate,
  endOfWeek,
  formatLongDate,
  formatMonth,
  inRange,
  isIsoDate,
  monthGrid,
  parseIsoDate,
  startOfWeek,
  todayIso,
  weekdayNames,
  weekStart,
} from "./dates.ts";

export interface CalendarProps {
  value: string;
  locale: string;
  min?: string;
  max?: string;
  onPick: (value: string) => void;
}

const CELL = 40;

export function Calendar({ value, locale, min, max, onPick }: CalendarProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const headingId = useId();
  const first = weekStart(locale);
  const today = todayIso();
  const [focus, setFocus] = useState(() => clampDate(isIsoDate(value) ? value : today, min, max));
  const [gridFocused, setGridFocused] = useState(false);
  const toGrid = useRef(true);
  const cells = useRef(new Map<string, HTMLTableCellElement>());
  const shown = parseIsoDate(focus) ?? { year: 1970, month: 1, day: 1 };
  const weeks = monthGrid(shown.year, shown.month, first);
  const names = weekdayNames(locale, first);

  useEffect(() => {
    if (!toGrid.current) return;
    const frame = requestAnimationFrame(() => cells.current.get(focus)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focus]);

  const move = (next: string, grid: boolean) => {
    toGrid.current = grid;
    setFocus(clampDate(next, min, max));
  };

  const pick = (day: string, allowed: boolean) => {
    if (!allowed) return;
    toGrid.current = true;
    setFocus(day);
    onPick(day);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableCellElement>, day: string, allowed: boolean) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      pick(day, allowed);
      return;
    }
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      Home: () => startOfWeek(focus, first),
      End: () => endOfWeek(focus, first),
      PageUp: () => addMonths(focus, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focus, event.shiftKey ? 12 : 1),
    };
    const next = moves[event.key];
    if (!next) return;
    event.preventDefault();
    move(next(), true);
  };

  const plain: CSSProperties = { margin: 0, padding: 0, border: "none", background: "transparent", font: "inherit", color: t.text };
  const navButton: CSSProperties = {
    ...plain,
    width: 44,
    height: 44,
    borderRadius: 22,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  };
  const previous = addMonths(focus, -1);
  const next = addMonths(focus, 1);
  const canPrevious = !min || !isIsoDate(min) || endOfMonth(previous) >= min;
  const canNext = !max || !isIsoDate(max) || startOfMonth(next) <= max;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, fontFamily: t.fonts?.body, color: t.text }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <button
          type="button"
          aria-label={tLabel("ui.previousMonth")}
          aria-disabled={!canPrevious || undefined}
          onClick={() => canPrevious && move(previous, false)}
          style={{ ...navButton, opacity: canPrevious ? 1 : 0.4 }}
        >
          <Icon name="back" size={20} color={t.text} />
        </button>
        <h2
          id={headingId}
          aria-live="polite"
          style={{ margin: 0, fontSize: 16, fontWeight: "normal", fontFamily: t.fonts?.semibold, color: t.text, textAlign: "center", flex: 1 }}
        >
          {formatMonth(shown.year, shown.month, locale)}
        </h2>
        <button
          type="button"
          aria-label={tLabel("ui.nextMonth")}
          aria-disabled={!canNext || undefined}
          onClick={() => canNext && move(next, false)}
          style={{ ...navButton, opacity: canNext ? 1 : 0.4 }}
        >
          <Icon name="forward" size={20} color={t.text} />
        </button>
      </div>
      <table
        role="grid"
        aria-labelledby={headingId}
        onFocus={() => setGridFocused(true)}
        onBlur={() => setGridFocused(false)}
        style={{ borderCollapse: "collapse", margin: "0 auto" }}
      >
        <thead>
          <tr>
            {names.map((name) => (
              <th key={name.long} scope="col" abbr={name.long} style={{ width: CELL, height: 32, padding: 0, fontSize: 12, fontWeight: "normal", fontFamily: t.fonts?.medium, color: t.muted }}>
                {name.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((day) => {
                const selected = day === value;
                const outside = parseIsoDate(day)?.month !== shown.month;
                const allowed = inRange(day, min, max);
                const focused = gridFocused && day === focus;
                return (
                  <td
                    key={day}
                    role="gridcell"
                    ref={(node) => {
                      if (node) cells.current.set(day, node);
                      else cells.current.delete(day);
                    }}
                    tabIndex={day === focus ? 0 : -1}
                    aria-label={formatLongDate(day, locale)}
                    aria-selected={selected}
                    aria-current={day === today ? "date" : undefined}
                    aria-disabled={!allowed || undefined}
                    onKeyDown={(event) => onKeyDown(event, day, allowed)}
                    onClick={() => pick(day, allowed)}
                    style={{ padding: 2, outline: "none", cursor: allowed ? "pointer" : "default" }}
                  >
                    <div
                      aria-hidden
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        boxSizing: "border-box",
                        width: CELL - 4,
                        height: CELL - 4,
                        borderRadius: (CELL - 4) / 2,
                        fontSize: 14,
                        fontFamily: selected ? t.fonts?.bold : t.fonts?.body,
                        backgroundColor: selected ? t.accent.DEFAULT : "transparent",
                        color: selected ? t.accentFg : outside ? t.muted : t.text,
                        boxShadow: day === today && !selected ? `inset 0 0 0 1.5px ${t.accent.DEFAULT}` : "none",
                        opacity: allowed ? 1 : 0.4,
                        outline: focused ? `2px solid ${t.accent[700]}` : "none",
                        outlineOffset: 1,
                      }}
                    >
                      {parseIsoDate(day)?.day}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function startOfMonth(value: string): string {
  return `${value.slice(0, 8)}01`;
}

function endOfMonth(value: string): string {
  return addDays(startOfMonth(addMonths(startOfMonth(value), 1)), -1);
}
