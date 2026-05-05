import { Platform, type AccessibilityRole, type AccessibilityState } from "react-native";

export interface PressState {
  selected?: boolean;
  checked?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  busy?: boolean;
  current?: boolean;
}

type KeyEvent = { nativeEvent: { key: string; repeat?: boolean }; preventDefault?: () => void };

const SELECTABLE = new Set(["tab", "option", "row", "gridcell", "treeitem", "columnheader", "rowheader"]);
const CHECKABLE = new Set(["checkbox", "radio", "switch", "menuitemcheckbox", "menuitemradio"]);
export const SPACE_ROLES = new Set(["checkbox", "radio", "tab", "menuitem", "option", "switch"]);

export function ariaFor(role: string, state: PressState): Record<string, boolean | "true"> {
  const aria: Record<string, boolean | "true"> = {};
  const toggled = state.selected ?? state.checked;
  if (toggled !== undefined) {
    if (CHECKABLE.has(role)) aria["aria-checked"] = toggled;
    else if (SELECTABLE.has(role)) aria["aria-selected"] = toggled;
    else if (role === "button" || role === "togglebutton") aria["aria-pressed"] = toggled;
  }
  if (state.expanded !== undefined) aria["aria-expanded"] = state.expanded;
  if (state.disabled) aria["aria-disabled"] = true;
  if (state.busy !== undefined) aria["aria-busy"] = state.busy;
  if (state.current) aria["aria-current"] = "true";
  return aria;
}

export function spaceKeyDown(
  role: string,
  onPress: (() => void) | undefined,
  disabled = false,
  next?: (event: KeyEvent) => void,
): (event: KeyEvent) => void {
  return (event) => {
    if (event.nativeEvent.key === "Enter" && SPACE_ROLES.has(role)) event.preventDefault?.();
    if (event.nativeEvent.key === " " && SPACE_ROLES.has(role) && !disabled && onPress) {
      event.preventDefault?.();
      if (event.nativeEvent.repeat) return;
      onPress();
      return;
    }
    next?.(event);
  };
}

export interface PressA11yProps {
  accessibilityRole: AccessibilityRole;
  accessibilityState: AccessibilityState;
  onKeyDown?: (event: KeyEvent) => void;
}

export function pressA11y(role: AccessibilityRole, state: PressState = {}, onPress?: () => void): PressA11yProps {
  const { current, ...rest } = state;
  const native = { accessibilityRole: role, accessibilityState: current === undefined ? rest : { ...rest, selected: current } };
  if (Platform.OS !== "web") return native;
  return {
    ...native,
    ...ariaFor(String(role), state),
    onKeyDown: spaceKeyDown(String(role), onPress, state.disabled),
  };
}
